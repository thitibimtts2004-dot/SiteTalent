import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { createMemoryOpsStore, type OpsStore, type OpsTransaction } from "./ops-db";
import { OpsError, type OpsActor } from "./ops-contract";
import { createVersionedWorkforceCache } from "./workforce-server-cache";
import { WORKFORCE_READ_VERSIONS } from "./workforce-read-versions";
import { applyImport, archiveWorker, createTransferGroup, createWorker, decideTransfer, editWorker, previewImport, saveAssessment } from "./workforce/service";
import { decideProposal, issueAccess, listPending, proposeAdminPhoto, submitGuest } from "./assessment/service";
import type { WorkerKind } from "./workforce/types";

const manager = (id:string, projectId:string):OpsActor => ({ id, displayName:id, email:id+"@example.invalid", role:"SITE_ADMIN",projectIds:[projectId] });
const a=manager("alpha","A"), otherA=manager("co-alpha","A"), b=manager("beta","B");
const rowsRead = (counter: ReturnType<typeof countReads>, kind: WorkerKind) =>
  counter.docs[kind==="COMPANY"?"companyWorkforce":"contractorWorkforce"] ?? 0;
const expected = (s:number)=>(e:unknown)=>e instanceof OpsError&&e.status===s;
function countReads(raw:OpsStore) {
  const gets:Record<string,number>={},lists:Record<string,number>={},docs:Record<string,number>={},writes:Record<string,number>={};
  function wrap<U extends Pick<OpsTransaction,"get"|"list">>(reader: U): U {
    return {
      ...reader,
      async get<T>(bucket:string,id:string){gets[bucket]=(gets[bucket]??0)+1;return reader.get<T>(bucket,id);},
      async list<T>(bucket:string,filter?:Record<string,string|boolean>,limit?:number){
        lists[bucket]=(lists[bucket]??0)+1;
        const result=await reader.list<T>(bucket,filter,limit);
        docs[bucket]=(docs[bucket]??0)+result.length;
        return result;
      },
    };
  }
  const db:OpsStore={...wrap(raw),run:fn=>raw.run(tx=>fn(wrap({...tx,set(bucket,id,value){
    writes[bucket]=(writes[bucket]??0)+1;tx.set(bucket,id,value);
  }})))};
  return {db,gets,lists,docs,writes};
}
const ac={projectId:"A",kind:"COMPANY" as const};
const ak={projectId:"A",kind:"CONTRACTOR" as const};
const bc={projectId:"B",kind:"COMPANY" as const};
const worker=(code:string,kind:WorkerKind="COMPANY",projectId="A")=>({code,name:code,position:"Synthetic",contractor:"Synthetic team",kind,projectId});
async function fixture() {
  const raw=createMemoryOpsStore();
  await raw.run(async tx=>{for(const id of ["A","B"])tx.set("projects",id,{id,name:id,active:true});});
  return countReads(raw);
}

test("warm no-change roster revalidation replaces 80 row reads with one metadata get; only changed slices reload",async()=>{
  const counter=await fixture(),db=counter.db;
  const cache=createVersionedWorkforceCache();
  const importInput={...ac,rows:Array.from({length:80},(_,i)=>worker("CACHE-"+i))};
  const preview=await previewImport(a,importInput,db);
  await applyImport(a,{...importInput,fingerprint:preview.fingerprint},db);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS],1);
  const k=await createWorker(a,worker("OTHER","CONTRACTOR"),db);
  await createWorker(b,worker("OTHER-SITE","COMPANY","B"),db);
  const baseline=rowsRead(counter,"COMPANY");
  const workers=await cache.roster(a,ac,db);
  assert.equal(workers.length,80);
  assert.equal(rowsRead(counter,"COMPANY")-baseline,80);
  const versionReads=counter.gets[WORKFORCE_READ_VERSIONS];
  assert.deepEqual(await cache.roster(a,ac,db),workers);
  assert.equal(counter.gets[WORKFORCE_READ_VERSIONS]-versionReads,1);
  assert.equal(rowsRead(counter,"COMPANY")-baseline,80);
  await cache.roster(a,ak,db);
  await cache.roster(b,bc,db);
  const first=workers[0];
  await editWorker(a,{kind:first.kind,workerId:first.id,expectedRevision:first.revision,name:"Changed",position:first.position},db);
  const before={...counter.lists};
  assert.deepEqual(await cache.roster(a,ak,db),[k]);
  assert.equal((await cache.roster(b,bc,db))[0].code,"OTHER-SITE");
  assert.deepEqual(counter.lists,before);
  assert.equal((await cache.roster(a,ac,db)).find(w=>w.id===first.id)?.name,"Changed");
  assert.equal(counter.lists.companyWorkforce,before.companyWorkforce+1);
  const noOp=await previewImport(a,importInput,db);
  const versionWrites=counter.writes[WORKFORCE_READ_VERSIONS];
  await applyImport(a,{...importInput,fingerprint:noOp.fingerprint},db);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS],versionWrites);
});

