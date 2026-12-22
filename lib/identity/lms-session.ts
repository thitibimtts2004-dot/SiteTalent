import type { CompanyInboxStaffAction, CompanyInboxSubmit } from "../assessment/company-inbox-contract";
import { companyAssessmentRouting, linkedCompanyAssessmentProject } from "../assessment/company-routing";
import { companyAssessmentEnabled, companyAssessmentInboxEnabled } from "../assessment/availability";
import type { CompanyAssessmentAction } from "../assessment/company-contract";
import { bindLmsRosterWire, type RosterCursor } from "../company-roster-device-cache";
import { parseLmsCompanyRoster } from "../lms-company-roster";
import { lmsCompanyAssessmentInboxWorkloadToken, lmsCompanyAssessmentsWorkloadToken, lmsWorkloadStatusToken, lmsCompanyPhotosWorkloadToken, lmsCompanyTransfersWorkloadToken } from "./lms-workload-status";
import { canonicalSiteTalentProjectId,linkCanonicalCatalog,projectRoutingMirrors } from "./lms-master-catalog";
import { defaultAssignedSite,lmsDepartmentReadEnabled } from "./lms-department";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { OpsError, type OpsActor, type OpsProject } from "../ops-contract";
import { isOpsMemoryMode, opsStore } from "../ops-db";
import { ACTIVITY_MAX_AGE_MS, ACTIVITY_WRITE_MS, SESSION_IDLE_MS, type IdleState } from "./idle-config";
import { LMS_PROJECT, lmsPrincipal } from "./lms-principal";
import { lmsMode,lmsProjectCatalogEnabled } from "./lms-mode";
import { LMS_PROJECT_ACTIVE,parseLmsProjects,projectDisplays,type LinkedLmsProject } from "./lms-project-catalog";

import { LMS_WORKSPACE_PREFIX,isWorkspaceToken,readWorkspaceAccess,parallelLmsEnabled,workspaceLoginEnabled,lmsMasterCatalogEnabled } from "./lms-workspace";
import { readLmsPilot } from "./lms-pilot";

const SESSION_BUCKET = "lmsIdentitySessions";
export const LMS_SESSION_SECONDS = 55 * 60;
const PRODUCTION = "https://lms-backend-515109143375.asia-southeast1.run.app";
const opaque = /^[A-Za-z0-9_-]{43}$/;
const boundedId = /^[A-Za-z0-9_-]{1,128}$/;
const tokenShape = /^[A-Za-z0-9._-]{24,8192}$/;
const hash = (v:string) => createHash("sha256").update(v).digest("hex");

type Link = { lmsId:string; siteTalentId:string };
type Session = { uid:string; idToken:string; expiresAt:number; activityId:string; lastActivityAt:number; lastWriteAt:number; workspaceBinding?:string };
type Scope = { uid:string; aud:string; iss:string; exp:number; name:string; username:string; roleId:string; projectLocationIds:string[]; canManageSiteTalentAccounts?:boolean; accountAdminProjectIds?:string[]; siteTalentDepartment?:string|null; siteTalentHomeProjectId?:string|null };
type Store = ReturnType<typeof opsStore>;
const userError = () => new OpsError(401,"ชื่อผู้ใช้ อีเมล หรือรหัสผ่านไม่ถูกต้อง หรือบัญชียังไม่มีสิทธิ์ใน SiteTalent");
const unavailable = () => new OpsError(503,"ยังเชื่อมระบบ LMS ไม่ได้ กรุณาติดต่อผู้ดูแล");

type Access = "global" | "pilot" | "workspace";
function endpoint(access:Access="global") {
  if (!(access==="global"?lmsMode():access==="pilot"?readLmsPilot():workspaceLoginEnabled())) throw unavailable();
  const local = isOpsMemoryMode();
  const origin = process.env.SITETALENT_LMS_ORIGIN || PRODUCTION;
  if ((!local && origin !== PRODUCTION) || (local && !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{1,4}$/.test(origin))) throw unavailable();
  return origin;
}
function tokenEndpoint() {
  const key = process.env.SITETALENT_LMS_FIREBASE_WEB_KEY;
  if (!key || !/^[A-Za-z0-9_-]{1,120}$/.test(key)) throw unavailable();
  const localOrigin = process.env.SITETALENT_LMS_AUTH_EMULATOR_ORIGIN;
  if (isOpsMemoryMode() && (!localOrigin || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{1,4}$/.test(localOrigin))) throw unavailable();
  if (!isOpsMemoryMode() && localOrigin) throw unavailable();
  const origin = isOpsMemoryMode() ? localOrigin+"/identitytoolkit.googleapis.com" : "https://identitytoolkit.googleapis.com";
  return `${origin}/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(key)}`;
}
function links(): Link[] {
  let raw: unknown;
  try { raw = JSON.parse(process.env.SITETALENT_LMS_PROJECT_MAP || "[]"); } catch { throw unavailable(); }
  if (!Array.isArray(raw) || raw.length > 200 || raw.some(x => !x || typeof x.lmsId !== "string" ||
      typeof x.siteTalentId !== "string" || !boundedId.test(x.lmsId) || !boundedId.test(x.siteTalentId)) ||
      new Set(raw.map(x=>x.lmsId)).size !== raw.length || new Set(raw.map(x=>x.siteTalentId)).size !== raw.length) throw unavailable();
  return raw;
}

