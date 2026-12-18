import { createHash } from "node:crypto";
import { OpsError,type OpsProject } from "../ops-contract";
import type { OpsStore } from "../ops-db";
import { LMS_PROJECT_ACTIVE,parseLmsProjects,type LinkedLmsProject } from "./lms-project-catalog";

type SiteLink={lmsId:string;siteTalentId:string};
type Mirror=OpsProject&{lmsSourceId?:string;lmsSourceRevision?:string};
const masterIdPrefix="lms-project-";
export const canonicalSiteTalentProjectId=(id:string)=>masterIdPrefix+createHash("sha256").update(id).digest("hex");
const unavailable=()=>new OpsError(503,"ตรวจสอบทะเบียนโครงการ LMS ไม่ได้ กรุณาลองใหม่");

export function linkCanonicalCatalog(value:unknown, established:readonly SiteLink[]):LinkedLmsProject[] {
  if (!Array.isArray(value)||value.length>200) throw unavailable();
  const configured=new Map(established.map(x=>[x.lmsId,x.siteTalentId]));
  const protectedIds=new Set(established.map(x=>x.siteTalentId));
  const mapped:SiteLink[]=[];
  for (const row of value) {
    if (!row || typeof row.id!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(row.id)) throw unavailable();
    const old=configured.get(row.id);
    const target=old??canonicalSiteTalentProjectId(row.id);
    if (!old&&protectedIds.has(target)) throw unavailable();
    mapped.push({lmsId:row.id,siteTalentId:target});
  }
  if (new Set(mapped.map(x=>x.siteTalentId)).size!==mapped.length) throw unavailable();
  const catalog=parseLmsProjects(value,mapped);
  if (!catalog || catalog.some(row=>!/^\d{1,12}:\d{1,9}$/.test(row.revision))) throw unavailable();
  return catalog;
}

function newerThan(left:string,right:string){
  const [ls,ln]=left.split(":").map(Number),[rs,rn]=right.split(":").map(Number);
  return ls>rs||(ls===rs&&ln>rn);
}

/** SiteTalent retains only routing records, with the original IDs/legacy aliases and no roster edits. */
export async function projectRoutingMirrors(store:OpsStore,catalog:readonly LinkedLmsProject[], established:readonly SiteLink[]) {
  const approved=new Map(established.map(row=>[row.siteTalentId,row.lmsId]));
  const check=(old:Mirror|null,row:LinkedLmsProject)=>{
    if(old&&(old.id!==row.siteTalentId||(old.lmsSourceId&&old.lmsSourceId!==row.id)||
        (!old.lmsSourceId&&approved.get(row.siteTalentId)!==row.id))) throw unavailable();
    if(old?.lmsSourceRevision&&newerThan(old.lmsSourceRevision,row.revision)) throw unavailable();
  };
  const matches=(old:Mirror|null,row:LinkedLmsProject)=>old?.lmsSourceId===row.id&&old.lmsSourceRevision===row.revision
    &&old.name===row.projectName&&old.active===(row.status===LMS_PROJECT_ACTIVE);
  const update:LinkedLmsProject[]=[];
  const current=await Promise.all(catalog.map(row=>store.get<Mirror>("projects",row.siteTalentId)));
  for (const [index,row] of catalog.entries()) {
    check(current[index],row);
    if(!matches(current[index],row)&&(current[index]||row.status===LMS_PROJECT_ACTIVE))update.push(row);
  }
  if (!update.length) return;
  await store.run(async tx=>{
    const existing=await Promise.all(update.map(row=>tx.get<Mirror>("projects",row.siteTalentId)));
    for (const [index,row] of update.entries()) {
      const old=existing[index];check(old,row);
      if(matches(old,row)||(!old&&row.status!==LMS_PROJECT_ACTIVE))continue;
      tx.set("projects",row.siteTalentId,{...old,id:row.siteTalentId,name:row.projectName,
        active:row.status===LMS_PROJECT_ACTIVE,lmsSourceId:row.id,lmsSourceRevision:row.revision});
    }
  });
}
