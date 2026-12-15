import assert from "node:assert/strict";
import { test } from "node:test";
import { canManageLmsSystem, canUseLmsSite, lmsPrincipal, LMS_PROJECT, type LmsIdentitySource } from "./lms-principal";

const links=[{lmsId:"LMS-A",siteTalentId:"st-a"},{lmsId:"LMS-B",siteTalentId:"st-b"}];
const token={uid:"qa-user",aud:LMS_PROJECT,iss:`https://securetoken.google.com/${LMS_PROJECT}`};
const profile={id:token.uid,roleId:"FM",isActive:true,projectLocationIds:["LMS-A"]};
function source(p=profile,c=token): LmsIdentitySource {
  return {
    verifyIdToken:async(_ignored,checkRevoked)=>{assert.equal(checkRevoked,true);return c;},
    loadProfile:async uid=>{ assert.equal(uid,c.uid);return p; },
  };
}
test("Foreman can search and submit only in the assigned site, cannot approve or move workers",async()=>{
  const who=await lmsPrincipal("synthetic",source(),links);
  assert.equal(canUseLmsSite(who,"st-a","SEARCH_WORKERS"),true);
  assert.equal(canUseLmsSite(who,"st-a","SUBMIT_ASSESSMENT"),true);
  for (const op of ["REVIEW_ASSESSMENT","MANAGE_WORKERS","TRANSFER_WORKERS"] as const)
    assert.equal(canUseLmsSite(who,"st-a",op),false);
  assert.equal(canUseLmsSite(who,"st-b","SEARCH_WORKERS"),false);
});
test("Admin does not inherit company-wide authority; assignments and disabling are re-read",async()=>{
  const enabled={...profile,roleId:"AM"}, provider=source(enabled);
  const first=await lmsPrincipal("synthetic",provider,links);
  assert.equal(canUseLmsSite(first,"st-a","REVIEW_ASSESSMENT"),true);
  assert.equal(canUseLmsSite(first,"st-b","MANAGE_WORKERS"),false);
  enabled.projectLocationIds=["LMS-B"];
  assert.deepEqual((await lmsPrincipal("synthetic",provider,links)).projectIds,["st-b"]);
  enabled.isActive=false;
  await assert.rejects(lmsPrincipal("synthetic",provider,links));
});
test("wrong issuer, wrong Firebase project and revoked verification never resolve a profile",async()=>{
  for (const c of [{...token,aud:"sitetalent-b9bb5"},{...token,iss:"https://untrusted.example.invalid"}]) {
    const s=source(profile,c);s.loadProfile=()=>assert.fail("must not access profile");
    await assert.rejects(lmsPrincipal("synthetic",s,links));
  }
  const s=source();s.verifyIdToken=async()=>{throw new Error("revoked");};
  s.loadProfile=()=>assert.fail("must not access profile");
  await assert.rejects(lmsPrincipal("synthetic",s,links));
});
test("unknown roles, unmatched identity, empty scope and ambiguous mappings fail closed",async()=>{
  for(const p of [{...profile,roleId:"MD"},{...profile,id:"different"},
      {...profile,projectLocationIds:[]},{...profile,projectLocationIds:["LMS-UNKNOWN"]}]) {
    await assert.rejects(lmsPrincipal("synthetic",source(p),links));
  }
  await assert.rejects(lmsPrincipal("synthetic",source(),[...links,{lmsId:"LMS-C",siteTalentId:"st-a"}]));
});

test("only verified LMS GOD can manage system settings and all linked sites",async()=>{
  const god={...profile,roleId:"GOD",projectLocationIds:[]};
  const who=await lmsPrincipal("synthetic",source(god),links);
  assert.equal(canManageLmsSystem(who),true);
  assert.deepEqual(who.projectIds,["st-a","st-b"]);
  assert.equal(canUseLmsSite(who,"st-b","REVIEW_ASSESSMENT"),true);
  assert.equal(canUseLmsSite(who,"not-linked","MANAGE_WORKERS"),false);
  assert.equal(canManageLmsSystem(await lmsPrincipal("synthetic",source(god),[])),true);
  for(const roleId of ["AM","FM"])
    assert.equal(canManageLmsSystem(await lmsPrincipal("synthetic",source({...profile,roleId}),links)),false);
  await assert.rejects(lmsPrincipal("synthetic",source({...god,isActive:false}),links));
});
test("claims cannot promote a scoped LMS profile to GOD",async()=>{
  const claimWithRole={...token,role:"GOD"};
  const who=await lmsPrincipal("synthetic",source({...profile,roleId:"AM"},claimWithRole),links);
  assert.equal(canManageLmsSystem(who),false);
  assert.equal(canUseLmsSite(who,"st-b","TRANSFER_WORKERS"),false);
});
