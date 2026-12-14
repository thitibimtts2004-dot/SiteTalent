import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createMemoryOpsStore, type OpsStore } from "../ops-db";
import { ACTIVITY_WRITE_MS, SESSION_IDLE_MS } from "./idle-config";
import { actorFromToken, getSessionFromToken, login, recordSessionActivity, revokeToken } from "./service";

async function main() {
  const store=createMemoryOpsStore();
  const email="owner-idle@example.test", password="synthetic initial password";
  process.env.SITETALENT_BOOTSTRAP_EMAIL=email;
  process.env.SITETALENT_BOOTSTRAP_PASSWORD=password;
  const token=await login({email,password},store);
  const initial=await getSessionFromToken(token,store);
  assert.ok(initial);
  const start=initial.idle.idleExpiresAt-SESSION_IDLE_MS;
  const sessionBucket="identitySessions";
  const key=createHash("sha256").update(token).digest("hex");
  let touchWrites=0;
  const countStore: OpsStore={
    ...store,
    run: (fn)=>store.run((tx)=>fn({ ...tx, set(b,id,value) { if (b===sessionBucket) touchWrites++; tx.set(b,id,value); } })),
  };
  assert.ok(await actorFromToken(token,store,start+SESSION_IDLE_MS-1));
  const unchanged=await getSessionFromToken(token,store,start+SESSION_IDLE_MS-10);
  assert.equal(unchanged?.idle.idleExpiresAt,start+SESSION_IDLE_MS,"authenticated reads never extend");
  assert.equal((await recordSessionActivity(token,0,countStore,()=>start+ACTIVITY_WRITE_MS-1))?.idleExpiresAt,start+SESSION_IDLE_MS);
  assert.equal(touchWrites,0,"too early activity should not write");
  const receiptAt=start+ACTIVITY_WRITE_MS;
  const [touch1,touch2]=await Promise.all([
    recordSessionActivity(token,700,countStore,()=>receiptAt),
    recordSessionActivity(token,700,countStore,()=>receiptAt),
  ]);
  const expected=receiptAt-700+SESSION_IDLE_MS;
  assert.equal(touch1?.idleExpiresAt,expected,"known interaction age is subtracted");
  assert.equal(touch2?.idleExpiresAt,expected,"parallel tabs agree on the result");
  assert.equal(touchWrites,1,"only a single write under concurrent activity");
  assert.ok(await actorFromToken(token,store,expected-1));
  assert.equal(await actorFromToken(token,store,expected),null,"server rejects at the exact idle boundary");
  assert.equal(await recordSessionActivity(token,1,countStore,()=>expected),null,"late activity does not resurrect expiry");
  assert.equal(touchWrites,1);
  const absoluteToken=await login({email,password},store);
  const absolute=await getSessionFromToken(absoluteToken,store);
  assert.ok(absolute);
  const absoluteKey=createHash("sha256").update(absoluteToken).digest("hex");
  const absoluteStart=absolute.idle.idleExpiresAt-SESSION_IDLE_MS;
  const hardCap=absoluteStart+60_000;
  await store.run(async (tx)=>{
    const old=await tx.get<Record<string,unknown>>(sessionBucket,absoluteKey);
    tx.set(sessionBucket,absoluteKey,{...old,expiresAt:hardCap});
  });
  const capped=await recordSessionActivity(absoluteToken,0,countStore,()=>hardCap-1);
  assert.equal(capped?.idleExpiresAt,hardCap,"activity cannot extend absolute login expiry");
  assert.equal(await actorFromToken(absoluteToken,store,hardCap),null);
  const legacyToken=await login({email,password},store);
  const legacyKey=createHash("sha256").update(legacyToken).digest("hex");
  await store.run(async (tx)=>{
    const old=await tx.get<Record<string,unknown>>(sessionBucket,legacyKey);
    assert.ok(old);
    const {activityId,lastActivityAt,lastActivityWriteAt,...legacy}=old;
    tx.set(sessionBucket,legacyKey,legacy);
  });
  assert.equal(await actorFromToken(legacyToken,store),null,"pre-release cookies require a fresh login");
  assert.equal(await recordSessionActivity(legacyToken,0,countStore),null);
  const revoked=await login({email,password},store);
  await revokeToken(revoked,store);
  assert.equal(await actorFromToken(revoked,store),null,"explicit sign out still revokes");
  assert.equal(await recordSessionActivity(revoked,0,countStore),null);
  console.log("PASS idle expiry boundary, no read renewal, bounded/concurrent writes, interaction timestamps, absolute cap, legacy and revoked sessions");
}
main().catch((e)=>{console.error(e);process.exitCode=1;});
