import assert from "node:assert/strict";
import { test } from "node:test";
import { companyAssessmentMode } from "../lib/assessment/availability";
import { companyAssessmentRouting, linkedCompanyAssessmentProject } from "../lib/assessment/company-routing";
import { canonicalSiteTalentProjectId } from "../lib/identity/lms-master-catalog";
import { companyAssessmentInput } from "../lib/assessment/company-contract";
import { decideProposal, listPending, previewGuest, previewManagedCode, issueAccess, submitByCode } from "../lib/assessment/service";
import { createMemoryOpsStore } from "../lib/ops-db";
import { ASSESSMENT_PROPOSALS } from "../lib/assessment/queue-key";
import { OpsError } from "../lib/ops-contract";
import { createWorker, saveAssessment } from "../lib/workforce/service";

test("company submission accepts explicit zero but requires worker incarnation and revision",()=>{
  const base={action:"propose",projectId:"site-a",workerId:"synthetic-a",skills:{s01:0},workerVersion:"version-1",revision:0};
  assert.deepEqual(companyAssessmentInput(base),{...base,note:""});
  assert.throws(()=>companyAssessmentInput({...base,workerVersion:""}));
  assert.throws(()=>companyAssessmentInput({...base,skills:{s01:null}}));
  assert.throws(()=>companyAssessmentInput({...base,skills:{wrong:0}}));
  assert.throws(()=>companyAssessmentInput({...base,revision:-1}));
});
test("legacy guest intake remains blind and does not write to the company pilot or reassign an ambiguous code",async(t)=>{
  const envKeys=["SITETALENT_COMPANY_ASSESSMENT_ENABLED","SITETALENT_COMPANY_ASSESSMENT_SCOPE","SITETALENT_COMPANY_ASSESSMENT_PROJECTS","SITETALENT_LMS_MASTER_CATALOG_ENABLED",
    "SITETALENT_LMS_PROJECT_MAP","SITETALENT_IDENTITY_MODE","SITETALENT_OPS_TEST_MODE","SITETALENT_LMS_ORIGIN","SITETALENT_LMS_PROJECT_STATUS_KEY"] as const;
  const old=Object.fromEntries(envKeys.map(k=>[k,process.env[k]]));
  const realFetch=globalThis.fetch;
  t.after(()=>{
    for(const [key,value] of Object.entries(old)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
    globalThis.fetch=realFetch;
  });
  Object.assign(process.env,{
    SITETALENT_COMPANY_ASSESSMENT_ENABLED:"false",SITETALENT_COMPANY_ASSESSMENT_SCOPE:"PILOT",SITETALENT_COMPANY_ASSESSMENT_PROJECTS:"P003",SITETALENT_LMS_MASTER_CATALOG_ENABLED:"false",
    SITETALENT_LMS_PROJECT_MAP:JSON.stringify([{lmsId:"P003",siteTalentId:"live-ram"},{lmsId:"PXYZ",siteTalentId:"legacy"}]),
    SITETALENT_IDENTITY_MODE:"lms",SITETALENT_OPS_TEST_MODE:"memory",SITETALENT_LMS_ORIGIN:"http://127.0.0.1:6550",
    SITETALENT_LMS_PROJECT_STATUS_KEY:"0".repeat(64),
  });
  globalThis.fetch=async(input)=>{
    assert.equal(String(input),"http://127.0.0.1:6550/api/auth/sitetalent/project-active");
    return new Response(JSON.stringify({data:{active:true}}),{headers:{"Content-Type":"application/json"}});
  };
  const db=createMemoryOpsStore();
  await db.run(async tx=>{
    tx.set("projects","live-ram",{id:"live-ram",name:"Synthetic pilot",active:true,lmsSourceId:"P003"});
    tx.set("projects","legacy",{id:"legacy",name:"Synthetic nonpilot",active:true,lmsSourceId:"PXYZ"});
  });
  const actor={id:"root",role:"ORG_ADMIN" as const,email:"qa@example.invalid",displayName:"Synthetic operator",projectIds:["live-ram","legacy"]};
  const make=(projectId:string,code:string,kind:"COMPANY"|"CONTRACTOR")=>
    createWorker(actor,{projectId,code,kind,name:"Synthetic worker",position:"Test",contractor:kind==="CONTRACTOR"?"Synthetic Contractor":undefined},db);
  const pilot=await make("live-ram","SYN-A","COMPANY");
  await make("live-ram","SYN-A","CONTRACTOR");
  const outsidePilot=await make("legacy","SYN-B","COMPANY");
  const legacyGrant=await issueAccess(actor,{workerId:pilot.id,kind:"COMPANY"},db);
  process.env.SITETALENT_LMS_MASTER_CATALOG_ENABLED="true";
  process.env.SITETALENT_COMPANY_ASSESSMENT_ENABLED="true";
  await assert.rejects(previewGuest({kind:"COMPANY",code:"SYN-A",accessCode:legacyGrant.accessCode},db),
    e=>e instanceof OpsError&&e.status===404);
  assert.equal(await previewManagedCode(actor,"SYN-A",db),null);
  assert.equal((await previewManagedCode(actor,"SYN-B",db))?.kind,"COMPANY");
  const change={skills:{s01:0},proposerEmployeeCode:"SYNTHETIC"};
  assert.deepEqual(await submitByCode("SYN-A",change,null,db),{received:true});
  assert.deepEqual(await submitByCode("SYN-A",change,null,db,undefined,"COMPANY"),{received:true});
  assert.equal((await db.list(ASSESSMENT_PROPOSALS)).length,0);
  assert.deepEqual(await submitByCode("SYN-A",change,null,db,undefined,"CONTRACTOR"),{received:true});
  assert.deepEqual(await submitByCode("SYN-B",change,null,db,undefined,"COMPANY"),{received:true});
  assert.equal((await db.list(ASSESSMENT_PROPOSALS)).length,2);

  const pending=(await listPending(actor,"legacy","SKILLS",db))[0];
  process.env.SITETALENT_COMPANY_ASSESSMENT_SCOPE="ALL_ACTIVE";
  assert.equal(companyAssessmentMode(),"ALL_ACTIVE");
  for(const native of ["P003","P018","P019","P020","P021","P022"]) {
    const id=native==="P003"?"live-ram":canonicalSiteTalentProjectId(native);
    const project={id,active:true,lmsSourceId:native};
    assert.equal(linkedCompanyAssessmentProject(project),native);
    assert.equal(companyAssessmentRouting(project),"CANONICAL");
    assert.equal(companyAssessmentRouting({...project,active:false}),"UNAVAILABLE");
  }
  assert.equal(companyAssessmentRouting({id:"live-ram",active:true,lmsSourceId:"P018"}),"UNAVAILABLE");
  assert.equal(companyAssessmentRouting({id:"local-only-legacy",active:true}),"LEGACY");
  assert.equal(companyAssessmentRouting({id:"live-ram",active:true}),"UNAVAILABLE");
  assert.equal(await previewManagedCode(actor,"SYN-B",db),null);
  await assert.rejects(saveAssessment(actor,{kind:"COMPANY",workerId:outsidePilot.id,skills:{s01:1},expectedRevision:outsidePilot.revision},db),
    e=>e instanceof OpsError&&e.status===409);
  await assert.rejects(decideProposal(actor,{id:pending.id,requestId:pending.requestId,decision:"APPROVE"},db),
    e=>e instanceof OpsError&&e.status===409);
  assert.equal((await decideProposal(actor,{id:pending.id,requestId:pending.requestId,decision:"REJECT"},db)).status,"REJECTED");
  assert.deepEqual(await submitByCode("SYN-B",change,null,db,undefined,"COMPANY"),{received:true});
  assert.equal((await listPending(actor,"legacy","SKILLS",db)).length,0);
  process.env.SITETALENT_COMPANY_ASSESSMENT_SCOPE="incorrect-configuration";
  assert.equal(companyAssessmentMode(),"OFF");
});
