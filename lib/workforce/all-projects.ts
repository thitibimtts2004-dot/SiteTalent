import { assertProjectAccess, canAccessProject, hasUnrestrictedProjectAccess, OpsError, type OpsActor, type OpsProject } from "../ops-contract";
import { opsStore } from "../ops-db";
import { workforceBucket, TRANSFER_BUCKETS } from "./service";
import type { Transfer, Worker, WorkerKind } from "./types";

export const ALL_PROJECT_PAGE_SIZE = 48;
export const ALL_PROJECT_MAX_WINDOWS = 8;
const MAX_ACTIVE_PROJECTS = 60;
type Position = [project: string, lane: number, after: string];
type AllScope = {panel:"TRANSFERS"} | {panel:WorkerKind; archived:boolean; archivedOnly?:boolean};
export type AllProjectsPage<T> = { items:T[]; next:string|null; activeProjectIds:string[] };
const encode = (p:Position) => Buffer.from(JSON.stringify(p)).toString("base64url");
const validId = (id:unknown):id is string => typeof id==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
function parseCursor(input:string|null,lanes:number):Position|null {
  if(input===null) return null;
  try {
    if(!/^[a-zA-Z0-9_-]{1,410}$/.test(input)) throw new Error();
    const raw:unknown=JSON.parse(Buffer.from(input,"base64url").toString());
    if(!Array.isArray(raw)||raw.length!==3||!validId(raw[0])||!Number.isSafeInteger(raw[1])||
      raw[1]<0||raw[1]>=lanes||(raw[2]!==""&&!validId(raw[2]))) throw new Error();
    return [raw[0],raw[1],raw[2]];
  } catch {
    throw new OpsError(400,"หน้ารายการไม่ถูกต้อง กรุณารีเฟรช");
  }
}

/** One bounded page. Cursors select positions only; they never grant project access. */
export async function readAllProjects(actor:OpsActor,scope:AllScope,cursor:string|null,db=opsStore()):Promise<AllProjectsPage<Worker|Transfer>> {
  if(actor.role!=="ORG_ADMIN") throw new OpsError(403,"เฉพาะผู้ดูแลส่วนกลางเท่านั้นที่ดูทุกโครงการได้");
  const transfers=scope.panel==="TRANSFERS";
  const lanes=transfers?TRANSFER_BUCKETS.length*2:1;
  const start=parseCursor(cursor,lanes);
  const overflow=()=>new OpsError(409,"มีโครงการเปิดใช้งานเกินขอบเขตมุมมองรวม กรุณาเลือกทีละโครงการ");
  const scopeIds=[...new Set(actor.projectIds)].filter(validId);
  if(!hasUnrestrictedProjectAccess(actor)&&scopeIds.length>MAX_ACTIVE_PROJECTS) throw overflow();
  const projects=hasUnrestrictedProjectAccess(actor)
    ? await db.list<OpsProject>("projects",{active:true},MAX_ACTIVE_PROJECTS+1)
    : (await Promise.all(scopeIds.map(id=>db.get<OpsProject>("projects",id)))).filter((p):p is OpsProject=>p?.active===true);
  if(projects.length>MAX_ACTIVE_PROJECTS) throw overflow();
  const ids=projects.map(p=>p.id).filter(id=>validId(id)&&canAccessProject(actor,id)).sort();
  const active=new Set(ids);
  const items:Array<Worker|Transfer>=[];
  const emitted=new Set<string>();
  let index=start?ids.indexOf(start[0]):0, lane=start?.[1]??0, after=start?.[2]??"";
  if(index<0)throw new OpsError(409,"รายชื่อโครงการเปลี่ยนแล้ว กรุณารีเฟรช");
  const advance=()=>{after="";if(++lane===lanes){lane=0;index++;}};
  for(let used=0;used<ALL_PROJECT_MAX_WINDOWS&&index<ids.length&&items.length<ALL_PROJECT_PAGE_SIZE;used++){
    const projectId=ids[index];
    const isSource=lane<TRANSFER_BUCKETS.length;
    const limit=ALL_PROJECT_PAGE_SIZE-items.length+1;
    const window=transfers
      ? await db.listWindow<Transfer>(TRANSFER_BUCKETS[lane%TRANSFER_BUCKETS.length],
        {[isSource?"sourceProjectId":"destinationProjectId"]:projectId},limit,after||undefined)
      : await db.listWindow<Worker>(workforceBucket(scope.panel),scope.archivedOnly?{projectId,status:"ARCHIVED"}:
        scope.archived?{projectId}:{projectId,status:"ACTIVE"},limit,after||undefined);
    let consumed=0;
    for(const {id,value} of window){
      if(items.length>=ALL_PROJECT_PAGE_SIZE) break;
      after=id;consumed++;
      if(transfers){
        const order=value as Transfer;
        // Active source is canonical. Incoming-only is shown when source is no longer enabled.
        if((!isSource&&active.has(order.sourceProjectId))||emitted.has(order.id)) continue;
        emitted.add(order.id);
      }
      items.push(value);
    }
    if(consumed===window.length&&window.length<limit)advance();
  }
  // Cursor order stays on immutable document IDs. Within the returned page,
  // use the same reader-facing sort as the normal project lists.
  if(transfers) (items as Transfer[]).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));
  else (items as Worker[]).sort((a,b)=>a.projectId.localeCompare(b.projectId)||a.code.localeCompare(b.code,"th",{numeric:true}));
  return {items,next:index<ids.length?encode([ids[index],lane,after]):null,activeProjectIds:ids};
}

export async function readArchivedProject(actor:OpsActor,projectId:string,kind:WorkerKind,cursor:string|null,db=opsStore()):Promise<AllProjectsPage<Worker>> {
  if(!validId(projectId)||(cursor!==null&&!validId(cursor)))throw new OpsError(400,"หน้ารายการไม่ถูกต้อง กรุณารีเฟรช");
  assertProjectAccess(actor,projectId);
  if(!(await db.get<OpsProject>("projects",projectId))?.active)throw new OpsError(404,"ไม่พบโครงการที่ใช้งานได้");
  const rows=await db.listWindow<Worker>(workforceBucket(kind),{projectId,status:"ARCHIVED"},ALL_PROJECT_PAGE_SIZE+1,cursor??undefined);
  const shown=rows.slice(0,ALL_PROJECT_PAGE_SIZE);
  return {items:shown.map(r=>r.value).sort((a,b)=>a.code.localeCompare(b.code,"th",{numeric:true})),
    next:rows.length>shown.length?shown.at(-1)!.id:null,activeProjectIds:[projectId]};
}
