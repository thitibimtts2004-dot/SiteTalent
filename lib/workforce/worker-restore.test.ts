import assert from "node:assert/strict";
import {test} from "node:test";
import {OpsError,type OpsActor} from "../ops-contract";
import {createMemoryOpsStore} from "../ops-db";
import {issueAccess,previewGuest} from "../assessment/service";
import {WORKFORCE_READ_VERSIONS,workforceVersionId} from "../workforce-read-versions";
import {archiveWorker,createWorker,getHistory,listRoster,restoreWorker,saveAssessment} from "./service";
import {readAllProjects,readArchivedProject} from "./all-projects";
import {workerCardSkills} from "./card-skills";
import {SKILLS} from "../skills";
import type {WorkerKind} from "./types";

const actor=(id:string):OpsActor=>({id,email:id+"@example.invalid",displayName:"Synthetic "+id,role:"SITE_ADMIN",projectIds:[id]});
const a=actor("A"),b=actor("B"),org:OpsActor={...actor("ORG"),role:"ORG_ADMIN"};
const status=(s:number)=>(e:unknown)=>e instanceof OpsError&&e.status===s;
const row=(code:string,kind:WorkerKind="COMPANY",projectId="A")=>({code,kind,projectId,name:"Fictional "+code,position:"Synthetic role",contractor:"Synthetic general contractor"});
async function setup(){
  const db=createMemoryOpsStore();
  await db.run(async tx=>{for(const id of ["A","B"])tx.set("projects",id,{id,name:id,active:true});});
  return db;
}

test("card skill count excludes missing/zero/unknown and ranks pass before partial in catalog order",()=>{
  assert.equal(SKILLS.length,17);
  assert.deepEqual(workerCardSkills({s01:0,s02:1,s03:2,s04:null,s05:2,s06:1,x99:2}).map(s=>[s.id,s.score]),
    [["s03",2],["s05",2],["s02",1],["s06",1]]);
});

test("single archived identity restores to its active project with scores, cache version, historical audit and revoked old capability",async()=>{
  const db=await setup(), worker=await createWorker(a,row("QA-RESTORE"),db);
  const ref={kind:worker.kind,workerId:worker.id,projectId:worker.projectId};
  const skills=await saveAssessment(a,{...ref,skills:{s01:0,s02:2}},db);
  const {accessCode}=await issueAccess(a,ref,db);
  assert.ok(await previewGuest({kind:worker.kind,code:worker.code,accessCode},db));
  const retired=await archiveWorker(a,{...ref,expectedRevision:skills.revision,reason:"Retired test"},db);
  const versionId=workforceVersionId("A","COMPANY");
  const version=await db.get(WORKFORCE_READ_VERSIONS,versionId);
  assert.deepEqual((await readArchivedProject(a,"A","COMPANY",null,db)).items.map(w=>w.id),[worker.id]);
  await assert.rejects(restoreWorker(a,{...ref,expectedRevision:skills.revision},db),status(409));
  await assert.rejects(restoreWorker(b,{...ref,expectedRevision:retired.revision},db),status(403));
  await assert.rejects(restoreWorker(org,{...ref,projectId:"B",expectedRevision:retired.revision},db),status(409));
  await assert.rejects(createWorker(a,row("qa-restore"),db),status(409));
  assert.deepEqual(await db.get(WORKFORCE_READ_VERSIONS,versionId),version);
  const tries=await Promise.allSettled([1,2].map(()=>restoreWorker(a,{...ref,expectedRevision:retired.revision},db)));
  const successes=tries.filter(t=>t.status==="fulfilled");
  assert.equal(successes.length,1);
  const restored=successes[0].value;
  assert.equal(restored.id,worker.id);assert.equal(restored.status,"ACTIVE");assert.equal(restored.projectId,"A");
  assert.equal(restored.createdAt,worker.createdAt);assert.deepEqual(restored.skills,skills.skills);
  assert.equal(restored.assignmentGeneration,1);assert.equal(restored.archivedAt,undefined);
  assert.notDeepEqual(await db.get(WORKFORCE_READ_VERSIONS,versionId),version);
  assert.deepEqual((await readArchivedProject(a,"A","COMPANY",null,db)).items,[]);
  assert.deepEqual(await listRoster(a,{kind:"COMPANY",projectId:"A"},db),[restored]);
  await assert.rejects(previewGuest({kind:worker.kind,code:worker.code,accessCode},db),status(404));
  const log=await getHistory(a,ref,db);
  assert.equal(log.filter(e=>e.action==="RESTORE").length,1);
  assert.equal(log.find(e=>e.action==="RESTORE")?.details.previousArchiveReason,"Retired test");
  assert.equal(log.find(e=>e.action==="ARCHIVE")?.details.reason,"Retired test");
});

test("archive listing filters categories/project/status and inactive project/malformed cursor/pending conflict cannot restore",async()=>{
  const db=await setup(),w=await createWorker(a,row("QA-ARCHIVED","CONTRACTOR"),db);
  const ref={kind:w.kind,workerId:w.id,projectId:"A"};
  const archived=await archiveWorker(a,{...ref,reason:"Synthetic reason"},db);
  await createWorker(a,row("QA-ACTIVE","CONTRACTOR"),db);
  await assert.rejects(readArchivedProject(b,"A",w.kind,null,db),status(403));
  assert.deepEqual((await readArchivedProject(a,"A","COMPANY",null,db)).items,[]);
  assert.deepEqual((await readAllProjects(org,{panel:"CONTRACTOR",archived:true,archivedOnly:true},null,db)).items.map(w=>w.id),[w.id]);
  await assert.rejects(readArchivedProject(a,"A",w.kind,"???",db),status(400));
  await db.run(async tx=>tx.set("projects","A",{id:"A",name:"A",active:false}));
  await assert.rejects(restoreWorker(org,{...ref,expectedRevision:archived.revision},db),status(404));
  assert.deepEqual((await readAllProjects(org,{panel:"CONTRACTOR",archived:true,archivedOnly:true},null,db)).items,[]);
  await db.run(async tx=>{
    tx.set("projects","A",{id:"A",name:"A",active:true});
    tx.set("contractorWorkforce",archived.id,{...archived,pendingTransferId:"stale-lock"});
  });
  await assert.rejects(restoreWorker(a,{...ref,expectedRevision:archived.revision},db),status(409));
  assert.equal((await getHistory(a,ref,db)).filter(e=>e.action==="RESTORE").length,0);
});