async function json(url:string, init:RequestInit={}, failure=userError) {
  const r = await fetch(url, {...init, redirect:"error", cache:"no-store", signal:AbortSignal.timeout(8_000)})
    .catch(() => { throw unavailable(); });
  if (r.status >= 500) throw unavailable();
  if (r.status === 429) throw new OpsError(429,"ลองหลายครั้งเกินไป กรุณารอแล้วลองใหม่");
  if (!r.ok) throw failure();
  const body = await r.json().catch(() => { throw unavailable(); });
  if (!body || typeof body !== "object") throw unavailable();
  return body;
}
const post = (body:Record<string,unknown>, bearer?:string): RequestInit => ({
  method:"POST", headers:{"Content-Type":"application/json", ...(bearer?{Authorization:`Bearer ${bearer}`}:{})},
  body:JSON.stringify(body),
});
async function scope(idToken:string,access:Access="global"): Promise<Scope> {
  if (!tokenShape.test(idToken)) throw userError();
  const raw = (await json(endpoint(access)+"/api/auth/sitetalent/scope",{ headers:{Authorization:`Bearer ${idToken}`} })).data;
  if (!raw || !boundedId.test(raw.uid??"") || raw.aud!==LMS_PROJECT ||
      raw.iss!==`https://securetoken.google.com/${LMS_PROJECT}` || !Number.isSafeInteger(raw.exp) ||
      raw.exp*1000<=Date.now() || typeof raw.username!=="string" || typeof raw.name!=="string") throw userError();
  return raw;
}
const masterCatalogMode=()=>lmsMasterCatalogEnabled()&&(lmsMode()||parallelLmsEnabled());
/** A guest can still submit without an LMS login, but only while LMS confirms its current project. */
export async function assessmentProjectActive(project:OpsProject & {lmsSourceId?:string}) {
  if (!lmsMasterCatalogEnabled()) return project.active;
  if (!masterCatalogMode()) throw unavailable();
  const configured=links().find(link=>link.siteTalentId===project.id)?.lmsId;
  const id=configured??project.lmsSourceId;
  if (!id || !boundedId.test(id) || (configured&&project.lmsSourceId&&configured!==project.lmsSourceId)) return false;
  const headers:Record<string,string>={};
  if(process.env.SITETALENT_LMS_PROJECT_STATUS_WORKLOAD_IDENTITY==="true"){
    headers["x-sitetalent-workload-identity"]=await lmsWorkloadStatusToken().catch(()=>{throw unavailable()});
  }else{
    const key=process.env.SITETALENT_LMS_PROJECT_STATUS_KEY;
    if (!key || !/^[a-f0-9]{64}$/.test(key)) throw unavailable();
    const stamp=String(Math.floor(Date.now()/1000));
    headers["x-sitetalent-project-proof"]=stamp+"."+createHmac("sha256",Buffer.from(key,"hex"))
      .update(["sitetalent-project-status-v1",stamp,id].join("\n")).digest("hex");
  }
  const request=post({id});
  const result=await json(endpoint(parallelLmsEnabled()?"workspace":"global")+"/api/auth/sitetalent/project-active",
    {...request,headers:{...(request.headers as Record<string,string>),...headers}},unavailable);
  if (typeof result.data?.active!=="boolean") throw unavailable();
  return result.data.active;
}

async function scopedPrincipal(idToken:string,info:Scope,mapped:readonly Link[]) {
  const principal=await lmsPrincipal(idToken,{
    async verifyIdToken() { return {uid:info.uid,aud:info.aud,iss:info.iss}; }, // only the LMS Admin SDK result
    async loadProfile(uid) {return uid===info.uid ? {id:uid,isActive:true,roleId:info.roleId,projectLocationIds:info.projectLocationIds}:null;},
  },mapped,(process.env.SITETALENT_LMS_OWNER_UIDS??"").split(",").map(s=>s.trim())).catch(() => {throw userError();});
  if (principal.role==="GOD" && !(process.env.SITETALENT_LMS_GOD_UIDS??"").split(",").map(s=>s.trim()).includes(principal.uid))
    throw userError();
  return principal;
}

async function actorFor(idToken:string, store:Store, expectedUid?:string, parallel=false) {
  const access=parallel?"workspace":"global";
  const info=await scope(idToken,access);
  if (expectedUid && info.uid!==expectedUid) throw userError();
  const established=links();
  // This function only accepts verified LMS identities, including existing parallel sessions.
  const master=masterCatalogMode();
  const masterCatalog=master?linkCanonicalCatalog((await json(endpoint(access)+"/api/auth/sitetalent/projects/query",
    post({visibility:"master"},idToken))).data?.projects,established):undefined;
  const mapped=masterCatalog?masterCatalog.map(p=>({lmsId:p.id,siteTalentId:p.siteTalentId})):established;
  const principal=await scopedPrincipal(idToken,info,mapped);
  let catalog=masterCatalog;
  if (masterCatalog) await projectRoutingMirrors(store,masterCatalog,established);
  const active = masterCatalog
    ? masterCatalog.map(row=>({id:row.siteTalentId,active:row.status===LMS_PROJECT_ACTIVE}))
    : await Promise.all(principal.projectIds.map(id=>store.get<OpsProject>("projects",id)));
  if (!masterCatalog&&(parallel || lmsProjectCatalogEnabled())) {
    const allowed = new Set(principal.projectIds);
    const projectLinks = mapped.filter(link=>allowed.has(link.siteTalentId));
    catalog = [];
    for (let offset=0;offset<projectLinks.length;offset+=100) {
      const chunk=projectLinks.slice(offset,offset+100);
      const result=(await json(endpoint(access)+"/api/auth/sitetalent/projects/query",post({ids:chunk.map(l=>l.lmsId)},idToken))).data;
      const parsed=parseLmsProjects(result?.projects,chunk);
      if(!parsed)throw unavailable();
      catalog.push(...parsed);
    }
  }
  const liveActive=catalog&&new Set(catalog.filter(p=>p.status===LMS_PROJECT_ACTIVE).map(p=>p.siteTalentId));
  const projectIds = active.filter(p=>p?.active&&(!liveActive||liveActive.has(p.id))).map(p=>p!.id);
  const orgAdmin=principal.role==="GOD"||principal.role==="MD";
  if ((!orgAdmin || parallel) && !projectIds.length && !(master&&catalog?.length)) throw userError();
  const actor: OpsActor = { id:`lms_${principal.uid}`, email:"", displayName:info.name||info.username||"บัญชี LMS",
    role:orgAdmin?"ORG_ADMIN":principal.role==="AM"?"SITE_ADMIN":"ASSESSOR", projectIds, projectScope:"LMS_MAPPED" };
  return {actor, info, catalog};
}
function idle(s:Session|null, now:number): IdleState | null {
  if (!s || !Number.isSafeInteger(s.expiresAt) || !Number.isSafeInteger(s.lastActivityAt) ||
      !Number.isSafeInteger(s.lastWriteAt) || !/^[a-f0-9]{32}$/.test(s.activityId)) return null;
  const idleExpiresAt=Math.min(s.expiresAt,s.lastActivityAt+SESSION_IDLE_MS);
  return idleExpiresAt>now?{activityId:s.activityId,idleExpiresAt,nextWriteAt:s.lastWriteAt+ACTIVITY_WRITE_MS,checkedAt:now}:null;
}
async function authenticateLms(username:string,password:string,access:Access="global") {
  username=username.trim();
  if (!username || username.length>254 || !password || Buffer.byteLength(password)>1024) throw userError();
  const destination=tokenEndpoint();
  const returned=(await json(endpoint(access)+"/api/auth/login",post({username,password}))).data;
  if (!returned || typeof returned.token!=="string" || !tokenShape.test(returned.token) ||
      typeof returned.user?.id!=="string") throw userError();
  const exchanged = await json(destination,post({token:returned.token,returnSecureToken:true}));
  if (typeof exchanged.idToken!=="string") throw userError();
  return {idToken:exchanged.idToken, uid:returned.user.id};
}

