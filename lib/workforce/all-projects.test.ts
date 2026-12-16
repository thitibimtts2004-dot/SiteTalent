import { test } from "node:test";
import assert from "node:assert/strict";
import { OpsError,type OpsActor } from "../ops-contract";
import { createMemoryOpsStore } from "../ops-db";
import { ALL_PROJECT_MAX_WINDOWS,ALL_PROJECT_PAGE_SIZE,readAllProjects,readArchivedProject } from "./all-projects";
import type { Worker,WorkerKind,Transfer } from "./types";
import { createTransfer, createTransferGroup, listRoster, listTransfers } from "./service";
const org:OpsActor={id:"org",email:"org@example.invalid",displayName:"Synthetic org",role:"ORG_ADMIN",projectIds:[]};
const site:OpsActor={...org,id:"site",role:"SITE_ADMIN",projectIds:["a","b"]};
const status=(n:number)=>(e:unknown)=>e instanceof OpsError&&e.status===n;
const ro=(kind:WorkerKind="COMPANY",archived=false)=>({panel:kind,archived});
const tr={panel:"TRANSFERS"} as const;
function worker(id:string,projectId:string,kind:WorkerKind,status:Worker["status"]="ACTIVE"):Worker{
  return { id,projectId,kind,status,code:id,name:"Synthetic "+id,position:"Fictional role",contractor:kind==="CONTRACTOR"?"Fictional Team":"",
    pendingTransferId:null,skills:{},revision:1,createdAt:"2026-12-10T00:00:00.000Z",updatedAt:"2026-12-10T00:00:00.000Z" };
}
function order(id:string, sourceProjectId:string, destinationProjectId:string, group=false):Transfer {
  const member={workerId:"A00",kind:"COMPANY" as const,workerCode:"A00",workerName:"Synthetic transfer"};
  return {id,...member,sourceProjectId,destinationProjectId,reason:"Synthetic transfer",status:"PENDING_RECEIPT",createdAt:"2026-12-10T00:00:00.000Z",
    createdBy:"org",...(group?{members:[member,{...member,workerId:"A01",workerCode:"A01"}]}:{})};
}
async function seed(){
  const db=createMemoryOpsStore();
  await db.run(async tx=>{
    for(const id of ["a","b","c","x","z"])tx.set("projects",id,{id,name:id,active:!["x","z"].includes(id)});
    for(let n=0;n<113;n++){
      const id="A"+n.toString().padStart(3,"0");
      tx.set("companyWorkforce",id,worker(id,n<103?"a":"b","COMPANY",n===112?"ARCHIVED":"ACTIVE"));
    }
    tx.set("companyWorkforce","INACTIVE",worker("INACTIVE","x","COMPANY"));
    tx.set("contractorWorkforce","ACTIVE-K",worker("ACTIVE-K","b","CONTRACTOR"));
    tx.set("contractorWorkforce","ARCHIVED-K",worker("ARCHIVED-K","c","CONTRACTOR","ARCHIVED"));
    tx.set("contractorWorkforce","INACTIVE-K",worker("INACTIVE-K","z","CONTRACTOR"));
    for(const t of [order("AB","a","b"),order("BA","b","a"),order("AX","a","x"),order("XB","x","b"),order("XZ","x","z")]){
      tx.set("workforceTransfers",t.id,t);
    }
    const group=order("GAB","a","b",true);
    tx.set("workforceTransferGroups",group.id,group);
  });
  return db;
}

test("all-project pages are bounded, preserve every result, omit inactive projects and isolate categories/archive",async()=>{
  const base=await seed();
  const calls:{bucket:string;limit:number;after?:string}[]=[];
  const db={...base,listWindow:((bucket,filter,limit,after)=>{
    calls.push({bucket,limit,after});return base.listWindow(bucket,filter,limit,after);
  }) as typeof base.listWindow};
  const collected:Worker[]=[];
  let cursor:string|null=null, round=0;
  do {
    const before=calls.length;
    const page=await readAllProjects(org,ro(),cursor,db);
    assert.ok(page.items.length<=ALL_PROJECT_PAGE_SIZE);
    assert.ok(calls.length-before<=ALL_PROJECT_MAX_WINDOWS);
    collected.push(...page.items as Worker[]);
    cursor=page.next;assert.ok(++round<10);
  } while(cursor!==null);
  assert.ok(calls.some(c=>c.after));
  assert.ok(calls.every(c=>c.limit<=ALL_PROJECT_PAGE_SIZE+1));
  assert.equal(collected.length,112);
  assert.equal(new Set(collected.map(w=>w.id)).size,112);
  assert.ok(collected.every(w=>w.projectId==="a"||w.projectId==="b"));
  const contractors=await readAllProjects(org,ro("CONTRACTOR"),null,db);
  assert.deepEqual(contractors.items.map(w=>w.id),["ACTIVE-K"]);
  const including=await readAllProjects(org,ro("CONTRACTOR",true),null,db);
  assert.deepEqual(including.items.map(w=>w.id),["ACTIVE-K","ARCHIVED-K"]);
  const first=await readAllProjects(org,ro(),null,db);
  const cursorForA=first.next!;
  await db.run(async tx=>tx.set("projects","a",{id:"a",name:"a",active:false}));
  await assert.rejects(readAllProjects(org,ro(),cursorForA,db),status(409));
});

