// Operator tool for NotchShare abuse handling. Uses your default AWS credentials.
//   node infra/takedown.mjs reports                 list reported links (most reports first)
//   node infra/takedown.mjs hold <link-url|token>   switch a link off (the owner can't undo it)
//   node infra/takedown.mjs restore <link-url|token>   switch it back on (e.g. a false alarm)
//   node infra/takedown.mjs ban <user-id>           stop an account creating links and switch all its links off
//   node infra/takedown.mjs unban <user-id>
// Nothing is deleted: holds and bans are reversible. Find <user-id> in the reports list.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const req = createRequire(new URL("../apps/server/package.json", import.meta.url));
const { DynamoDBClient } = req("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, QueryCommand, ScanCommand, DeleteCommand } = req("@aws-sdk/lib-dynamodb");

const REGION = process.env.NOTCH_AWS_REGION ?? "us-east-1";
const STACK = process.env.NOTCH_STACK ?? "notchai-prod";
for (const k of ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_BEARER_TOKEN_BEDROCK"]) delete process.env[k];
process.env.AWS_REGION = REGION;

const table = execFileSync("aws", ["cloudformation", "describe-stacks", "--stack-name", STACK, "--query", "Stacks[0].Outputs[?OutputKey=='ShareTable'].OutputValue", "--output", "text"], { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } }).trim();
const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGION }));
const pk = (sub) => `U#${sub}`;
const tokenOf = (s) => (s.includes("/s/") ? s.split("/s/")[1] : s).split(/[/?#]/)[0];
const hashToken = (t) => createHash("sha256").update(t).digest("base64url");

async function linkByToken(arg) {
  const idx = (await db.send(new GetCommand({ TableName: table, Key: { pk: `T#${hashToken(tokenOf(arg))}`, sk: "T" } }))).Item;
  if (!idx) throw new Error("No link with that address (rotated or deleted links can't be found).");
  return { sub: idx.sub, sk: `LINK#${idx.linkId}` };
}
const setHeld = (sub, sk, held) =>
  db.send(new UpdateCommand({ TableName: table, Key: { pk: pk(sub), sk }, UpdateExpression: held ? "SET held = :t, heldReason = :r, updatedAt = :n" : "REMOVE held, heldReason SET updatedAt = :n", ExpressionAttributeValues: held ? { ":t": true, ":r": "operator", ":n": Date.now() } : { ":n": Date.now() }, ConditionExpression: "attribute_exists(pk)" }));

const [cmd, arg] = process.argv.slice(2);
if (cmd === "reports") {
  const out = await db.send(new ScanCommand({ TableName: table, FilterExpression: "begins_with(sk, :p)", ExpressionAttributeValues: { ":p": "REPORT#" } }));
  const rows = (out.Items ?? []).sort((a, b) => b.count - a.count);
  if (!rows.length) console.log("No reports.");
  for (const r of rows) console.log(`${r.count} report(s)  ${JSON.stringify(r.reasons)}  file="${r.name}"  owner=${String(r.pk).slice(2)}  link=${r.linkId}  last=${new Date(r.lastAt).toISOString()}`);
} else if ((cmd === "hold" || cmd === "restore") && arg) {
  const { sub, sk } = await linkByToken(arg);
  await setHeld(sub, sk, cmd === "hold");
  console.log(cmd === "hold" ? "Link switched off." : "Link restored.");
} else if (cmd === "ban" && arg) {
  await db.send(new PutCommand({ TableName: table, Item: { pk: pk(arg), sk: "SHAREBAN", at: Date.now() } }));
  const links = (await db.send(new QueryCommand({ TableName: table, KeyConditionExpression: "pk = :p AND begins_with(sk, :l)", ExpressionAttributeValues: { ":p": pk(arg), ":l": "LINK#" } }))).Items ?? [];
  for (const l of links) await setHeld(arg, l.sk, true);
  console.log(`Account banned from sharing; ${links.length} link(s) switched off.`);
} else if (cmd === "unban" && arg) {
  await db.send(new DeleteCommand({ TableName: table, Key: { pk: pk(arg), sk: "SHAREBAN" } }));
  console.log("Ban lifted. Links switched off earlier stay off until restored one by one (node infra/takedown.mjs restore <link>).");
} else {
  console.log("Usage: node infra/takedown.mjs reports | hold <link> | restore <link> | ban <user-id> | unban <user-id>");
  process.exit(1);
}