export async function proveLmsPilot(username:string,password:string) {
  const pilot=readLmsPilot();
  if (!pilot || username.trim().toLowerCase()!==pilot.username) throw userError();
  const {idToken,uid}=await authenticateLms(pilot.username,password,"pilot");
  if (uid!==pilot.uid) throw userError();
  const profile=await scope(idToken,"pilot");
  if (profile.uid!==pilot.uid || profile.roleId!=="MD" ||
      profile.username.trim().toLowerCase()!==pilot.username) throw userError();
  // No cookie, SiteTalent session, or local credentials are issued.
}

async function workspaceActor(idToken:string,store:Store,access:NonNullable<ReturnType<typeof readWorkspaceAccess>>) {
  const info=await scope(idToken,"workspace");
  if (info.uid!==access.uid || info.roleId!=="MD" || info.username.trim().toLowerCase()!==access.username) throw userError();
  const [project,result]=await Promise.all([
    store.get<OpsProject>("projects",access.siteTalentId),
    json(endpoint("workspace")+"/api/auth/sitetalent/projects/query",post({ids:[access.lmsId]},idToken)),
  ]);
  const links=parseLmsProjects(result.data?.projects,[access]);
  if (!project?.active || project.id!==access.siteTalentId || links?.length!==1 || links[0].status!==LMS_PROJECT_ACTIVE ||
      readWorkspaceAccess()?.binding!==access.binding) throw userError();
  const actor:OpsActor={id:`lms_${info.uid}`,displayName:info.name||info.username,email:"",
    role:"SITE_ADMIN",projectIds:[project.id],projectScope:"LMS_MAPPED",lmsWorkspacePilot:true};
  return {actor,info,projectDisplays:projectDisplays(links)};
}
const parallelBinding=()=>parallelLmsEnabled()&&hash("parallel|"+JSON.stringify(links()));
export async function signInLmsWorkspace(username:string,password:string,store=opsStore()) {
  const binding=parallelBinding();
  if (binding) {
    const {idToken,uid}=await authenticateLms(username,password,"workspace");
    const {actor,info}=await actorFor(idToken,store,uid,true);
    if (parallelBinding()!==binding) throw userError();
    const key=randomBytes(32).toString("base64url"),now=Date.now();
    const expiresAt=Math.min(info.exp*1000,now+LMS_SESSION_SECONDS*1000);
    if (expiresAt<=now) throw userError();
    await store.run(async tx=>{tx.set<Session>(SESSION_BUCKET,hash(key),{
      uid,idToken,expiresAt,workspaceBinding:binding,activityId:randomBytes(16).toString("hex"),lastActivityAt:now,lastWriteAt:now,
    });});
    return {token:LMS_WORKSPACE_PREFIX+key,actor};
  }
  const access=readWorkspaceAccess();
  if (!access || username.trim().toLowerCase()!==access.username) throw userError();
  const {idToken,uid}=await authenticateLms(access.username,password,"workspace");
  if (uid!==access.uid) throw userError();
  const {actor,info}=await workspaceActor(idToken,store,access);
  const opaqueToken=randomBytes(32).toString("base64url"),now=Date.now();
  const expiresAt=Math.min(access.expires,info.exp*1000,now+LMS_SESSION_SECONDS*1000);
  if (expiresAt<=now) throw userError();
  await store.run(async tx=>{tx.set<Session>(SESSION_BUCKET,hash(opaqueToken),{
    uid,idToken,expiresAt,workspaceBinding:hash(access.binding),activityId:randomBytes(16).toString("hex"),lastActivityAt:now,lastWriteAt:now,
  });});
  return {token:LMS_WORKSPACE_PREFIX+opaqueToken,actor};
}
const sessionKey=(token:string)=>isWorkspaceToken(token)?token.slice(LMS_WORKSPACE_PREFIX.length):token;

