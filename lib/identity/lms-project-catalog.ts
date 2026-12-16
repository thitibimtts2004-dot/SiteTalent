import { type OpsProject } from "../ops-contract";
import { LMS_WEB } from "./lms-mode";

export const LMS_PROJECT_STATUSES = ["กำลังดำเนินการอยู่", "ระงับชั่วคราว", "ปิดโครงการ"] as const;
export type LmsProjectStatus = (typeof LMS_PROJECT_STATUSES)[number];
export const LMS_PROJECT_ACTIVE: LmsProjectStatus = LMS_PROJECT_STATUSES[0];
const idShape = /^[A-Za-z0-9_-]{1,128}$/;
type Link = {lmsId:string;siteTalentId:string};
export type LmsProject = {
  id:string; projectName:string; projectCode:string; referenceCode:string; department:string; status:LmsProjectStatus; revision:string;
};
export type LinkedLmsProject = LmsProject & {siteTalentId:string};
export type ProjectDisplay = { id:string; name:string; lmsActive:boolean; };

/** Project names are display values only. Joins always use scoped immutable IDs. */
export function parseLmsProjects(value:unknown, links:readonly Link[]):LinkedLmsProject[] | null {
  if (!Array.isArray(value) || value.length>links.length) return null;
  const index=new Map(links.map(l=>[l.lmsId,l.siteTalentId]));
  const seen=new Set<string>();
  const out:LinkedLmsProject[]=[];
  for (const raw of value) {
    const text=(v:unknown,size:number)=>typeof v==="string"&&v.trim().length>0&&v.length<=size;
    if (!raw || typeof raw.id!=="string" || !idShape.test(raw.id) || !index.has(raw.id) || seen.has(raw.id) ||
        !text(raw.projectName,200)||!text(raw.projectCode,50)||
        // Legacy LMS rows can have no display-only reference. Join and authorize only by immutable document ID.
        typeof raw.referenceCode!=="string"||raw.referenceCode.length>50||
        !text(raw.department,64)||!text(raw.revision,200)||!LMS_PROJECT_STATUSES.includes(raw.status)) return null;
    seen.add(raw.id);
    out.push({id:raw.id,siteTalentId:index.get(raw.id)!,projectName:raw.projectName,projectCode:raw.projectCode,
      referenceCode:raw.referenceCode,department:raw.department,status:raw.status,revision:raw.revision});
  }
  return out;
}
export function projectDisplays(projects:readonly LinkedLmsProject[]):ProjectDisplay[] {
  return projects.map(p=>({id:p.siteTalentId,name:p.projectName,lmsActive:p.status===LMS_PROJECT_ACTIVE}));
}
/** Overlay an authorized label; do not change SiteTalent keys or legacy roster aliases. */
export function overlayProjectLabels(local:readonly OpsProject[], displays?:readonly ProjectDisplay[]):OpsProject[] {
  if (!displays) return [...local];
  const index=new Map(displays.map(p=>[p.id,p]));
  return local.map(p=>{
    const live=index.get(p.id);
    return live?{...p,name:live.name,active:p.active&&live.lmsActive}:p;
  });
}
export function lmsProjectEditorUrl(action:"create"|"edit", id?:string):string {
  if (action==="edit" && (!id || !idShape.test(id))) throw new Error("Invalid LMS project ID");
  const href=new URL("/project-management/",LMS_WEB);
  href.searchParams.set("editor",action);
  if (action==="edit") href.searchParams.set("projectId",id!);
  return href.toString();
}