test("no cross-actor, cross-store, cross-project or archive visibility leaks; stale snapshots not served without an authorized version check",async()=>{
  const counter=await fixture(),db=counter.db;
  const cache=createVersionedWorkforceCache();
  const w=await createWorker(a,worker("QA-PRIVATE"),db);
  await cache.roster(a,ac,db);
  const before=counter.lists.companyWorkforce;
  assert.equal((await cache.roster(otherA,ac,db))[0].id,w.id);
  assert.equal(counter.lists.companyWorkforce,before+1);
  const reads={...counter.gets};
  await assert.rejects(async()=>cache.roster(b,ac,db),expected(403));
  await assert.rejects(async()=>cache.roster({...a,projectIds:[]},ac,db),expected(403));
  assert.deepEqual(counter.gets,reads);
  const noVersion=createMemoryOpsStore();
  // No token or results from a different store may be reused even for the same scope and actor.
  assert.deepEqual(await cache.roster(a,ac,noVersion),[]);
  await archiveWorker(a,{kind:w.kind,workerId:w.id,reason:"Synthetic archive"},db);
  assert.deepEqual(await cache.roster(a,ac,db),[]);
  assert.equal((await cache.roster(a,{...ac,includeArchived:true},db))[0].status,"ARCHIVED");
  assert.deepEqual(await cache.roster(a,ac,db),[]);
});

test("transfer versions update only affected projects/categories and pending state is accurate across cached A and B",async()=>{
  const counter=await fixture(),db=counter.db;
  const cache=createVersionedWorkforceCache();
  const w1=await createWorker(a,worker("QA-C"),db);
  const w2=await createWorker(a,worker("QA-K","CONTRACTOR"),db);
  await cache.roster(a,ac,db);await cache.roster(a,ak,db);await cache.roster(b,bc,db);
  await cache.transfers(a,"A",db);await cache.transfers(b,"B",db);
  const writes=counter.writes[WORKFORCE_READ_VERSIONS];
  const order=await createTransferGroup(a,{sourceProjectId:"A",destinationProjectId:"B",reason:"Synthetic",
    workers:[w1,w2].map(w=>({kind:w.kind,workerId:w.id,expectedRevision:w.revision}))},db);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS]-writes,4);
  const companyQueries=counter.lists.companyWorkforce;
  assert.deepEqual(await cache.roster(b,bc,db),[]);
  assert.equal(counter.lists.companyWorkforce,companyQueries);
  assert.equal((await cache.roster(a,ac,db))[0].pendingTransferId,order.id);
  assert.equal((await cache.transfers(a,"A",db))[0].status,"PENDING_RECEIPT");
  assert.equal((await cache.transfers(b,"B",db))[0].status,"PENDING_RECEIPT");
  const writesBefore=counter.writes[WORKFORCE_READ_VERSIONS];
  await assert.rejects(decideTransfer(a,{transferId:order.id,decision:"ACCEPT"},db),expected(403));
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS],writesBefore);
  await decideTransfer(b,{transferId:order.id,decision:"ACCEPT"},db);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS]-writesBefore,6);
  assert.deepEqual(await cache.roster(a,ac,db),[]);
  assert.equal((await cache.roster(b,bc,db))[0].id,w1.id);
  assert.equal((await cache.transfers(a,"A",db))[0].status,"ACCEPTED");
  assert.equal((await cache.transfers(b,"B",db))[0].status,"ACCEPTED");
  const transferQueries=counter.lists.workforceTransfers;
  await cache.transfers(a,"A",db);
  assert.equal(counter.lists.workforceTransfers,transferQueries);
});