export async function signInLms(username:string,password:string,store=opsStore()) {
  const {idToken,uid}=await authenticateLms(username,password);
  const {actor, info}=await actorFor(idToken,store,uid);
  const token=randomBytes(32).toString("base64url"), now=Date.now();
  await store.run(async tx=>{ tx.set<Session>(SESSION_BUCKET,hash(token),{
    uid:info.uid,idToken,expiresAt:Math.min(info.exp*1000,now+LMS_SESSION_SECONDS*1000),
    activityId:randomBytes(16).toString("hex"),lastActivityAt:now,lastWriteAt:now,
  }); });
  return {token, actor};
}
async function load(token:string, store:Store, now:number) {
  const key=sessionKey(token);
  if (!opaque.test(key)) return null;
  const s=await store.get<Session>(SESSION_BUCKET,hash(key));
  const state=idle(s,now);
  return s&&state?{s,state}:null;
}
export async function getLmsSession(token:string,store=opsStore()) {
  if (lmsMasterCatalogEnabled() && !masterCatalogMode()) return null;
  const workspace=isWorkspaceToken(token);
  if (workspace?!workspaceLoginEnabled():!lmsMode()) return null;
  try {
    const access=workspace?readWorkspaceAccess():null;
    const valid=await load(token,store,Date.now());
    if (!valid) return null;
    if (workspace && parallelLmsEnabled()) {
      const binding=parallelBinding();
      if (!binding || valid.s.workspaceBinding!==binding) return null;
      const {actor,info,catalog}=await actorFor(valid.s.idToken,store,valid.s.uid,true);
      const checked=idle(valid.s,Date.now());
      if (!checked || parallelBinding()!==binding) return null;
      const departmentViews=lmsDepartmentReadEnabled() && ["AM","FM"].includes(info.roleId);
      return {actor,idle:checked,defaultProjectId:lmsDepartmentReadEnabled() ? defaultAssignedSite(info.siteTalentHomeProjectId,catalog,actor.projectIds) : undefined,
        departmentCode:departmentViews ? info.siteTalentDepartment??undefined : undefined,canIssueLmsInvites:actor.role==="ORG_ADMIN"&&info.canManageSiteTalentAccounts===true,canManageLmsAccounts:actor.role==="ORG_ADMIN"&&info.canManageSiteTalentAccounts===true,accountAdminProjectIds:info.accountAdminProjectIds,projectDisplays:catalog&&projectDisplays(catalog),
        lmsCatalog:actor.role==="ORG_ADMIN"?catalog:undefined};
    }
    if (access) {
      if (valid.s.uid!==access.uid || valid.s.workspaceBinding!==hash(access.binding)) return null;
      const {actor,projectDisplays}=await workspaceActor(valid.s.idToken,store,access);
      const checked=idle(valid.s,Date.now());
      return checked?{actor,idle:checked,canIssueLmsInvites:false,canManageLmsAccounts:false,lmsCatalog:undefined,projectDisplays}:null;
    }
    if (workspace || valid.s.workspaceBinding) return null;
    const {actor,info,catalog}=await actorFor(valid.s.idToken,store,valid.s.uid);
    const checked=idle(valid.s,Date.now());
    return checked?{actor,idle:checked,departmentCode:masterCatalogMode()&&lmsDepartmentReadEnabled()&&["AM","FM"].includes(info.roleId)?info.siteTalentDepartment??undefined:undefined,defaultProjectId:lmsDepartmentReadEnabled() && catalog ? defaultAssignedSite(info.siteTalentHomeProjectId,catalog,actor.projectIds) : undefined,canIssueLmsInvites:actor.role==="ORG_ADMIN"&&(info.roleId==="GOD"||info.canManageSiteTalentAccounts===true),canManageLmsAccounts:actor.role==="ORG_ADMIN"&&info.canManageSiteTalentAccounts===true,accountAdminProjectIds:info.accountAdminProjectIds,projectDisplays:catalog&&projectDisplays(catalog),lmsCatalog:actor.role==="ORG_ADMIN"?catalog:undefined}:null;
  } catch { return null; }
}
/** Only this isolated read-only view can ask LMS for department projects. */
export async function getLmsDepartmentProjects(token:string,store=opsStore()) {
  const workspace=isWorkspaceToken(token);
  const master=masterCatalogMode()&&(!workspace||parallelLmsEnabled());
  if (!lmsDepartmentReadEnabled() || (!master&&(!parallelLmsEnabled()||!workspace))) return null;
  const session=await getLmsSession(token,store);
  if (!session || !("departmentCode" in session) || !session.departmentCode) return null;
  const valid=await load(token,store,Date.now());
  const binding=parallelBinding();
  if (!valid || (workspace ? (!binding||valid.s.workspaceBinding!==binding) : Boolean(valid.s.workspaceBinding))) return null;
  const mapped=links();
  let catalog:LinkedLmsProject[]=[];
  if(master){
    const result=(await json(endpoint(workspace?"workspace":"global")+"/api/auth/sitetalent/projects/query",
      post({visibility:"master-department"},valid.s.idToken))).data;
    catalog=linkCanonicalCatalog(result?.projects,mapped);
    await projectRoutingMirrors(store,catalog,mapped);
  }else{
    for(let offset=0;offset<mapped.length;offset+=100){
      const chunk=mapped.slice(offset,offset+100);
      const result=(await json(endpoint("workspace")+"/api/auth/sitetalent/projects/query",
        post({ids:chunk.map(link=>link.lmsId),visibility:"department"},valid.s.idToken))).data;
      const parsed=parseLmsProjects(result?.projects,chunk);
      if (!parsed) throw unavailable();
      catalog.push(...parsed);
    }
  }
  const projects=(await Promise.all(catalog.map(async p=>({p,local:await store.get<OpsProject>("projects",p.siteTalentId)}))))
    .filter(({p,local})=>local?.active&&p.status===LMS_PROJECT_ACTIVE)
    .map(({p})=>({id:p.siteTalentId,name:p.projectName}));
  if (!idle(valid.s,Date.now()) || (master&&!masterCatalogMode()) || (workspace&&parallelBinding()!==binding)) return null;
  return {actor:session.actor,idle:session.idle,code:session.departmentCode,defaultProjectId:session.defaultProjectId,projects};
}

/** Read exactly one existing routing link. LMS still independently checks the
 * live identity, assignment and active project before returning roster rows. */
