import assert from "node:assert/strict";
import { createHash,createHmac } from "node:crypto";
import { ASSESSMENT_PROPOSALS } from "../lib/assessment/queue-key";
import { createMemoryOpsStore } from "../lib/ops-db";
import { previewGuest,submitGuest,submitByCode } from "../lib/assessment/service";
const base="http://127.0.0.1:4768",key="ab".repeat(32),code="WORKER-DEMO",accessCode="a".repeat(32),id="legacy-site";
Object.assign(process.env,{SITETALENT_IDENTITY_MODE:"lms",SITETALENT_LMS_MASTER_CATALOG_ENABLED:"true",SITETALENT_OPS_TEST_MODE:"memory",
  SITETALENT_LMS_ORIGIN:base,SITETALENT_LMS_PROJECT_STATUS_KEY:key,
  SITETALENT_LMS_PROJECT_MAP:JSON.stringify([{lmsId:"P003",siteTalentId:id}])});
const workload=process.argv.includes("--workload");
if(workload)process.env.SITETALENT_LMS_PROJECT_STATUS_WORKLOAD_IDENTITY="true";
const fakeIdentity="mock."+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString("base64url")+".signature";
let active=true,outage=false,calls=0,metadataCalls=0;
globalThis.fetch=async(input,init)=>{
  if (workload&&String(input).startsWith("http://metadata.google.internal/")){
    metadataCalls++;
    assert.equal(new URL(String(input)).searchParams.get("audience"),
      "https://lms-backend-515109143375.asia-southeast1.run.app/api/auth/sitetalent/project-active");
    assert.equal(new Headers(init?.headers).get("Metadata-Flavor"),"Google");
    return new Response(fakeIdentity,{headers:{"Metadata-Flavor":"Google"}});
  }
  assert.equal(String(input),base+"/api/auth/sitetalent/project-active");
  const {id:source}=JSON.parse(String(init?.body));
  assert.equal(source,"P003");
  const headers=new Headers(init?.headers);
  if(workload){
    assert.equal(headers.get("x-sitetalent-workload-identity"),fakeIdentity);
    assert.equal(headers.has("x-sitetalent-project-proof"),false);
  }else{
    const [stamp,signature]=headers.get("x-sitetalent-project-proof")!.split(".");
    assert.equal(signature,createHmac("sha256",Buffer.from(key,"hex")).update(["sitetalent-project-status-v1",stamp,source].join("\n")).digest("hex"));
  }
  calls++;
  if(outage)return Response.json({},{status:503});
  return Response.json({data:{active}});
};
const hash=(x:string)=>createHash("sha256").update(x).digest("hex");
async function test(){
  const db=createMemoryOpsStore(), workerId=hash(code);
  await db.run(async tx=>{
    tx.set("projects",id,{id,active:true,name:"Test site"});
    tx.set("contractorWorkforce",workerId,{id:workerId,kind:"CONTRACTOR",code,projectId:id,status:"ACTIVE",name:"Sample User",skills:{},revision:1});
    tx.set("workforceAssessmentGrants","CONTRACTOR-"+workerId,{digest:hash(accessCode),expires:Date.now()+300000,projectId:id,generation:0,consumed:false});
  });
  const credential={kind:"CONTRACTOR" as const,accessCode,code};
  assert.equal((await previewGuest(credential,db)).projectName,"Test site");
  active=false;
  await assert.rejects(()=>submitGuest(credential,{skills:{s01:1}},db),{status:404});
  await submitByCode(code,{skills:{s01:1},proposerEmployeeCode:"TEST-1"},null,db);
  assert.deepEqual(await db.list(ASSESSMENT_PROPOSALS),[]);
  assert.equal((await db.get<{consumed:boolean}>("workforceAssessmentGrants","CONTRACTOR-"+workerId))?.consumed,false);
  outage=true;
  await assert.rejects(()=>submitByCode(code,{skills:{s01:1},proposerEmployeeCode:"TEST-1"},null,db),{status:503});
  assert.deepEqual(await db.list(ASSESSMENT_PROPOSALS),[]);
  outage=false;active=true;
  assert.equal((await submitGuest(credential,{skills:{s01:1}},db)).skills,true);
  assert.equal((await db.list(ASSESSMENT_PROPOSALS)).length,1);
  assert.equal(calls,5);
  // Rollback/dormant mode retains the current guest path without new network calls.
  delete process.env.SITETALENT_LMS_MASTER_CATALOG_ENABLED;
  await submitByCode(code,{skills:{s02:1},proposerEmployeeCode:"TEST-1"},null,db);
  assert.equal(calls,5);
  assert.equal(metadataCalls,workload?1:0);
  console.log(workload?"workload":"HMAC","PASS guest remains anonymous, but close/outage bypasses no authority check or grant usage.");
}
test().catch(error=>{console.error(error);process.exitCode=1;});
