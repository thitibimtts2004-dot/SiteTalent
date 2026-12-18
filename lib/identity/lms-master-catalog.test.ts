import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryOpsStore } from "../ops-db";
import { linkCanonicalCatalog,projectRoutingMirrors } from "./lms-master-catalog";

const live="กำลังดำเนินการอยู่",closed="ปิดโครงการ";
const old=[{lmsId:"P003",siteTalentId:"live-ramintra"}];
const make=(id:string,name:string,status=live,revision="10:1",department="PD01")=>
  ({id,projectName:name,projectCode:id,referenceCode:"",department,status,revision});
test("existing key is preserved; a new project has an immutable distinct key",()=>{
  const [a,b]=linkCanonicalCatalog([make("P003","เดิม"),make("P023","ใหม่")],old);
  const [latest]=linkCanonicalCatalog([make("P023","แก้ชื่อ",live,"11:9","PD02")],old);
  assert.equal(a.siteTalentId,"live-ramintra");assert.equal(latest.siteTalentId,b.siteTalentId);
  assert.throws(()=>linkCanonicalCatalog([make("P023","หนึ่ง"),make("P023","สอง")],old));
});
test("rename/close/reopen use only canonical LMS data and never rewrite existing roster",async()=>{
  const db=createMemoryOpsStore();
  await db.run(async tx=>{
    tx.set("projects","live-ramintra",{id:"live-ramintra",name:"Old",active:true,legacySiteName:"Legacy"});
    tx.set("companyWorkforce","sample",{projectId:"live-ramintra",status:"ACTIVE"});
  });
  const rows=linkCanonicalCatalog([make("P003","ใหม่"),make("P023","ไซต์ใหม่")],old);
  await projectRoutingMirrors(db,rows,old);
  await projectRoutingMirrors(db,rows,old);
  assert.equal((await db.get<{legacySiteName:string}>("projects","live-ramintra"))?.legacySiteName,"Legacy");
  assert.equal((await db.get<{active:boolean}>("projects",rows[1].siteTalentId))?.active,true);
  await projectRoutingMirrors(db,linkCanonicalCatalog([make("P003","ใหม่",closed,"11:2")],old),old);
  assert.equal((await db.get<{active:boolean}>("projects","live-ramintra"))?.active,false);
  assert.deepEqual(await db.get("companyWorkforce","sample"),{projectId:"live-ramintra",status:"ACTIVE"});
  await assert.rejects(()=>projectRoutingMirrors(db,rows,old),{status:503});
  await projectRoutingMirrors(db,linkCanonicalCatalog([make("P003","เปิดอีกครั้ง",live,"12:0")],old),old);
  assert.equal((await db.get<{active:boolean}>("projects","live-ramintra"))?.active,true);
});
test("never takes over an unrelated record with the generated key",async()=>{
  const db=createMemoryOpsStore(),rows=linkCanonicalCatalog([make("P024","ใหม่")],old);
  await db.run(async tx=>tx.set("projects",rows[0].siteTalentId,{id:rows[0].siteTalentId,name:"Existing local",active:true}));
  await assert.rejects(()=>projectRoutingMirrors(db,rows,old),{status:503});
});
