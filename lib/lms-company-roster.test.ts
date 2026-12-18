import assert from "node:assert/strict";
import test from "node:test";
import { parseLmsCompanyRoster } from "./lms-company-roster";
import { canonicalSiteTalentProjectId } from "./identity/lms-master-catalog";

const linked=[{lmsId:"P003",siteTalentId:"live-ramintra"}];
const first={id:"dc-one",projectId:"P003",code:"DC001",name:"Synthetic",position:"",active:true};
const newer={...first,id:"dc-two",projectId:"P027",active:false};
test("maps original and newly added projects without copying the worker records",()=>{
  const derived=canonicalSiteTalentProjectId("P027");
  assert.deepEqual(parseLmsCompanyRoster([first,newer],linked,["live-ramintra",derived],null).map(x=>[x.projectId,x.active]),
    [["live-ramintra",true],[derived,false]]);
});
test("rejects foreign project, duplicate worker IDs and mismatched exact scope",()=>{
  assert.throws(()=>parseLmsCompanyRoster([newer],linked,["live-ramintra"],null),{status:503});
  assert.throws(()=>parseLmsCompanyRoster([first,first],linked,["live-ramintra"],null),{status:503});
  assert.throws(()=>parseLmsCompanyRoster([newer],linked,["live-ramintra",canonicalSiteTalentProjectId("P027")],"live-ramintra"),{status:503});
});