test("one transfer row per work order across endpoint direction, including both collections and one inactive endpoint only",async()=>{
  const db=await seed();
  const rows:Transfer[]=[];
  let cursor:string|null=null;
  do{
    const page=await readAllProjects(org,tr,cursor,db);
    rows.push(...page.items as Transfer[]);
    cursor=page.next;
  }while(cursor!==null);
  assert.deepEqual(rows.map(t=>t.id).sort(),["AB","AX","BA","GAB","XB"]);
  assert.equal(rows.find(t=>t.id==="GAB")?.members?.length,2);
});

test("aggregate pagination does not run on unauthorized actor or invalid cursor and handles many empty lanes without an unbounded request",async()=>{
  const raw=await seed();
  let queries=0;
  const db={...raw,list:(...args:Parameters<typeof raw.list>)=>raw.list(...args) as ReturnType<typeof raw.list>,listWindow:((...args)=>{
    queries++;return raw.listWindow(...args);
  }) as typeof raw.listWindow};
  await assert.rejects(readAllProjects(site,ro(),null,db as typeof raw),status(403));
  await assert.rejects(readAllProjects(site,tr,null,db as typeof raw),status(403));
  await assert.rejects(readAllProjects(org,ro(),"%%%bad",db as typeof raw),status(400));
  assert.equal(queries,0);
  await raw.run(async tx=>{for(let i=0;i<20;i++){const id="empty-"+i;tx.set("projects",id,{id,name:id,active:true});}});
  const chunk=await readAllProjects(org,tr,null,db as typeof raw);
  assert.equal(queries,ALL_PROJECT_MAX_WINDOWS);
  assert.ok(chunk.next);
});

test("LMS central admins can aggregate only mapped active projects, including an empty mapping", async()=>{
  const db=await seed();
  const scoped:OpsActor={...org,projectScope:"LMS_MAPPED",projectIds:["b","x"]};
  const page=await readAllProjects(scoped,ro(),null,db);
  assert.deepEqual(page.activeProjectIds,["b"]);
  assert.ok(page.items.length>0);
  assert.ok(page.items.every(row=>"projectId" in row && row.projectId==="b"));
  await assert.rejects(readArchivedProject(scoped,"a","COMPANY",null,db),status(403));
  const unlinked=await readAllProjects({...scoped,projectIds:[]},ro(),null,db);
  assert.deepEqual(unlinked,{items:[],activeProjectIds:[],next:null});
  const old=await readAllProjects(org,ro(),null,db);
  assert.deepEqual(old.activeProjectIds,["a","b","c"]);
  assert.ok(old.next);
  await assert.rejects(readAllProjects(scoped,ro(),old.next,db),status(409));
});

test("non-paginated LMS central transfer view cannot read unrelated projects", async()=>{
  const db=await seed();
  const scoped:OpsActor={...org,projectScope:"LMS_MAPPED",projectIds:["b"]};
  const results=await listTransfers(scoped,{},db);
  assert.ok(results.length>0);
  assert.ok(results.every(t=>[t.sourceProjectId,t.destinationProjectId].includes("b")));
  await assert.rejects(listTransfers(scoped,{projectId:"a"},db),status(403));
  assert.deepEqual(await listTransfers({...scoped,projectIds:[]},{},db),[]);
  assert.ok((await listTransfers(org,{},db)).some(t=>t.id==="XZ"));
});

test("LMS central workforce reads and new transfers enforce project membership without changing legacy central access",async()=>{
  const db=await seed();
  const scoped:OpsActor={...org,projectScope:"LMS_MAPPED",projectIds:["a"]};
  await assert.rejects(listRoster(scoped,{projectId:"b",kind:"COMPANY"},db),status(403));
  assert.ok((await listRoster(org,{projectId:"b",kind:"COMPANY"},db)).length>0);
  const workers=[{workerId:"A000",kind:"COMPANY" as const,expectedRevision:1},{workerId:"A001",kind:"COMPANY" as const,expectedRevision:1}];
  await assert.rejects(createTransfer(scoped,{...workers[0],destinationProjectId:"b",reason:"Scoped test"},db),status(403));
  await assert.rejects(createTransferGroup(scoped,{sourceProjectId:"a",destinationProjectId:"b",workers,reason:"Scoped test"},db),status(403));
  const untouched=await db.get<Worker>("companyWorkforce","A000");
  assert.equal(untouched?.pendingTransferId,null);
  assert.equal(untouched?.revision,1);
});
