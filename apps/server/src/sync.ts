import { BatchWriteCommand, DeleteCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { AdminDeleteUserCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { audit } from "./audit.js";
import { config } from "./config.js";
import { doc } from "./db.js";
import { HttpError, json, parseBody, type Request, type Sink } from "./http.js";
import { checkLimits } from "./security.js";
import { me, verifyPassword } from "./auth.js";
import { deleteAllForUser as deleteShares } from "./share.js";
import { deleteAllForUser as deleteMail } from "./mail.js";
import { deleteVaultForUser as deleteVault } from "./vault.js";

/**
 * Per-user cloud data. Every item lives under the partition key `U#<cognito sub>`, and the sub always comes
 * from the verified access token, never from the request, so one user can never read or write another's data.
 *
 * Items: SCRIPT#id, NOTE#id, CONV#id, SETTINGS. Last write wins by the client's `updatedAt`.
 * Each accepted write gets a per-user monotonically increasing `seq`, which devices use as a pull cursor.
 */

const KEY_RE = /^(?:(?:SCRIPT|NOTE|CONV)#[A-Za-z0-9-]{8,64}|SETTINGS)$/;
const MAX_ITEM_BYTES = 300_000;
const MAX_BATCH = 50;
const TOMBSTONE_DAYS = 90;
const cognito = new CognitoIdentityProviderClient({ region: config.cognito.region });

const pk = (sub: string) => `U#${sub}`;

function requireTable() {
  if (!config.tables.data) throw new HttpError(503, "Cloud sync isn't available right now.");
  return config.tables.data;
}

export async function pull(req: Request, sink: Sink, sub: string) {
  const table = requireTable();
  const limited = await checkLimits("sync", sub);
  if (limited) return json(sink, 429, { error: limited });
  const cursor = Math.max(0, Number(req.query.cursor) || 0);
  const out = await doc.send(
    new QueryCommand({
      TableName: table,
      IndexName: "bySeq",
      KeyConditionExpression: "pk = :pk AND seq > :c",
      ExpressionAttributeValues: { ":pk": pk(sub), ":c": cursor },
      Limit: 100,
    }),
  );
  const items = (out.Items ?? []).map((i) => ({ k: i.sk as string, v: i.v as string | undefined, updatedAt: Number(i.updatedAt), deleted: !!i.deleted, seq: Number(i.seq) }));
  const more = !!out.LastEvaluatedKey;
  const next = items.length ? items[items.length - 1].seq : cursor;
  json(sink, 200, { items, cursor: next, more });
}

interface PushItem {
  k: string;
  v?: string;
  updatedAt: number;
  deleted?: boolean;
}

export async function push(req: Request, sink: Sink, sub: string) {
  const table = requireTable();
  const body = parseBody(req.body);
  if (!Array.isArray(body.items) || body.items.length === 0) throw new HttpError(400, "Nothing to sync.");
  if (body.items.length > MAX_BATCH) throw new HttpError(413, `At most ${MAX_BATCH} items per request.`);
  const limited = await checkLimits("sync", sub);
  if (limited) return json(sink, 429, { error: limited });

  const now = Date.now();
  const valid: PushItem[] = [];
  const rejected: { k: string; reason: string }[] = [];
  for (const it of body.items as PushItem[]) {
    if (typeof it?.k !== "string" || !KEY_RE.test(it.k)) {
      rejected.push({ k: String(it?.k).slice(0, 80), reason: "invalid-key" });
    } else if (!Number.isFinite(it.updatedAt) || it.updatedAt > now + 86_400_000 || it.updatedAt < 1) {
      rejected.push({ k: it.k, reason: "invalid-time" });
    } else if (!it.deleted && (typeof it.v !== "string" || Buffer.byteLength(it.v) > MAX_ITEM_BYTES)) {
      rejected.push({ k: it.k, reason: "too-large" });
    } else valid.push(it);
  }

  let accepted = 0;
  if (valid.length) {
    const bump = await doc.send(
      new UpdateCommand({
        TableName: table,
        Key: { pk: pk(sub), sk: "META" },
        UpdateExpression: "ADD #n :n",
        ExpressionAttributeNames: { "#n": "n" },
        ExpressionAttributeValues: { ":n": valid.length },
        ReturnValues: "UPDATED_NEW",
      }),
    );
    const top = Number(bump.Attributes?.n);
    await Promise.all(
      valid.map(async (it, i) => {
        try {
          await doc.send(
            new PutCommand({
              TableName: table,
              Item: {
                pk: pk(sub),
                sk: it.k,
                v: it.deleted ? undefined : it.v,
                updatedAt: it.updatedAt,
                deleted: it.deleted ? true : undefined,
                seq: top - valid.length + 1 + i,
                expiresAt: it.deleted ? Math.floor(now / 1000) + TOMBSTONE_DAYS * 86_400 : undefined,
              },
              ConditionExpression: "attribute_not_exists(pk) OR updatedAt <= :u",
              ExpressionAttributeValues: { ":u": it.updatedAt },
            }),
          );
          accepted++;
        } catch (err) {
          if ((err as Error).name === "ConditionalCheckFailedException") rejected.push({ k: it.k, reason: "stale" });
          else throw err;
        }
      }),
    );
  }
  await audit({ event: "sync_push", ip: req.ip, ua: req.userAgent, sub, detail: { accepted, rejected: rejected.length } });
  json(sink, 200, { ok: true, accepted, rejected });
}

/** Deletes every item stored for a user (their cloud data), leaving the account itself. */
async function wipeUserData(sub: string) {
  const table = requireTable();
  let key: Record<string, unknown> | undefined;
  do {
    const page = await doc.send(
      new QueryCommand({ TableName: table, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": pk(sub) }, ProjectionExpression: "pk, sk", ExclusiveStartKey: key }),
    );
    key = page.LastEvaluatedKey;
    const items = (page.Items ?? []).filter((i) => i.sk !== "PROFILE" && i.sk !== "META" && i.sk !== "BILLING");
    for (let i = 0; i < items.length; i += 25) {
      await doc.send(
        new BatchWriteCommand({ RequestItems: { [table]: items.slice(i, i + 25).map((it) => ({ DeleteRequest: { Key: { pk: it.pk, sk: it.sk } } })) } }),
      );
    }
  } while (key);
}

export async function deleteData(req: Request, sink: Sink, sub: string) {
  await wipeUserData(sub);
  await audit({ event: "data_deleted", ip: req.ip, ua: req.userAgent, sub });
  json(sink, 200, { ok: true });
}

/** Permanently deletes the user: cloud data, tenant record and the Cognito account. Requires the password. */
export async function deleteAccount(req: Request, sink: Sink, sub: string, accessToken: string) {
  const pw = parseBody(req.body).password;
  if (typeof pw !== "string" || !pw) throw new HttpError(400, "Enter your password to delete your account.");
  const limited = await checkLimits("login", sub);
  if (limited) return json(sink, 429, { error: limited });
  const profile = await me(accessToken, sub);
  if (!(await verifyPassword(profile.email, pw))) {
    await audit({ event: "account_delete_failed", ip: req.ip, ua: req.userAgent, sub, ok: false });
    return json(sink, 401, { error: "That password isn't correct." });
  }
  await wipeUserData(sub);
  // Shared files and connected mailboxes go with the account: stored objects, link tokens and OAuth grants.
  await deleteShares(sub).catch((e) => console.error(JSON.stringify({ route: "account-delete", part: "share", error: e?.name })));
  await deleteVault(sub).catch((e) => console.error(JSON.stringify({ route: "account-delete", part: "vault", error: e?.name })));
  await deleteMail(sub).catch((e) => console.error(JSON.stringify({ route: "account-delete", part: "mail", error: e?.name })));
  await doc.send(new DeleteCommand({ TableName: requireTable(), Key: { pk: pk(sub), sk: "PROFILE" } }));
  await doc.send(new DeleteCommand({ TableName: requireTable(), Key: { pk: pk(sub), sk: "META" } }));
  await cognito.send(new AdminDeleteUserCommand({ UserPoolId: config.cognito.userPoolId, Username: sub }));
  // The audit trail is kept (security record); it holds no content.
  await audit({ event: "account_deleted", ip: req.ip, ua: req.userAgent, sub });
  json(sink, 200, { ok: true });
}
