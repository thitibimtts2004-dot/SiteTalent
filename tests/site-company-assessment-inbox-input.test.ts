import assert from "node:assert/strict";
import { test } from "node:test";
import { companyInboxStaffInput, companyInboxSubmitInput } from "../lib/assessment/company-inbox-contract";

test("a public claim forwards exact normalized codes, score zero and no identity or role fields",()=>{
  const unsafe={action:"decide",projectId:" P003 ",workerCode:" ทดสอบ-01 ",proposerEmployeeCode:" ผู้เสนอ-01 ",
    workerId:"not-an-anonymous-input",role:"admin",skills:{s01:0},note:"synthetic"};
  assert.deepEqual(companyInboxSubmitInput(unsafe),{action:"submit",projectId:"P003",workerCode:"ทดสอบ-01",
    proposerEmployeeCode:"ผู้เสนอ-01",skills:{s01:0},note:"synthetic"});
  assert.equal(companyInboxSubmitInput({...unsafe,projectId:"Mixed-ID",workerCode:"Dc-1"}).projectId,"Mixed-ID");
  assert.equal(companyInboxSubmitInput({...unsafe,projectId:"Mixed-ID",workerCode:"Dc-1"}).workerCode,"Dc-1");
  assert.equal(companyInboxSubmitInput({...unsafe,workerCode:" ＡＸ ",proposerEmployeeCode:" Ｎ-1 "}).workerCode,"ＡＸ");
  assert.equal(companyInboxSubmitInput({...unsafe,workerCode:" ＡＸ ",proposerEmployeeCode:" Ｎ-1 "}).proposerEmployeeCode,"Ｎ-1");
  assert.throws(()=>companyInboxSubmitInput({...unsafe,projectId:"Ｐ００３"}));
  assert.throws(()=>companyInboxSubmitInput({...unsafe,projectId:"P003/anything"}));
  assert.throws(()=>companyInboxSubmitInput({...unsafe,skills:{s01:undefined}}));
});
test("staff approval must confirm a specific versioned candidate; reject does not bind a worker",()=>{
  const ref={action:"decide",projectId:"site-a",claimId:"claim-1"};
  const approval={...ref,decision:"APPROVE",workerId:"worker-1",workerVersion:"test-version",revision:0,confirmIdentity:true,skills:{s01:0}};
  assert.deepEqual(companyInboxStaffInput(approval),approval);
  assert.throws(()=>companyInboxStaffInput({...approval,confirmIdentity:false}));
  assert.throws(()=>companyInboxStaffInput({...approval,workerVersion:""}));
  assert.throws(()=>companyInboxStaffInput({...approval,revision:-1}));
  assert.deepEqual(companyInboxStaffInput({...ref,decision:"REJECT",workerId:"irrelevant"}),
    {...ref,decision:"REJECT"});
});
