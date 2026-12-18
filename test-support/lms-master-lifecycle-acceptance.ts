import assert from "node:assert/strict";
import { signInLms,signInLmsWorkspace,getLmsSession,getLmsDepartmentProjects } from "../lib/identity/lms-session";
import { createMemoryOpsStore } from "../lib/ops-db";
import { assertProjectAccess } from "../lib/ops-contract";
const base="http://127.0.0.1:3446", authToken="unit_test_lms_token_only_not_real";
let uid="synthetic-am",roleId="AM";
const active="กำลังดำเนินการอยู่", closed="ปิดโครงการ";
const parallel=process.argv.includes("--parallel");
Object.assign(process.env,{
  SITETALENT_LMS_PARALLEL_ENABLED:parallel?"true":"false",
  SITETALENT_LMS_OWNER_UIDS:"synthetic-md",
  SITETALENT_OPS_TEST_MODE:"memory",SITETALENT_IDENTITY_MODE:parallel?"local":"lms",SITETALENT_LMS_MASTER_CATALOG_ENABLED:"true",
  SITETALENT_LMS_DEPARTMENT_READ_ENABLED:"true",SITETALENT_LMS_ORIGIN:base,SITETALENT_LMS_AUTH_EMULATOR_ORIGIN:base,
  SITETALENT_LMS_FIREBASE_WEB_KEY:"fake_key",SITETALENT_LMS_PROJECT_MAP:JSON.stringify([{lmsId:"P003",siteTalentId:"legacy-site"}]),
});
const row=(id:string,projectName:string,department:string,status=active,revision="50:1")=>
  ({id,projectName,department,status,revision,referenceCode:"",projectCode:id});
let rows=[row("P003","Existing","PD01"),row("P023","New from LMS","PD01"),row("P030","Other department","PD02")];
let failed=false;
globalThis.fetch=async(input,init)=>{
  const url=new URL(String(input));assert.equal(url.origin,base);
  if(url.pathname.endsWith("/login"))return Response.json({data:{token:authToken,user:{id:uid}}});
  if(url.pathname.endsWith(":signInWithCustomToken"))return Response.json({idToken:authToken});
  if(url.pathname.endsWith("/scope"))return Response.json({data:{uid,roleId,name:"Fake",
    username:"demo",aud:"labor-management-system-33b06",iss:"https://securetoken.google.com/labor-management-system-33b06",
    exp:Math.floor(Date.now()/1000)+3600,projectLocationIds:["P003","P023"],siteTalentDepartment:"PD01",siteTalentHomeProjectId:"P003"}});
  if(url.pathname.endsWith("/projects/query")){
    const {visibility}=JSON.parse(String(init?.body));
    if(failed)return Response.json({},{status:503});
    if(visibility==="master")return Response.json({data:{projects:rows.filter(p=>roleId==="MD"||["P003","P023"].includes(p.id))}});
    if(visibility==="master-department")return Response.json({data:{projects:rows.filter(p=>p.department==="PD01"&&p.status===active)}});
  }
  throw Error("Unexpected synthetic URL "+url.pathname);
};
async function test(){
  const store=createMemoryOpsStore();
  await store.run(async tx=>{
    tx.set("projects","legacy-site",{id:"legacy-site",name:"Old cached",active:true,legacySiteName:"Old alias"});
    tx.set("contractorWorkforce","keep",{projectId:"legacy-site",name:"Existing synthetic worker"});
  });
  const {token}=await (parallel?signInLmsWorkspace:signInLms)("demo","synthetic-password",store);
  let session=await getLmsSession(token,store);
  assert.ok(session);assert.equal(session.defaultProjectId,"legacy-site");
  const newSite=session.actor.projectIds.find(id=>id!=="legacy-site");assert.ok(newSite);
  assert.equal((await getLmsDepartmentProjects(token,store))?.projects.length,2);
  rows=[row("P003","Renamed and moved","PD02",active,"51:1"),row("P023","New from LMS","PD01"),rows[2]];
  assert.equal((await store.get<{name:string}>("projects","legacy-site"))?.name,"Existing");
  session=await getLmsSession(token,store);assert.ok(session);
  assert.equal(session.projectDisplays?.find(p=>p.id==="legacy-site")?.name,"Renamed and moved");
  assert.deepEqual((await getLmsDepartmentProjects(token,store))?.projects.map(p=>p.id),[newSite]);
  rows=[row("P003","Renamed and moved","PD02",closed,"52:1"),rows[1],rows[2]];
  session=await getLmsSession(token,store);assert.ok(session);
  assert.throws(()=>assertProjectAccess(session!.actor,"legacy-site"),{status:403});
  assert.equal(session.defaultProjectId,"");
  assert.deepEqual(await store.get("contractorWorkforce","keep"),{projectId:"legacy-site",name:"Existing synthetic worker"});
  failed=true;assert.equal(await getLmsSession(token,store),null);
  failed=false;rows=rows.filter(p=>p.id!=="P003");
  session=await getLmsSession(token,store);assert.ok(session);
  assert.throws(()=>assertProjectAccess(session!.actor,"legacy-site"),{status:403});
  roleId="MD";uid="synthetic-md";
  const owner=await (parallel?signInLmsWorkspace:signInLms)("demo","synthetic-password",store);
  const overview=await getLmsSession(owner.token,store);
  assert.equal(overview?.actor.role,"ORG_ADMIN");
  assert.ok(overview?.lmsCatalog?.some(p=>p.id==="P030"));
  assert.equal(overview?.canManageLmsAccounts,false);
  console.log(parallel?"parallel LMS entry":"LMS-only entry","PASS synthetic master session: add, rename, reassign, close, remove, historic roster intact, outage fails closed.");
}
test().catch(error=>{console.error(error);process.exitCode=1;});
