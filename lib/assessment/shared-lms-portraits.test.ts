import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { OpsError } from "../ops-contract";
import { createMemoryOpsStore } from "../ops-db";
import { sharedLmsPortraits } from "./shared-lms-portraits";
import type { WorkerKind } from "../workforce/types";

const sample=()=>sharp({create:{width:12,height:12,channels:3,background:"#4682B4"}}).jpeg().toBuffer();
const status=(n:number)=>(e:unknown)=>e instanceof OpsError && e.status===n;
async function setup() {
  const shared=createMemoryOpsStore(), unrelatedRoster=createMemoryOpsStore();
  let site="A",generation=0;
  const as=(actorId:string,allowed:string,review:boolean)=>sharedLmsPortraits(shared,async(_tx,_ref,action)=>{
    if (allowed!==site || (action==="REVIEW"&&!review)) throw new OpsError(403,"forbidden");
    return {actorId,activeSiteId:site,assignmentGeneration:generation};
  });
  return {shared,unrelatedRoster,photo:await sample(),a:as("admin-a","A",true),b:as("admin-b","B",true),
    foreman:as("fm-a","A",false),transfer:()=>{site="B";generation++;}};
}
test("both categories use one database, independently cap at ten, and select retained cover",async()=>{
  const {shared,unrelatedRoster,a,photo}=await setup();
  for (const kind of ["COMPANY","CONTRACTOR"] as WorkerKind[]) {
    // Same synthetic identifier in both categories must not collide.
    const ref={kind,id:"QA-01"};
    assert.equal((await a.gallery(ref)).ids.length,0);
    const first=await a.propose(ref,[photo]);
    assert.deepEqual(await a.pendingImage(ref,first.requestId,0),photo);
    await a.decide(ref,{...first,decision:"APPROVE"});
    for(let i=0;i<3;i++){
      const job=await a.propose(ref,[photo,photo,photo]);
      await a.decide(ref,{...job,decision:"APPROVE"});
    }
    const original=await a.gallery(ref);
    assert.equal(original.ids.length,10);
    const next=await a.propose(ref,[photo]);
    await assert.rejects(a.decide(ref,{...next,decision:"APPROVE"}),status(409));
    assert.deepEqual(await a.gallery(ref),original);
    const ids=[...original.ids.slice(1),next.requestId];
    await a.decide(ref,{...next,decision:"APPROVE",keepPhotoIds:ids,coverPhotoId:next.requestId});
    assert.deepEqual(await a.gallery(ref),{ids,coverId:next.requestId});
    assert.deepEqual(await a.image(ref),photo);
    await assert.rejects(a.image(ref,first.requestId),status(404));
  }
  assert.equal((await shared.list("workforcePortraitImages")).length,20);
  assert.equal((await unrelatedRoster.list("workforcePortraitImages")).length,0);
});
test("three-upload cap, review permissions, reject, and one-time receipt",async()=>{
  const {a,b,foreman,photo}=await setup(), ref={kind:"CONTRACTOR" as const,id:"QA-02"};
  await assert.rejects(foreman.propose(ref,[photo,photo,photo,photo]),status(400));
  const p=await foreman.propose(ref,[photo,photo,photo]);
  await assert.rejects(b.image(ref),status(403));
  await assert.rejects(foreman.pendingImage(ref,p.requestId,0),status(403));
  await assert.rejects(foreman.decide(ref,{...p,decision:"APPROVE"}),status(403));
  await a.decide(ref,{...p,decision:"REJECT"});
  await assert.rejects(a.decide(ref,{...p,decision:"APPROVE"}),status(409));
  assert.equal((await a.gallery(ref)).ids.length,0);
});
test("transfer preserves album but refreshes site read scope and invalidates an older proposal",async()=>{
  const {a,b,photo,transfer}=await setup(), ref={kind:"COMPANY" as const,id:"QA-03"};
  const p=await a.propose(ref,[photo]);await a.decide(ref,{...p,decision:"APPROVE"});
  const stale=await a.propose(ref,[photo]);
  transfer();
  await assert.rejects(a.image(ref),status(403));
  await assert.rejects(b.pendingImage(ref,stale.requestId,0),status(404));
  await assert.rejects(b.decide(ref,{...stale,decision:"APPROVE"}),status(409));
  assert.deepEqual(await b.image(ref),photo);
});