test("direct skills and approved scores/photos invalidate matching roster, rejected and pending proposals do not",async()=>{
  const counter=await fixture(),db=counter.db;
  const cache=createVersionedWorkforceCache();
  const w=await createWorker(a,worker("QA-SCORE"),db);
  const ref={kind:w.kind,workerId:w.id};
  await cache.roster(a,ac,db);
  await saveAssessment(a,{...ref,skills:{s01:0}},db);
  assert.equal((await cache.roster(a,ac,db))[0].skills.s01,0);
  const counts=counter.writes[WORKFORCE_READ_VERSIONS];
  const access=await issueAccess(a,ref,db);
  await submitGuest({kind:w.kind,code:w.code,accessCode:access.accessCode},{skills:{s02:2}},db);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS],counts);
  const [score]=await listPending(a,"A","SKILLS",db);
  await decideProposal(a,{...score,decision:"APPROVE"},db);
  assert.equal((await cache.roster(a,ac,db))[0].skills.s02,2);
  const image=await sharp({create:{width:200,height:200,channels:3,background:"#886699"}}).jpeg().toBuffer();
  await proposeAdminPhoto(a,ref,image,db);
  const [discard]=await listPending(a,"A","PHOTO",db);
  await decideProposal(a,{...discard,decision:"REJECT"},db);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS],counts+1);
  assert.equal((await cache.roster(a,ac,db))[0].hasPortrait,undefined);
  await proposeAdminPhoto(a,ref,image,db);
  const [approved]=await listPending(a,"A","PHOTO",db);
  await decideProposal(a,{...approved,decision:"APPROVE"},db);
  assert.equal((await cache.roster(a,ac,db))[0].hasPortrait,true);
  assert.equal(counter.writes[WORKFORCE_READ_VERSIONS],counts+2);
});

test("TTL/LRU and oversize checks are bounded, and version backend errors don't serve cached rows",async()=>{
  const counter=await fixture();
  let now=0,fail=false;
  const db:OpsStore={...counter.db,get:(bucket,id)=> {
    if(fail&&bucket===WORKFORCE_READ_VERSIONS)throw new Error("Synthetic database failure");
    return counter.db.get(bucket,id);
  }};
  await createWorker(a,worker("QA-BOUNDS"),db);
  const cache=createVersionedWorkforceCache({now:()=>now,ttl:10,maxEntries:1});
  await cache.roster(a,ac,db);
  await cache.roster(a,ac,db);
  assert.equal(counter.lists.companyWorkforce,1);
  fail=true;
  await assert.rejects(cache.roster(a,ac,db),/Synthetic database failure/);
  fail=false;now=11;
  await cache.roster(a,ac,db);
  assert.equal(counter.lists.companyWorkforce,2);
  await cache.roster(a,ak,db);
  await cache.roster(a,ac,db);
  assert.equal(counter.lists.companyWorkforce,3);
  const tiny=createVersionedWorkforceCache({maxEntryBytes:10});
  await tiny.roster(a,ac,db);await tiny.roster(a,ac,db);
  assert.equal(counter.lists.companyWorkforce,5);
  const [old]=await cache.roster(a,ac,db);
  // Simulate a direct maintenance write unknown to the application. Operator can force trusted live read.
  await db.run(async tx=>{tx.set("companyWorkforce",old.id,{...old,name:"Updated out of band"});});
  assert.equal((await cache.roster(a,ac,db))[0].name,old.name);
  assert.equal((await cache.roster(a,ac,db,true))[0].name,"Updated out of band");
  assert.equal((await cache.roster(a,ac,db))[0].name,"Updated out of band");
});

test("a 674-worker synthetic single contractor slice fits the default bound and revalidates without listing workers", async()=>{
  const counter=await fixture(),db=counter.db;
  const sample=Array.from({length:674},(_,i)=>({
    code:`SYNTH-LARGE-SITE-${(i+1).toString().padStart(5,"0")}`,
    name:"คนตัวอย่างสำหรับทดสอบขนาดทะเบียนแรงงาน "+String(i),
    position:"ช่างปฏิบัติการประจำโครงการก่อสร้างอาคารตัวอย่าง",
    contractor:"บริษัทผู้รับเหมาก่อสร้างตัวอย่างสำหรับทดสอบ จำกัด",
    skills:{s01:0 as const,s02:1 as const,s03:2 as const,s04:null},
  }));
  for(let i=0;i<sample.length;i+=150){
    const payload={...ak,source:"LEGACY" as const,rows:sample.slice(i,i+150)};
    const preview=await previewImport(a,payload,db);
    await applyImport(a,{...payload,fingerprint:preview.fingerprint},db);
  }
  const cache=createVersionedWorkforceCache();
  const roster=await cache.roster(a,ak,db);
  assert.equal(roster.length,674);
  const bytes=Buffer.byteLength(JSON.stringify(roster));
  assert.ok(bytes <= 1024*1024,`synthetic snapshot exceeded the 1 MiB limit (${bytes} bytes)`);
  const listed=counter.lists.contractorWorkforce,checked=counter.gets[WORKFORCE_READ_VERSIONS];
  assert.deepEqual(await cache.roster(a,ak,db),roster);
  assert.equal(counter.lists.contractorWorkforce,listed);
  assert.equal(counter.gets[WORKFORCE_READ_VERSIONS]-checked,1);
  console.log(`Synthetic largest-site trial: ${roster.length} contractor rows = ${bytes} encoded UTF-8 bytes; warm hit avoided listing all rows.`);
});
