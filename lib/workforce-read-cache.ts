// Private snapshots belong to one mounted operations page. No browser storage,
// automatic polling or background Firestore requests in this client cache.
export const WORKFORCE_CACHE_TTL_MS = 60_000;

export type WorkforceReadScope =
  | { projectId: string; panel: "TRANSFERS" }
  | { projectId: string; panel: "COMPANY" | "CONTRACTOR"; archived: boolean };

export function workforceReadAction(scope: WorkforceReadScope): string {
  const q = new URLSearchParams({ projectId: scope.projectId });
  if (scope.panel === "TRANSFERS") return "transfers?" + q;
  q.set("kind", scope.panel);
  if (scope.archived) q.set("archive", "yes");
  return "roster?" + q;
}

type Result<T> = { value: T; expires: number };
type Pending<T> = { task: Promise<T>; ctl: AbortController };
const invalidated = () => new DOMException("Workforce snapshot was invalidated", "AbortError");

export function createWorkforceReadCache<T>(
  now = Date.now,
  ttl = WORKFORCE_CACHE_TTL_MS,
  capacity = 12,
) {
  const results = new Map<string, Result<T>>();
  const pending = new Map<string, Pending<T>>();

  const peek = (key: string): T | undefined => {
    const result = results.get(key);
    if (!result) return undefined;
    results.delete(key);
    if (result.expires <= now()) return undefined;
    results.set(key, result); // touch LRU
    return result.value;
  };

  return {
    peek,
    read(key: string, load: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const cached = peek(key);
      if (cached !== undefined) return Promise.resolve(cached);
      const existing = pending.get(key);
      if (existing) return existing.task;
      const ctl = new AbortController();
      const task = Promise.resolve().then(() => {
        if (ctl.signal.aborted) throw invalidated();
        return load(ctl.signal);
      }).then((value) => {
        // A transport may still resolve after abort. Never let an older
        // promise restore data or clear a newer promise for the same scope.
        if (pending.get(key)?.ctl !== ctl || ctl.signal.aborted) throw invalidated();
        results.set(key, { value, expires: now() + ttl });
        while (results.size > capacity) results.delete(results.keys().next().value!);
        return value;
      }).finally(() => {
        if (pending.get(key)?.ctl === ctl) pending.delete(key);
      });
      pending.set(key, { task, ctl });
      return task;
    },
    // Merge a server-confirmed change without extending the freshness of other rows.
    update(key: string, mutate: (snapshot: T) => T) {
      const entry=results.get(key);
      if (!entry) return;
      if (entry.expires <= now()) {results.delete(key);return;}
      results.set(key,{value:mutate(entry.value),expires:entry.expires});
    },
    invalidate(keys: Iterable<string>) {
      for (const key of keys) {
        results.delete(key);
        pending.get(key)?.ctl.abort();
        pending.delete(key);
      }
    },
    invalidateWhere(matches: (key: string) => boolean) {
      for (const key of new Set([...results.keys(), ...pending.keys()])) {
        if (matches(key)) {
          results.delete(key);
          pending.get(key)?.ctl.abort();
          pending.delete(key);
        }
      }
    },
    clear() {
      results.clear();
      for (const { ctl } of pending.values()) ctl.abort();
      pending.clear();
    },
  };
}