async function readExactCompanyRoster(token:string,projectId:string,store:Store,sync?:{cursor:RosterCursor|null}) {
  const denied=()=>new OpsError(403,"ไม่มีสิทธิ์ดูทะเบียนแรงงานบริษัทในโครงการนี้");
  const workspace=isWorkspaceToken(token);
  if (workspace ? !workspaceLoginEnabled() || !parallelLmsEnabled() : !lmsMode()) throw denied();
  const binding=parallelBinding();
  const valid=await load(token,store,Date.now());
  if (!valid || (workspace ? (!binding || valid.s.workspaceBinding!==binding) : Boolean(valid.s.workspaceBinding))) throw denied();
  const access=workspace?"workspace":"global";
  const idToken=valid.s.idToken;
  const info=await scope(idToken,access);
  if (info.uid!==valid.s.uid || info.roleId==="FM") throw denied();
  const mirror=await store.get<OpsProject & {lmsSourceId?:string}>("projects",projectId);
  const mapped=links();
  const canonicalId=mirror?.lmsSourceId;
  if (mirror?.id!==projectId || !mirror.active || !canonicalId ||
      !boundedId.test(canonicalId) || /^__.*__$/.test(canonicalId)) throw denied();
  const configured=mapped.find(row=>row.lmsId===canonicalId)?.siteTalentId;
  const protectedLink=mapped.find(row=>row.siteTalentId===projectId);
  if ((protectedLink && protectedLink.lmsId!==canonicalId) ||
      (configured??canonicalSiteTalentProjectId(canonicalId))!==projectId) throw denied();
  const principal=await scopedPrincipal(idToken,info,[{lmsId:canonicalId,siteTalentId:projectId}]);
  if (!principal.projectIds.includes(projectId) || principal.role==="FM") throw denied();

  const useSync=Boolean(sync&&process.env.SITETALENT_LMS_AUTHORITATIVE_ROSTER_SYNC==="true");
  const data=(await json(endpoint(access)+"/api/auth/sitetalent/company-roster/"+(useSync?"sync":"query"),
    post(useSync?{projectId:canonicalId,cursor:sync!.cursor}:{projectId:canonicalId},idToken),denied)).data;
  // Do not deliver rows if the SiteTalent session was removed during the LMS call.
  const current=await load(token,store,Date.now());
  if (!current || current.s.uid!==valid.s.uid || current.s.activityId!==valid.s.activityId ||
      current.s.idToken!==idToken || current.s.workspaceBinding!==valid.s.workspaceBinding ||
      !masterCatalogMode() || (workspace&&parallelBinding()!==binding)) throw denied();
  const account=`lms_${principal.uid}`;
  const wireScope={account,projectId};
  if(useSync){
    try { return bindLmsRosterWire(data,wireScope,canonicalId); }
    catch { throw new OpsError(503,"ข้อมูลทะเบียนแรงงานบริษัทจาก LMS ไม่พร้อม"); }
  }
  return {kind:"live" as const,scope:wireScope,workers:parseLmsCompanyRoster(data?.workers,mapped,[projectId],projectId)};
}

/** Company roster is read through the canonical LMS API; no SiteTalent roster writes or fallback. */
export async function getLmsCompanyRoster(token:string,projectId:string|null,store=opsStore()) {
  if (!masterCatalogMode()) throw new OpsError(404,"ยังไม่เปิดทะเบียนแรงงานบริษัทจาก LMS");
  if (projectId!==null && process.env.SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED==="true") {
    const result=await readExactCompanyRoster(token,projectId,store);
    if(result.kind!=="live")throw unavailable();
    return result.workers;
  }
  const session=await getLmsSession(token,store);
  if (!session || session.actor.role==="ASSESSOR") throw new OpsError(403,"ไม่มีสิทธิ์ดูทะเบียนแรงงานบริษัท");
  if (projectId===null && session.actor.role!=="ORG_ADMIN") throw new OpsError(403,"ไม่มีสิทธิ์ดูทุกโครงการ");
  if (projectId!==null && !session.actor.projectIds.includes(projectId)) throw new OpsError(403,"ไม่มีสิทธิ์ดูโครงการนี้");
  const workspace=isWorkspaceToken(token);
  const valid=await load(token,store,Date.now());
  const binding=parallelBinding();
  if (!valid || (workspace ? (!binding || valid.s.workspaceBinding!==binding) : Boolean(valid.s.workspaceBinding))) {
    throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  }
  const mapped=links();
  const mirror=projectId===null?null:await store.get<OpsProject & {lmsSourceId?:string}>("projects",projectId);
  if (projectId!==null && (!mirror?.active || !mirror.lmsSourceId)) throw unavailable();
  const canonicalId=mirror?.lmsSourceId??null;
  const data=(await json(endpoint(workspace?"workspace":"global")+"/api/auth/sitetalent/company-roster/query",
    post({projectId:canonicalId},valid.s.idToken),()=>new OpsError(503,"อ่านทะเบียนแรงงานบริษัทจาก LMS ไม่ได้ กรุณาเลือกโครงการเดียวหรือลองใหม่"))).data;
  if (!idle(valid.s,Date.now()) || !masterCatalogMode() || (workspace&&parallelBinding()!==binding)) throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  return parseLmsCompanyRoster(data?.workers, mapped, session.actor.projectIds, projectId);
}

/** Legacy reads are unchanged. The independent LMS bridge flag is off by default. */
export async function readAuthorizedCompanyRosterPilot(token:string,projectId:string,cursor:RosterCursor|null,store=opsStore()) {
  if (!masterCatalogMode() || process.env.SITETALENT_DURABLE_COMPANY_ROSTER_PILOT!=="true" ||
    process.env.SITETALENT_LMS_EXACT_COMPANY_ROSTER_ENABLED!=="true") throw new OpsError(404,"ยังไม่เปิดแคชทะเบียนแรงงานบริษัท");
  return readExactCompanyRoster(token,projectId,store,{cursor});
}

