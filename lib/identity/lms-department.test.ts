import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultAssignedSite, departmentProjectSelection } from "./lms-department";
import { LMS_PROJECT_ACTIVE } from "./lms-project-catalog";

const row={id:"P003",siteTalentId:"site-home",projectName:"Home",status:LMS_PROJECT_ACTIVE,department:"PD01",projectCode:"LR",referenceCode:"",revision:"1:1"} as const;
const seen=[{id:"site-peer"},{id:"site-home"}];

test("home wins over ordering; missing or inactive home never picks another project",()=>{
  assert.equal(defaultAssignedSite("P003",[row],["site-peer","site-home"]),"site-home");
  assert.equal(defaultAssignedSite("P003",[row],["site-peer"]),"");
  assert.equal(defaultAssignedSite(undefined,[row],["site-home"]),"");
});
test("same-department selection is explicit, does not alter home, and denies other sites",()=>{
  assert.equal(departmentProjectSelection(undefined,"site-home",seen),"site-home");
  assert.equal(departmentProjectSelection("site-peer","site-home",seen),"site-peer");
  assert.equal(departmentProjectSelection(undefined,"site-home",seen),"site-home");
  assert.equal(departmentProjectSelection("site-other","site-home",seen),null);
  assert.equal(departmentProjectSelection(["site-home","site-other"],"site-home",seen),null);
  assert.equal(departmentProjectSelection(undefined,undefined,seen),"");
});
