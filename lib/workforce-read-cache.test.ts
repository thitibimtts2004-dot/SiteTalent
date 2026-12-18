import assert from "node:assert/strict";
import { createWorkforceReadCache, workforceReadAction } from "./workforce-read-cache";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const task = new Promise<T>(r => { resolve = r; });
  return { task, resolve };
}

async function main() {
  let now = 0, calls = 0;
  const a = workforceReadAction({ projectId: "a:b", panel: "COMPANY", archived: false });
  const archive = workforceReadAction({ projectId: "a:b", panel: "COMPANY", archived: true });
  const contractor = workforceReadAction({ projectId: "a:b", panel: "CONTRACTOR", archived: false });
  const transfer = workforceReadAction({ projectId: "a:b", panel: "TRANSFERS" });
  const siteB = workforceReadAction({ projectId: "b", panel: "COMPANY", archived: false });
  assert.equal(new Set([a, archive, contractor, transfer,siteB]).size, 5);
  assert.equal(transfer, "transfers?projectId=a%3Ab");

  const c = createWorkforceReadCache<string[]>(() => now, 60, 12);
  const slow = deferred<string[]>();
  const load = () => { calls++; return slow.task; };
  const p1 = c.read(a, load);
  const p2 = c.read(a, load);
  assert.equal(p1, p2);
  slow.resolve(["A"]);
  assert.deepEqual(await p1, ["A"]);
  assert.equal(calls, 1);
  assert.deepEqual(await c.read(a, async () => { calls++; return ["unused"]; }), ["A"]);
  assert.equal(calls, 1);
  assert.equal(c.peek(siteB), undefined);
  assert.equal(c.peek(archive), undefined);
  assert.equal(c.peek(contractor), undefined);
  assert.equal(c.peek(transfer), undefined);
  assert.equal(createWorkforceReadCache<string[]>().peek(a), undefined);
  assert.deepEqual(await c.read(siteB, async () => []), []);
  assert.deepEqual(await c.read(siteB, async () => ["not called"]), []);
  now = 60;
  assert.equal(c.peek(a), undefined);
  assert.deepEqual(await c.read(a, async () => ["fresh"]), ["fresh"]);

  const inFlight = deferred<string[]>();
  let transport: AbortSignal | undefined;
  const old = c.read(transfer, signal => { transport = signal; return inFlight.task; });
  const rejected = assert.rejects(old, { name:"AbortError" });
  await Promise.resolve();
  c.clear();
  assert.equal(transport?.aborted, true);
  assert.equal(c.peek(a), undefined);
  assert.equal(c.peek(siteB), undefined);
  assert.deepEqual(await c.read(transfer, async () => ["new"]), ["new"]);
  inFlight.resolve(["old"]);
  await rejected;
  assert.deepEqual(c.peek(transfer), ["new"]);
  await c.read(siteB,async () => ["untouched"]);
  c.invalidate([transfer]);
  assert.equal(c.peek(transfer),undefined);
  assert.deepEqual(c.peek(siteB),["untouched"]);

  await assert.rejects(c.read(a, async () => { throw new Error("offline"); }), /offline/);
  assert.equal(c.peek(a), undefined);
  assert.deepEqual(await c.read(a, async () => ["retry"]), ["retry"]);

  let photoNow=0;
  const photos=createWorkforceReadCache<{id:string;v:string}[]>(()=>photoNow,60,4);
  await photos.read("P003",async()=>[{id:"A",v:"old"},{id:"B",v:"unchanged"}]);
  await photos.read("P004",async()=>[]);
  photoNow=45;
  photos.update("P003",rows=>rows.map(row=>row.id==="A"?{...row,v:"new"}:row));
  assert.deepEqual(photos.peek("P003"),[{id:"A",v:"new"},{id:"B",v:"unchanged"}]);
  assert.deepEqual(photos.peek("P004"),[]);
  photos.update("P005",()=>[{id:"invented",v:"not stored"}]);
  assert.equal(photos.peek("P005"),undefined);
  photoNow=60;
  assert.equal(photos.peek("P003"),undefined);
  assert.equal(photos.peek("P004"),undefined);

  const small = createWorkforceReadCache<string>(() => now,60,2);
  await small.read("one",async () => "1");
  await small.read("two",async () => "2");
  assert.equal(small.peek("one"),"1");
  await small.read("three",async () => "3");
  assert.equal(small.peek("two"),undefined);
  assert.equal(small.peek("one"),"1");
  console.log("PASS workforce cache: scope isolation, pending deduplication, empty hits, TTL, bounded LRU, bad response retry, clear and stale-response race");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