export async function requestLmsCompanyPhotos(token:string,projectId:string,workerId:string,action:string, fields:Record<string,unknown>={},store=opsStore()) {
  if (!masterCatalogMode()) throw new OpsError(404,"ยังไม่เปิดคลังรูปแรงงานบริษัท");
  if (!boundedId.test(projectId) || !boundedId.test(workerId)) throw new OpsError(400,"รหัสโครงการหรือรหัสแรงงานไม่ถูกต้อง");
  const session=await getLmsSession(token,store);
  if (!session) throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  if (session.actor.role==="ASSESSOR"||!session.actor.projectIds.includes(projectId)) throw new OpsError(403,"ไม่มีสิทธิ์ดูโครงการนี้");
  const parallel=isWorkspaceToken(token), binding=parallelBinding();
  const valid=await load(token,store,Date.now());
  if (!valid || (parallel?(!binding||valid.s.workspaceBinding!==binding):Boolean(valid.s.workspaceBinding))) throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const mirror=await store.get<OpsProject & {lmsSourceId?:string}>("projects",projectId);
  if (!mirror?.active || !mirror.lmsSourceId || !boundedId.test(mirror.lmsSourceId)) throw unavailable();
  const request=post({...fields,action,workerId,projectId:mirror.lmsSourceId},valid.s.idToken);
  const proof=await lmsCompanyPhotosWorkloadToken().catch(()=>{throw unavailable();});
  const response=await fetch(endpoint(parallel?"workspace":"global")+"/api/auth/sitetalent/company-photos",{
    ...request,headers:{...(request.headers as Record<string,string>),"x-sitetalent-workload-identity":proof},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8_000),
  }).catch(()=>{throw unavailable();});
  if (response.status>=500) throw unavailable();
  if (!idle(valid.s,Date.now()) || !masterCatalogMode() || (parallel&&parallelBinding()!==binding)) throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  if (!response.ok) {
    const fallback=response.status===403?"ไม่มีสิทธิ์จัดการรูปแรงงานในโครงการนี้":response.status===404?"ไม่พบรูปแรงงาน":"จัดการรูปไม่ได้ กรุณาลองใหม่";
    const payload=await response.json().catch(()=>null);
    throw new OpsError(response.status, typeof payload?.error==="string"?payload.error:fallback);
  }
  return response;
}

export async function recordLmsActivity(token:string,ageMs:number,store=opsStore()) {
  if (!Number.isSafeInteger(ageMs)||ageMs<0||ageMs>ACTIVITY_MAX_AGE_MS) return null;
  const valid=await getLmsSession(token,store);
  if (!valid) return null;
  const now=Date.now();
  if (now<valid.idle.nextWriteAt) return valid.idle;
  return store.run(async tx=>{
    const current=await tx.get<Session>(SESSION_BUCKET,hash(sessionKey(token)));
    const state=idle(current,Date.now());
    if (!current||!state||state.activityId!==valid.idle.activityId) return null;
    const activity=now-ageMs;
    if (now<state.nextWriteAt||activity<=current.lastActivityAt) return state;
    const next={...current,lastActivityAt:activity,lastWriteAt:now};
    tx.set(SESSION_BUCKET,hash(sessionKey(token)),next);
    return idle(next,Date.now());
  });
}
export async function revokeLmsSession(token:string,store=opsStore()) {
  if (opaque.test(sessionKey(token))) await store.run(async tx=>{tx.delete(SESSION_BUCKET,hash(sessionKey(token)));});
}

export async function readLmsOptions(parallel=false) {
  try {
    const data=(await json(endpoint(parallel?"workspace":"global")+"/api/auth/login-options")).data;
    return {emailEnabled:data?.emailEnabled===true, registration:data?.siteTalentRegistration===true};
  } catch { return {emailEnabled:false,registration:false}; }
}
export async function registerInLms(input:{code:string; username:string; email:string; password:string; name:string}) {
  const response=await json(endpoint(parallelLmsEnabled()?"workspace":"global")+"/api/auth/sitetalent/enroll",post(input),()=>
    new OpsError(400,"ข้อมูลลงทะเบียนหรือรหัสเชิญไม่ถูกต้อง กรุณาตรวจสอบหรือติดต่อผู้ดูแล LMS"));
  if (response.data?.registered!==true) throw unavailable();
}
export async function makeLmsInvitation(token:string, input:Record<string,unknown>,store=opsStore()) {
  const initial=await load(token,store,Date.now());
  const allowed=await getLmsSession(token,store);
  if (!initial || allowed?.canIssueLmsInvites!==true) throw new OpsError(403,"สำหรับผู้ดูแล LMS ที่ได้รับอนุญาตเท่านั้น");
  if (input.mode==="create") {
    const mapped=new Set(allowed.lmsCatalog?.filter(p=>p.status===LMS_PROJECT_ACTIVE&&allowed.actor.projectIds.includes(p.siteTalentId)).map(x=>x.id)??[]);
    if (!Array.isArray(input.projectLocationIds) || !input.projectLocationIds.length || input.projectLocationIds.some(id=>!mapped.has(id)))
      throw new OpsError(400,"กรุณาระบุรหัสโครงการ LMS ที่เชื่อมไว้แล้ว");
  }
  if (isWorkspaceToken(token)&&input.mode!=="create") throw new OpsError(403,"ออกคำเชิญสำหรับบัญชีใหม่เท่านั้น");
  const data=(await json(endpoint(isWorkspaceToken(token)?"workspace":"global")+"/api/auth/sitetalent/invitations",post(input,initial.s.idToken),()=>
    new OpsError(400,"ออกคำเชิญไม่ได้ กรุณาตรวจสิทธิ์และข้อมูล LMS"))).data;
  if (!data || !opaque.test(data.code) || !Number.isSafeInteger(data.expiresAt)) throw unavailable();
  return {code:data.code as string,expiresAt:data.expiresAt as number};
}

