import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { getLmsCompanyRoster } from "./lms-session";
import { canonicalSiteTalentProjectId } from "./lms-master-catalog";
import { LMS_PROJECT } from "./lms-principal";

test("exact company roster validates current scope and does not reconcile the project catalog", async t => {
  for (const [k,v] of Object.entries({
    SITETALENT_IDENTITY_MODE:"lms",
    SITETALENT_LMS_PARALLEL_ENABLED:"false",
    SITETALENT_LMS_MASTER_CATALOG_ENABLED:"true",
    SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED:"true",
    SITETALENT_LMS_PROJECT_MAP:JSON.stringify([{lmsId:"P003",siteTalentId:"legacy"}]),
    SITETALENT_LMS_OWNER_UIDS:"owner-md",
    SITETALENT_LMS_GOD_UIDS:"owner-god",
  })) {
    const before=process.env[k];
    process.env[k]=v;
    t.after(()=>{if(before===undefined) delete process.env[k]; else process.env[k]=before;});
  }
  const originalFetch=globalThis.fetch;
  t.after(()=>{globalThis.fetch=originalFetch;});
  const target=canonicalSiteTalentProjectId("P018");
  const now=Date.now();
  const idToken="synthetic.fake.bearer.jwt.token";
  const row={id:"DC1",projectId:"P018",code:"001",name:"Synthetic",position:"",active:true};
  let session:any;
  let scope:any;
  let mirror:any;
  let rows:unknown;
  let revokeOnRead:boolean;
  let upstreamStatus:number;
  const calls:string[]=[];
  function reset() {
    const uid="owner-md";
    session={uid,idToken,expiresAt:now+600_000,activityId:"a".repeat(32),lastActivityAt:now,lastWriteAt:now};
    scope={uid,exp:Math.floor(now/1000)+600,aud:LMS_PROJECT,iss:"https://securetoken.google.com/"+LMS_PROJECT,
      name:"Synthetic",username:"synthetic",roleId:"MD",projectLocationIds:[]};
    mirror={id:target,active:true,lmsSourceId:"P018"};
    rows=[row];
    calls.length=0;
    revokeOnRead=false;
    upstreamStatus=200;
  }
  globalThis.fetch=async (input,init)=>{
    const path=new URL(String(input)).pathname;
    calls.push(path);
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+idToken);
    if(path.endsWith("/scope")) return Response.json({data:scope});
    if(path.endsWith("/company-roster/query")) {
      const payload=JSON.parse(String(init?.body));
      assert.deepEqual(payload,{projectId:mirror.lmsSourceId});
      if(revokeOnRead) session=null;
      return Response.json({data:{workers:rows}},{status:upstreamStatus});
    }
    assert.fail("Unexpected upstream path: "+path);
  };
  const store={
    async get(bucket:string,key:string) {
      calls.push(bucket);
      if(bucket==="projects"){
        assert.equal(key,mirror.id);
        return mirror;
      }
      assert.equal(bucket,"lmsIdentitySessions");
      return session;
    },
  } as unknown as NonNullable<Parameters<typeof getLmsCompanyRoster>[2]>;
  const read=(site=target)=>getLmsCompanyRoster("A".repeat(43),site,store);

  await t.test("MD reads one routing record and live rows, with no catalog request",async()=>{
    reset();
    assert.deepEqual(await read(),[{...row,projectId:target}]);
    assert.deepEqual(calls,["lmsIdentitySessions","/api/auth/sitetalent/scope","projects","/api/auth/sitetalent/company-roster/query","lmsIdentitySessions"]);
  });
  await t.test("AM can read a configured, assigned legacy link",async()=>{
    reset();
    scope.roleId="AM";
    scope.projectLocationIds=["P003"];
    mirror={id:"legacy",active:true,lmsSourceId:"P003"};
    rows=[{...row,projectId:"P003"}];
    assert.deepEqual(await read("legacy"),[{...row,projectId:"legacy"}]);
  });
  for(const [label,mutate] of [
    ["unassigned AM",()=>{scope.roleId="AM";scope.projectLocationIds=["P003"];}],
    ["FM",()=>{scope.roleId="FM";scope.projectLocationIds=["P018"];}],
    ["MD not allowlisted",()=>{scope.uid=session.uid="another-md";}],
    ["GOD not allowlisted",()=>{scope.uid=session.uid="another-god";scope.roleId="GOD";}],
    ["mismatched UID",()=>{scope.uid="someone-else";}],
    ["closed mirror",()=>{mirror.active=false;}],
    ["mismatched routing link",()=>{mirror.lmsSourceId="P003";}],
    ["locked session",()=>{session.lastActivityAt=now-600_000;}],
  ] as const) await t.test("rejects "+label+" before roster call",async()=>{
    reset();
    mutate();
    await assert.rejects(read());
    assert(!calls.some(x=>x.endsWith("/company-roster/query")));
  });
  await t.test("fails closed if LMS refuses or returns another project's rows",async()=>{
    reset();
    upstreamStatus=403;
    await assert.rejects(read(),{status:403});
    reset();
    rows=[{...row,projectId:"P003"}];
    await assert.rejects(read(),{status:503});
  });
  await t.test("parallel workspace session keeps its binding and does not use global mode",async()=>{
    reset();
    process.env.SITETALENT_IDENTITY_MODE="local";
    process.env.SITETALENT_LMS_PARALLEL_ENABLED="true";
    try {
      session.workspaceBinding=createHash("sha256").update("parallel|"+process.env.SITETALENT_LMS_PROJECT_MAP).digest("hex");
      const workspaceRead=()=>getLmsCompanyRoster("lw1_"+"A".repeat(43),target,store);
      assert.deepEqual(await workspaceRead(),[{...row,projectId:target}]);
      reset();
      session.workspaceBinding="wrong";
      await assert.rejects(workspaceRead(),{status:403});
      assert.deepEqual(calls,["lmsIdentitySessions"]);
    } finally {
      process.env.SITETALENT_IDENTITY_MODE="lms";
      process.env.SITETALENT_LMS_PARALLEL_ENABLED="false";
    }
  });
  await t.test("fails closed on logout during the roster call",async()=>{
    reset();
    revokeOnRead=true;
    await assert.rejects(read(),{status:403});
  });
});
