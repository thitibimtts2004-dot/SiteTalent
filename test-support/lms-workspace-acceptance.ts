import assert from "node:assert/strict";
import {NextRequest} from "next/server";
import {POST} from "../app/api/identity/[action]/route";
import {getLmsSession} from "../lib/identity/lms-session";
import {adminOverview,getSessionFromToken} from "../lib/identity/service";
import {opsStore} from "../lib/ops-db";
import {assertProjectAccess} from "../lib/ops-contract";
const origin="http://127.0.0.1:3000";
const lms="http://127.0.0.1:3446";
const active="site-a", suspended="site-s", missing="site-u";
const uid="synthetic-md";
const token="synthetic_fixture_token_00000000000";
const name="synthetic.user";
const email="synthetic.user@example.invalid";
const pw="synthetic-only-password";
Object.assign(process.env, {SITETALENT_AUTH_ORIGIN:origin, SITETALENT_OPS_TEST_MODE:"memory",SITETALENT_IDENTITY_MODE:"lms",SITETALENT_LMS_PROJECT_CATALOG_ENABLED:"true",SITETALENT_LMS_ORIGIN:lms,SITETALENT_LMS_AUTH_EMULATOR_ORIGIN:lms,SITETALENT_LMS_FIREBASE_WEB_KEY:"fake_key",SITETALENT_LMS_OWNER_UIDS:uid,SITETALENT_LMS_PROJECT_MAP: JSON.stringify([{lmsId:"P003",siteTalentId:active},{lmsId:"P004",siteTalentId:suspended}])});
let loginCalls=0, disabled=false, catalogAvailable=true, activeNow=true;
let roleId="MD", assigned=["P003"], delegated=false, grantCalls=0, inviteCalls=0, enrollCalls=0;
globalThis.fetch=async (input,init)=>{
  const u=new URL(String(input));
  assert.equal(u.origin,lms,"no production calls");
  if(u.pathname==="/api/auth/login"){
    loginCalls++;
    const {username,password}=JSON.parse(String(init?.body));
    return [name,email].includes(username)&&password===pw?Response.json({data:{token,user:{id:uid}}}):Response.json({},{status:401});
  }
  if(u.pathname.endsWith(":signInWithCustomToken"))return Response.json({idToken:token});
  if(u.pathname.endsWith("/scope")) {
    return disabled?Response.json({},{status:401}):Response.json({data:{uid,name,username:name,roleId,aud:"labor-management-system-33b06",iss:"https://securetoken.google.com/labor-management-system-33b06",projectLocationIds:assigned,canManageSiteTalentAccounts:delegated,exp:Math.floor(Date.now()/1000)+3600}});
  }
  if(u.pathname.endsWith("/projects/query")){
    if(!catalogAvailable)return Response.json({},{status:404});
    const ids=JSON.parse(String(init?.body)).ids;
    assert.deepEqual(ids,(process.env.SITETALENT_IDENTITY_MODE==="lms"||process.env.SITETALENT_LMS_PARALLEL_ENABLED==="true"&&roleId==="MD")?["P003","P004"]:assigned);
    return Response.json({data:{projects:ids.map((id:string)=>({id,projectName:id,projectCode:id,referenceCode:id==="P003"?"":id,department:"PD",revision:"0:1",status:id==="P004"||!activeNow?"ระงับชั่วคราว":"กำลังดำเนินการอยู่"}))}});
  }
  if(u.pathname.endsWith("/project-grants")){
    assert.equal((init?.headers as Record<string,string>).Authorization,"Bearer "+token);
    assert.deepEqual(JSON.parse(String(init?.body)),{uid:"member-fixture",projectLocationIds:["P003"]});
    grantCalls++;
    return Response.json({data:{granted:true}});
  }
  if(u.pathname.endsWith("/invitations")){
    assert.deepEqual(JSON.parse(String(init?.body)).projectLocationIds,["P003"]);
    inviteCalls++;
    return Response.json({data:{code:"a".repeat(43),expiresAt:Date.now()+3_600_000}});
  }
  if(u.pathname.endsWith("/enroll")){
    if(JSON.parse(String(init?.body)).code!=="a".repeat(43))return Response.json({},{status:400});
    enrollCalls++;
    return Response.json({data:{registered:true}});
  }
  throw Error(u.pathname);
};
async function action(action:string, data:Record<string,string>, cookie?: string){
 const f=new URLSearchParams(data);
 const headers=new Headers({"content-type":"application/x-www-form-urlencoded",origin});
 if(cookie)headers.set("cookie","sitetalent_session="+cookie);
 return POST(new NextRequest(origin+"/api/identity/"+action,{method:"POST",headers,body:f.toString()}),{params:Promise.resolve({action})});
}
async function main(){
 const store=opsStore();
 await store.run(async tx=>{for(const id of [active,suspended,missing])tx.set("projects",id,{id,name:id,active:true});});
 for(const identifier of [name,email]){
   const reply=await action("login",{username:identifier,password:pw});
   assert.equal(reply.headers.get("location"),origin+"/operations");
   const sessionId=reply.cookies.get("sitetalent_session")?.value; assert.ok(sessionId);
   const session=await getLmsSession(sessionId); assert.ok(session);
   assert.equal(session.actor.id,"lms_"+uid);
   assert.equal(session.canIssueLmsInvites,false);
   assert.deepEqual(session.actor.projectIds,[active]);
   assert.doesNotThrow(()=>assertProjectAccess(session.actor,active));
   for(const denied of [suspended,missing])assert.throws(()=>assertProjectAccess(session.actor,denied));
   const local=process.env.SITETALENT_IDENTITY_MODE; process.env.SITETALENT_IDENTITY_MODE="local";
   assert.equal(await getLmsSession(sessionId),null);
   process.env.SITETALENT_IDENTITY_MODE=local;
   disabled=true;
   assert.equal(await getLmsSession(sessionId),null);
   disabled=false;
   await action("logout",{},sessionId);
   assert.equal(await getLmsSession(sessionId),null);
   console.log(identifier===name?"PASS username without @":"PASS mocked verified email alias","same UID; active mapped project only; revoke and logout");
 }
 process.env.SITETALENT_IDENTITY_MODE="local";
 const old=await action("login",{email:name,password:pw});
 assert.equal(old.cookies.has("sitetalent_session"),false);
 assert.equal(loginCalls,2);
 console.log("PASS local mode does not forward LMS credentials");
 const request={provider:"lms",username:name,password:pw};
 assert.equal((await action("login",request)).cookies.has("sitetalent_session"),false);
 assert.equal(loginCalls,2);
 const policy=[uid,name,"P003",active,new Date(Date.now()+3600_000).toISOString().replace(/\.\d{3}Z$/,"Z")].join("|");
 process.env.SITETALENT_LMS_WORKSPACE_ACCESS=policy;
 assert.equal((await action("login",{...request,username:email})).cookies.has("sitetalent_session"),false);
 assert.equal(loginCalls,2);
 catalogAvailable=false;
 assert.equal((await action("login",request)).cookies.has("sitetalent_session"),false);
 catalogAvailable=true;
 const resp=await action("login",request);
 assert.equal(resp.headers.get("location"),origin+"/operations");
 assert.equal(resp.cookies.has("sitetalent_remembered"),false);
 const workspace=resp.cookies.get("sitetalent_session")?.value;
 assert.match(workspace??"",/^lw1_/); assert.ok(workspace);
 const sess=await getLmsSession(workspace); assert.ok(sess);
 assert.equal(sess.actor.role,"SITE_ADMIN");
 assert.deepEqual(sess.actor.projectIds,[active]);
 assert.equal(await getLmsSession(workspace.slice(4)),null);
 activeNow=false;assert.equal(await getLmsSession(workspace),null);activeNow=true;
 assert.equal((await action("activity",{ageMs:"0"},workspace)).status,200);
 assert.equal((await action("passkey-login-start",{},workspace)).status,403);
 const now=Date.now; Date.now=()=>now()+301_000;
 try {assert.equal(await getLmsSession(workspace),null);} finally {Date.now=now;}
 delete process.env.SITETALENT_LMS_WORKSPACE_ACCESS;
 assert.equal(await getLmsSession(workspace),null);
 process.env.SITETALENT_LMS_WORKSPACE_ACCESS=policy;
 await action("logout",{},workspace);
 assert.equal(await getLmsSession(workspace),null);
 console.log("PASS scoped workspace sign-in, unavailable/suspended denies, activity, idle timeout, rollback, logout");
 delete process.env.SITETALENT_LMS_WORKSPACE_ACCESS;
 const localEmail="local.demo@example.invalid";
 process.env.SITETALENT_BOOTSTRAP_EMAIL=localEmail;
 process.env.SITETALENT_BOOTSTRAP_PASSWORD="local synthetic password only";
 const localLogin=await action("login",{email:localEmail,password:process.env.SITETALENT_BOOTSTRAP_PASSWORD});
 const localCookie=localLogin.cookies.get("sitetalent_session")?.value;
 assert.ok(localCookie);
 process.env.SITETALENT_LMS_PARALLEL_ENABLED="true";
 assert.ok(await getSessionFromToken(localCookie));
 const md=(await action("login",request)).cookies.get("sitetalent_session")?.value;
 assert.ok(md);
 const mdSession=await getLmsSession(md);assert.equal(mdSession?.actor.role,"ORG_ADMIN");assert.ok(mdSession);
 assert.deepEqual((await adminOverview(mdSession.actor)).accounts,[]);
 assert.deepEqual((await adminOverview(mdSession.actor)).projects.map(p=>p.id),[active]);
 assert.deepEqual(mdSession.actor.projectIds,[active]);
 assert.equal(await getLmsSession(localCookie),null);
 const grant={uid:"member-fixture",projectLocationIds:"P003"};
 const invite={mode:"create",email,employeeId:"10001",department:"PD01",roleId:"FM",projectLocationIds:"P003",verified:"yes"};
 const denied=async (act:string,input:Record<string,string>,cookie:string)=>{
   const response=await action(act,input,cookie);
   assert.ok(response.status===403||new URL(response.headers.get("location")??origin).searchParams.has("error"));
 };
 await denied("lms-project-grant",grant,localCookie);
 await denied("lms-project-grant",grant,md);
 assert.equal(grantCalls,0);
 delegated=true;
 assert.equal((await getLmsSession(md))?.canManageLmsAccounts,true);
 await denied("lms-project-grant",{...grant,projectLocationIds:"P004"},md);
 await denied("lms-invite",{...invite,projectLocationIds:"P004"},md);
 assert.equal(grantCalls,0);
 assert.equal(inviteCalls,0);
 assert.match((await action("lms-project-grant",grant,md)).headers.get("location")??"",/notice=/);
 assert.equal((await action("lms-invite",invite,md)).status,200);
 assert.equal(grantCalls,1);
 assert.equal(inviteCalls,1);
 await denied("register",{email,displayName:"Legacy request",projectId:active,password:pw,confirmPassword:pw},localCookie);
 assert.equal(enrollCalls,0);
 const enrolled=await action("register",{code:"a".repeat(43),email,displayName:"Synthetic",username:name,password:pw,confirmPassword:pw});
 assert.match(enrolled.headers.get("location")??"",/provider=lms/);
 assert.equal(enrollCalls,1);
 delegated=false;
 await denied("lms-project-grant",grant,md);
 assert.equal(grantCalls,1);
 console.log("PASS LMS admin capability monitored, active mappings only, invite-only enrollment; no local registration during transition");
 for(const role of ["AM","FM"]) {
   roleId=role; assigned=["P003"];
   const res=await action("login",request);
   assert.equal(res.headers.get("location"),origin+(role==="FM"?"/assess":"/operations"));
   const key=res.cookies.get("sitetalent_session")?.value; assert.ok(key);
   assert.deepEqual((await getLmsSession(key))?.actor.projectIds,[active]);
 }
 assigned=["unmapped"];
 assert.equal((await action("login",request)).cookies.has("sitetalent_session"),false);
 roleId="AM"; assigned=["P003"]; activeNow=false;
 assert.equal((await action("login",request)).cookies.has("sitetalent_session"),false);
 activeNow=true; catalogAvailable=false;
 assert.equal((await action("login",request)).cookies.has("sitetalent_session"),false);
 delete process.env.SITETALENT_LMS_PARALLEL_ENABLED;
 assert.equal(await getLmsSession(md),null);
 assert.ok(await getSessionFromToken(localCookie));
 console.log("PASS parallel MD/AM/FM, keeps local sessions, blocks unmapped/suspended projects, reverses safely");

}
main().catch(e=>{console.error(e);process.exitCode=1});