export async function grantLmsAccountProjects(token:string,uid:string,projectLocationIds:string[],store=opsStore()) {
  const initial=await load(token,store,Date.now());
  const session=await getLmsSession(token,store);
  if (!initial || !session?.canManageLmsAccounts || session.actor.role!=="ORG_ADMIN")
    throw new OpsError(403,"สำหรับผู้ดูแลระบบ SiteTalent ที่ได้รับอนุญาตเท่านั้น");
  const permitted=new Set(session.lmsCatalog?.filter(p=>p.status===LMS_PROJECT_ACTIVE&&session.actor.projectIds.includes(p.siteTalentId)).map(p=>p.id)??[]);
  if (!boundedId.test(uid) || !projectLocationIds.length || projectLocationIds.length>100 ||
      new Set(projectLocationIds).size!==projectLocationIds.length || projectLocationIds.some(id=>!permitted.has(id)))
    throw new OpsError(400,"กรุณาตรวจรหัสบัญชี LMS และเลือกโครงการที่เปิดใช้งาน");
  const access=isWorkspaceToken(token)?"workspace":"global";
  const result=(await json(endpoint(access)+"/api/auth/sitetalent/project-grants",post({uid,projectLocationIds},initial.s.idToken),()=>
    new OpsError(400,"เพิ่มสิทธิ์ไม่ได้ กรุณาตรวจสอบรหัสบัญชีและโครงการใน LMS"))).data;
  if (result?.granted!==true) throw unavailable();
}

/** Keep the individual session and runtime proof on the server. */
export async function requestLmsCompanyTransfer(token:string, body:Record<string,unknown>,store=opsStore()) {
  const denied=()=>new OpsError(403,"ไม่มีสิทธิ์จัดการโอนแรงงานบริษัท");
  if(!masterCatalogMode())throw denied();
  const workspace=isWorkspaceToken(token), binding=parallelBinding();
  if(workspace?!workspaceLoginEnabled()||!parallelLmsEnabled():!lmsMode())throw denied();
  const valid=await load(token,store,Date.now());
  if(!valid||(workspace?(!binding||valid.s.workspaceBinding!==binding):Boolean(valid.s.workspaceBinding)))throw denied();
  const access=workspace?"workspace":"global";
  const info=await scope(valid.s.idToken,access);
  if(info.uid!==valid.s.uid||!["AM","MD","GOD"].includes(info.roleId))throw denied();
  await scopedPrincipal(valid.s.idToken,info,info.projectLocationIds.map(lmsId=>({lmsId,siteTalentId:canonicalSiteTalentProjectId(lmsId)})));
  const proof=await lmsCompanyTransfersWorkloadToken().catch(()=>{throw unavailable();});
  // Check the session again immediately before forwarding an action.
  const current=await load(token,store,Date.now());
  if(!current||current.s.uid!==valid.s.uid||current.s.activityId!==valid.s.activityId||
    current.s.idToken!==valid.s.idToken||current.s.workspaceBinding!==valid.s.workspaceBinding||
    (workspace&&parallelBinding()!==binding))throw denied();
  const init=post(body,valid.s.idToken);
  const res=await fetch(endpoint(access)+"/api/auth/sitetalent/company-transfers",{
    ...init,headers:{...(init.headers as Record<string,string>),"x-sitetalent-workload-identity":proof},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)
  }).catch(()=>{throw unavailable();});
  if([401,403].includes(res.status))throw denied();
  if(res.status===404)throw new OpsError(404,"ยังไม่เปิดระบบโอนแรงงานบริษัท");
  if(res.status===409)throw new OpsError(409,"ทำรายการไม่ได้ รายชื่ออาจเปลี่ยนหรือมีรูปค้างตรวจ กรุณาโหลดใหม่");
  if(res.status===400)throw new OpsError(400,"ข้อมูลใบโอนไม่ถูกต้อง");
  if(!res.ok)throw unavailable();
  const data=(await res.json().catch(()=>{throw unavailable();})).data;
  if(!data||typeof data!=="object")throw unavailable();
  return data;
}

/** Canonical identity comes from the same LMS mirror as company photos. No local workforce fallback. */
export async function requestLmsCompanyAssessment(token:string,body:CompanyAssessmentAction,store=opsStore()) {
  const denied=()=>new OpsError(403,"ไม่มีสิทธิ์ประเมินแรงงานบริษัทในโครงการนี้");
  if(!masterCatalogMode()||!companyAssessmentEnabled())throw new OpsError(404,"ยังไม่เปิดประเมินแรงงานบริษัทจาก LMS");
  const {projectId}=body;
  if(!boundedId.test(projectId)||("workerId" in body&&!boundedId.test(body.workerId)))throw new OpsError(400,"รหัสโครงการหรือรหัสแรงงานไม่ถูกต้อง");
  const workspace=isWorkspaceToken(token),binding=parallelBinding();
  const valid=await load(token,store,Date.now());
  if(!valid||(workspace?(!binding||valid.s.workspaceBinding!==binding):Boolean(valid.s.workspaceBinding)))throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const session=await getLmsSession(token,store);
  if(!session)throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  if(session.actor.projectScope!=="LMS_MAPPED"||!session.actor.projectIds.includes(projectId)||
    (session.actor.role==="ASSESSOR"&&(body.action==="decide"||body.action==="queue")))throw denied();
  const mirror=await store.get<OpsProject & {lmsSourceId?:string;name:string}>("projects",projectId);
  const lmsProjectId=mirror&&linkedCompanyAssessmentProject(mirror);
  if(!mirror||!lmsProjectId)throw denied();
  if((body.action==="propose"||body.action==="search")&&companyAssessmentRouting(mirror)!=="CANONICAL")throw denied();
  const proof=await lmsCompanyAssessmentsWorkloadToken().catch(()=>{throw unavailable();});
  const current=await load(token,store,Date.now());
  const sameSession=(entry:typeof current)=>entry&&entry.s.uid===valid.s.uid&&entry.s.activityId===valid.s.activityId&&
    entry.s.idToken===valid.s.idToken&&entry.s.workspaceBinding===valid.s.workspaceBinding&&(!workspace||parallelBinding()===binding);
  if(!sameSession(current))throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const init=post({...body,projectId:lmsProjectId},valid.s.idToken);
  const res=await fetch(endpoint(workspace?"workspace":"global")+"/api/auth/sitetalent/company-assessments",{
    ...init,headers:{...(init.headers as Record<string,string>),"x-sitetalent-workload-identity":proof},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),
  }).catch(()=>{throw unavailable();});
  if(!sameSession(await load(token,store,Date.now())))throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const payload=await res.json().catch(()=>null);
  if(!res.ok) {
    if(res.status>=500)throw unavailable();
    const upstreamError=typeof payload?.error==="string"?payload.error:payload?.message;
    throw new OpsError(res.status,typeof upstreamError==="string"&&upstreamError.length<=240?upstreamError:
      res.status===409?"สถานะเปลี่ยนแล้ว กรุณากลับไปตรวจรายการเดิมก่อนลองใหม่":
      res.status===404?"ไม่พบแรงงาน หรือยังไม่เปิดประเมินแรงงานบริษัทจาก LMS":
      res.status===403?"ไม่มีสิทธิ์ประเมินแรงงานบริษัทในโครงการนี้":"ประเมินแรงงานบริษัทไม่ได้");
  }
  if(!payload?.data||typeof payload.data!=="object"||Array.isArray(payload.data))throw unavailable();
  return {data:payload.data as unknown,projectName:mirror.name,lmsProjectId};
}

