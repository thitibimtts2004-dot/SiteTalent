import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { createMemoryOpsStore } from "../ops-db";
import { claimOwnerSetup, login, actorFromToken } from "./service";

const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const token=randomBytes(32).toString("base64url");
const password="Synthetic owner only please!";
const email="owner@example.invalid";
const now=Date.now();
async function run() {
  const db=createMemoryOpsStore();
  await assert.rejects(claimOwnerSetup(token,password,db,now));
  await db.run(async tx=>tx.set("identityConfig","ownerSetup",{email,tokenHash:digest(token),expiresAt:now-1}));
  await assert.rejects(claimOwnerSetup(token,password,db,now));
  await db.run(async tx=>tx.set("identityConfig","ownerSetup",{email,tokenHash:digest(token),expiresAt:now+60000}));
  await assert.rejects(claimOwnerSetup(randomBytes(32).toString("base64url"),password,db,now));
  await assert.rejects(claimOwnerSetup(token,"too short",db,now));
  const done=await Promise.allSettled([claimOwnerSetup(token,password,db,now),claimOwnerSetup(token,password,db,now)]);
  assert.equal(done.filter(x=>x.status==="fulfilled").length,1);
  const row=await db.get<{tokenHash?:string;consumedAt:number}>("identityConfig","ownerSetup");
  assert.equal(row?.tokenHash,undefined);
  assert.equal(row?.consumedAt,now);
  const session=await login({email,password},db);
  assert.equal((await actorFromToken(session,db))?.role,"ORG_ADMIN");
  await assert.rejects(claimOwnerSetup(token,password,db,now));
  const marker=await db.get<{userId:string}>("identityConfig","bootstrap");
  assert.equal(marker?.userId,digest(email));
  console.log("PASS owner setup: missing, bad, expired and weak input denied; concurrent use exactly once; working owner login");
}
run().catch(e=>{console.error(e);process.exitCode=1;});
