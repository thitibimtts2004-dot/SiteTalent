import assert from "node:assert/strict";
import {NextRequest} from "next/server";
import {POST} from "../app/api/identity/[action]/route";
import {getLmsSession} from "../lib/identity/lms-session";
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
    return disabled?Response.json({},{status:401}):Response.json({data:{uid,name,username:name,roleId:"MD",aud:"labor-management-system-33b06",iss:"https://securetoken.google.com/labor-management-system-33b06",projectLocationIds:["P003"],exp:Math.floor(Date.now()/1000)+3600}});
  }
  if(u.pathname.endsWith("/projects/query")){
    if(!catalogAvailable)return Response.json({},{status:404});
    const ids=JSON.parse(String(init?.body)).ids;
    assert.deepEqual(ids,process.env.SITETALENT_IDENTITY_MODE==="lms"?["P003","P004"]:["P003"]);
    return Response.json({data:{projects:ids.map((id:string)=>({id,projectName:id,projectCode:id,referenceCode:id,department:"PD",revision:"0:1",status:id==="P004"||!activeNow?"ระงับชั่วคราว":"กำลังดำเนินการอยู่"}))}});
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

}
main().catch(e=>{console.error(e);process.exitCode=1});