/** Public blind submission. The LMS workload receives no browser credential and
 * no company worker lookup or identifying response is ever sent to the browser. */
export async function submitLmsCompanyAssessmentInbox(body:CompanyInboxSubmit) {
  if(!masterCatalogMode()||!companyAssessmentInboxEnabled())throw new OpsError(404,"ยังไม่เปิดรับข้อเสนอแรงงานบริษัทโดยไม่เข้าสู่ระบบ");
  const proof=await lmsCompanyAssessmentInboxWorkloadToken().catch(()=>{throw unavailable();});
  const response=await fetch(endpoint(lmsMode()?"global":"workspace")+"/api/auth/sitetalent/company-assessment-inbox",{
    ...post(body),headers:{"Content-Type":"application/json","x-sitetalent-workload-identity":proof},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),
  }).catch(()=>{throw unavailable();});
  const bodyResult=await response.json().catch(()=>null);
  // Do not surface an upstream field or status that could indicate worker/project existence.
  if(!response.ok||bodyResult?.data?.received!==true)throw new OpsError(503,"ยังส่งข้อเสนอไม่ได้ กรุณาลองใหม่");
  return {received:true as const};
}

/** Company inbox triage always requires a mapped LMS reviewer's project authorization. */
export async function reviewLmsCompanyAssessmentInbox(token:string,body:CompanyInboxStaffAction,store=opsStore()) {
  const denied=()=>new OpsError(403,"ไม่มีสิทธิ์ตรวจข้อเสนอแรงงานบริษัทในโครงการนี้");
  if(!masterCatalogMode()||!companyAssessmentInboxEnabled())throw new OpsError(404,"ยังไม่เปิดตรวจข้อเสนอแรงงานบริษัท");
  const workspace=isWorkspaceToken(token),binding=parallelBinding();
  const valid=await load(token,store,Date.now());
  if(!valid||(workspace?(!binding||valid.s.workspaceBinding!==binding):Boolean(valid.s.workspaceBinding)))throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const session=await getLmsSession(token,store);
  if(!session)throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  if(session.actor.role==="ASSESSOR"||session.actor.projectScope!=="LMS_MAPPED"||!session.actor.projectIds.includes(body.projectId))throw denied();
  const mirror=await store.get<OpsProject & {lmsSourceId?:string}>("projects",body.projectId);
  const lmsProjectId=mirror&&linkedCompanyAssessmentProject(mirror);
  if(!mirror||!lmsProjectId||companyAssessmentRouting(mirror)!=="CANONICAL")throw denied();
  const proof=await lmsCompanyAssessmentInboxWorkloadToken().catch(()=>{throw unavailable();});
  const sameSession=(entry:typeof valid|null)=>entry&&entry.s.uid===valid.s.uid&&entry.s.activityId===valid.s.activityId&&
    entry.s.idToken===valid.s.idToken&&entry.s.workspaceBinding===valid.s.workspaceBinding&&(!workspace||parallelBinding()===binding);
  if(!sameSession(await load(token,store,Date.now())))throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const init=post({...body,projectId:lmsProjectId},valid.s.idToken);
  const response=await fetch(endpoint(workspace?"workspace":"global")+"/api/auth/sitetalent/company-assessment-inbox",{
    ...init,headers:{...(init.headers as Record<string,string>),"x-sitetalent-workload-identity":proof},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),
  }).catch(()=>{throw unavailable();});
  if(!sameSession(await load(token,store,Date.now())))throw new OpsError(401,"กรุณาเข้าสู่ระบบใหม่");
  const data=await response.json().catch(()=>null);
  if(response.status===403)throw denied();
  if(response.status>=500)throw unavailable();
  if(!response.ok) {
    const message=typeof data?.error==="string"?data.error:data?.message;
    throw new OpsError(response.status,typeof message==="string"&&message.length<=240?message:
      response.status===409?"รายการหรือทะเบียนเปลี่ยนแล้ว กรุณาเปิดคิวใหม่":"ตรวจข้อเสนอไม่ได้");
  }
  if(!data?.data||typeof data.data!=="object"||Array.isArray(data.data))throw unavailable();
  return {data:data.data as unknown,lmsProjectId};
}
