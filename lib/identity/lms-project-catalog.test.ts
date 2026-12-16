import { test } from "node:test";
import assert from "node:assert/strict";
import { LMS_PROJECT_STATUSES, lmsProjectEditorUrl, overlayProjectLabels, parseLmsProjects, projectDisplays } from "./lms-project-catalog";
const base={id:"LMS-A",projectName:"Name from LMS",projectCode:"CODE",referenceCode:"REF",department:"PD01",status:LMS_PROJECT_STATUSES[0],revision:"0:1"};
const links=[{lmsId:"LMS-A",siteTalentId:"site-a"}];
test("catalog joins only exact requested immutable IDs and rejects a duplicate or extra record",()=>{
 assert.equal(parseLmsProjects([{...base,id:"BODY-OVERRIDE"}],links),null);
 assert.equal(parseLmsProjects([base,base],[...links,{lmsId:"LMS-B",siteTalentId:"site-b"}]),null);
 assert.equal(parseLmsProjects([{...base,status:"invalid"}],links),null);
 assert.deepEqual(parseLmsProjects([{...base,unrelated:"omit"}],links),[{...base,siteTalentId:"site-a"}]);
});
test("catalog changes name and availability without replacing SiteTalent identity or history alias",()=>{
 const local=[{id:"site-a",name:"Old label",active:true,legacySiteName:"Legacy joined key"}];
 const catalog=parseLmsProjects([{...base,status:LMS_PROJECT_STATUSES[1]}],links)!;
 assert.deepEqual(overlayProjectLabels(local,projectDisplays(catalog)),[
  {id:"site-a",name:"Name from LMS",legacySiteName:"Legacy joined key",active:false},
 ]);
 assert.equal(local[0].name,"Old label");
});
test("native editor URL keeps the LMS origin and uses the canonical identity only",()=>{
 assert.equal(lmsProjectEditorUrl("create"),"https://labor-management-system-33b06.web.app/project-management/?editor=create");
 assert.equal(lmsProjectEditorUrl("edit","P003"),"https://labor-management-system-33b06.web.app/project-management/?editor=edit&projectId=P003");
 assert.throws(()=>lmsProjectEditorUrl("edit","https://example.invalid"));
});

test("a mapped legacy project remains usable when referenceCode is blank",()=>{
 const p003={...base,id:"P003",projectName:"Live Ramintra",projectCode:"LR",referenceCode:""};
 const live=[{lmsId:"P003",siteTalentId:"live-ramintra"}];
 assert.deepEqual(parseLmsProjects([p003],live),[{...p003,siteTalentId:"live-ramintra"}]);
 assert.equal(parseLmsProjects([{...p003,id:"P004"}],live),null);
 assert.equal(parseLmsProjects([{...p003,referenceCode:"a".repeat(51)}],live),null);
});
