/** Version-checked private Operations cache. No disk, network cache, or shared cross-actor entries. */
import { assertProjectAccess, OpsError, type OpsActor } from "./ops-contract";
import { opsStore, type OpsReader, type OpsStore } from "./ops-db";
import { WORKFORCE_READ_VERSIONS, workforceVersionId, type WorkforceReadVersion } from "./workforce-read-versions";
import { listRoster, listTransfers } from "./workforce/service";
import type { RosterScope } from "./workforce/types";

type Entry = { version: string | null; json: string; bytes: number; expires: number };
type Options = { now?: () => number; ttl?: number; maxEntries?: number; maxBytes?: number; maxEntryBytes?: number };
async function version(reader: OpsReader, id: string) {
  const record = await reader.get<WorkforceReadVersion>(WORKFORCE_READ_VERSIONS, id);
  return record?.token ?? null;
}

export function createVersionedWorkforceCache({
  now = Date.now, ttl = 5 * 60_000, maxEntries = 32, maxBytes = 8 * 1024 * 1024, maxEntryBytes = 1024 * 1024,
}: Options = {}) {
  const entries = new Map<string, Entry>();
  const injectedStores = new WeakMap<OpsStore,number>();
  let nextStoreId = 1;
  let bytes = 0;
  const storeKey = (db?: OpsStore) => {
    if (!db) return 0; // Default provider targets this deployment's configured database.
    const existing = injectedStores.get(db);
    if (existing !== undefined) return existing;
    const id = nextStoreId++;
    injectedStores.set(db,id);
    return id;
  };
  const remove = (key: string) => {
    const old = entries.get(key);
    if (old) { entries.delete(key); bytes -= old.bytes; }
  };
  const prune = () => {
    for (const [key,item] of entries) if (item.expires <= now()) remove(key);
  };
  const read = async <T>(key: string, id: string, load: (reader: OpsReader) => Promise<T>, db: OpsStore, fresh: boolean): Promise<T> => {
    prune();
    const entry = fresh ? undefined : entries.get(key);
    if (entry) {
      const currentVersion = await version(db, id);
      if (entries.get(key) === entry && entry.expires > now() && currentVersion === entry.version) {
        entries.delete(key);
        entries.set(key,entry); // Read does not extend the hard lifetime.
        return JSON.parse(entry.json) as T;
      }
      if (entries.get(key) === entry) remove(key);
    }

    // Read slice and version in the same consistent transaction. Do not label
    // older rows with a new version if a different instance commits meanwhile.
    const [loadedVersion, value] = await db.run(tx => Promise.all([version(tx,id), load(tx)]));
    const json = JSON.stringify(value);
    const size = Buffer.byteLength(json);
    // Concurrent requests may finish out of order. Every served cache hit
    // rechecks the current version; an older save cannot be returned as current.
    if (size <= Math.min(maxEntryBytes,maxBytes)) {
      prune();
      remove(key);
      entries.set(key,{ version:loadedVersion, json, bytes:size, expires:now()+ttl });
      bytes += size;
      while (entries.size > maxEntries || bytes > maxBytes) remove(entries.keys().next().value!);
    }
    return value;
  };
  return {
    roster(actor: OpsActor, scope: RosterScope, db?: OpsStore, fresh = false) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(scope.projectId)) throw new OpsError(400,"รหัสอ้างอิงไม่ถูกต้อง");
      assertProjectAccess(actor,scope.projectId);
      const key = JSON.stringify([storeKey(db),actor.id,actor.role,"roster",scope.projectId,scope.kind,Boolean(scope.includeArchived)]);
      return read(key,workforceVersionId(scope.projectId,scope.kind),r => listRoster(actor,scope,r),db ?? opsStore(),fresh);
    },
    transfers(actor: OpsActor, projectId: string, db?: OpsStore, fresh = false) {
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)) throw new OpsError(400,"รหัสอ้างอิงไม่ถูกต้อง");
      assertProjectAccess(actor,projectId);
      const key = JSON.stringify([storeKey(db),actor.id,actor.role,"transfers",projectId]);
      return read(key,workforceVersionId(projectId,"TRANSFERS"),r => listTransfers(actor,{projectId},r),db ?? opsStore(),fresh);
    },
  };
}

export const workforceServerCache = createVersionedWorkforceCache();
