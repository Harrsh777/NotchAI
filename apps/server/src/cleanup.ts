import { audit } from "./audit.js";
import { dueAttrs, NOT_DUE, shareTable } from "./kv.js";
import { releaseFileIfUnused, type FileRec, type LinkRec } from "./share.js";
import { objectStore } from "./storage.js";

/**
 * NotchShare storage lifecycle. Runs hourly (EventBridge → this Lambda) and does four things:
 *   1. marks links whose expiry has passed as expired;
 *   2. once no live link needs a file, keeps it for a grace period (so the owner can extend) and then deletes the object;
 *   3. removes uploads that were announced but never completed;
 *   4. retries deletions that failed, and purges old "gone" link records.
 * Expiry is also enforced on every request, so access stops on time even if this worker is late.
 */

const TOMBSTONE_MS = 30 * 86_400_000;
const RETRY_MS = 15 * 60_000;

export interface SweepResult {
  expiredLinks: number;
  objectsDeleted: number;
  abandoned: number;
  purged: number;
  failed: number;
}

export async function sweep(now = Date.now(), limit = 200): Promise<SweepResult> {
  const t = shareTable();
  const r: SweepResult = { expiredLinks: 0, objectsDeleted: 0, abandoned: 0, purged: 0, failed: 0 };
  const items = await t.due(now, limit);
  const store = objectStore();

  for (const item of items) {
    try {
      const sub = item.pk.slice(2);
      if (item.sk.startsWith("LINK#")) {
        const l = item as LinkRec;
        if (l.status === "deleted") {
          if (l.tokenHash) await t.delete(`T#${l.tokenHash}`, "T");
          await t.delete(l.pk, l.sk);
          r.purged++;
        } else if (l.status === "active" && l.expiresAt !== undefined && l.expiresAt <= now) {
          const done = await t.update(l.pk, l.sk, { set: { status: "expired", updatedAt: now }, remove: NOT_DUE }, [{ attr: "status", op: "eq", value: "active" }]);
          if (done) {
            r.expiredLinks++;
            await releaseFileIfUnused(sub, l.fileId, now);
          }
        } else if (l.status === "active" && l.expiresAt !== undefined) {
          await t.update(l.pk, l.sk, { set: dueAttrs(l.expiresAt, `L${l.id}`) }); // extended since it was scheduled
        } else {
          await t.update(l.pk, l.sk, { remove: NOT_DUE });
        }
        continue;
      }

      if (!item.sk.startsWith("FILE#")) {
        await t.update(item.pk, item.sk, { remove: NOT_DUE });
        continue;
      }
      const f = item as FileRec;
      const siblings = ((await t.query(f.pk, "LINK#")) as LinkRec[]).filter((l) => l.fileId === f.id);

      if (f.status === "active") {
        await t.update(f.pk, f.sk, { remove: NOT_DUE });
        continue;
      }
      if (f.status === "expired") {
        // Extended or re-shared during the grace period: keep the file.
        const needed = siblings.some((l) => (l.status === "active" || l.status === "pending") && !(l.expiresAt !== undefined && l.expiresAt <= now));
        if (needed) {
          await t.update(f.pk, f.sk, { set: { status: "active", updatedAt: now }, remove: NOT_DUE });
          continue;
        }
      }
      // pending (abandoned upload), deleting (owner deleted it) or expired past its grace period: delete the object.
      try {
        await store.delete(f.storageKey);
      } catch (err) {
        r.failed++;
        console.error(JSON.stringify({ route: "cleanup", error: (err as Error).name, file: f.id.slice(0, 6) }));
        await t.update(f.pk, f.sk, { set: dueAttrs(now + RETRY_MS, `F${f.id}`) });
        continue;
      }
      await t.delete(f.pk, f.sk);
      for (const l of siblings) {
        if (f.status === "pending") await t.delete(l.pk, l.sk);
        else await t.update(l.pk, l.sk, { set: { status: "deleted", fileGone: true, updatedAt: now, ...dueAttrs(now + TOMBSTONE_MS, `L${l.id}`) } });
      }
      if (f.status === "pending") r.abandoned++;
      else r.objectsDeleted++;
    } catch (err) {
      r.failed++;
      console.error(JSON.stringify({ route: "cleanup", error: (err as Error).name, message: (err as Error).message.slice(0, 120) }));
    }
  }
  if (items.length) {
    await audit({ event: "share_cleanup", ip: "worker", ok: r.failed === 0, detail: { ...r } });
  }
  return r;
}
