import { companyAssessmentRouting } from "./company-routing";
import { assessmentProjectActive } from "../identity/lms-session";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { OpsError, assertProjectAccess, canAccessProject, type OpsActor, type OpsProject } from "../ops-contract";
import { opsStore, type OpsReader, type OpsTransaction } from "../ops-db";
import { SKILL_IDS } from "../skills";
import { normalizeWorkerCode, recordWorkerEvent, workforceBucket } from "../workforce/service";
import { markWorkforceSlices } from "../workforce-read-versions";
import { workforceServerCache } from "../workforce-server-cache";
import type { OpsStore } from "../ops-db";
import type { Worker, WorkerKind, WorkerRef } from "../workforce/types";
import { ASSESSMENT_PROPOSALS as PROPOSALS } from "./queue-key";
import { STAGED_PHOTOS, assessmentCandidate as candidate, encodePortrait, writePhotoProposal, workerCompanyName, type StagedPhotoBatch, stagedPhotos } from "./photo-stage";
import { approveGallery, galleryImage, loadGallery } from "./gallery";
import { MAX_PROPOSAL_PHOTOS, PROPOSAL_PAGE_SIZE, type ManagedWorkerChoice, type ManagedWorkerSearch, type ManagedWorkerTarget, type AssessCredential, type Proposal, type ProposeResult, type ScorePatch } from "./contracts";

const GRANTS = "workforceAssessmentGrants";

const INTAKE_QUOTA = "workforceCodeIntakeQuota";
const EXPIRY_MS = 24 * 60 * 60 * 1000;
type Access = { digest: string; expires: number; projectId: string; generation: number; consumed: boolean };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const personKey = (w: Pick<Worker, "kind" | "id">) => `${w.kind}-${w.id}`;
const generation = (w: Worker) => w.assignmentGeneration ?? 0;
const current = (w: Worker) => w.status === "ACTIVE" && !w.pendingTransferId;
const hidden = () => new OpsError(404, "รหัสไม่ตรงหรือใช้ไม่ได้ กรุณาขอรหัสเสนอใหม่จากผู้ดูแลไซต์");
const stale = () => new OpsError(409, "รายการเปลี่ยนหรือย้ายโครงการแล้ว กรุณาโหลดใหม่และตรวจสอบก่อนอนุมัติ");
const iso = () => new Date().toISOString();
function safeId(value: string) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw new OpsError(400, "รหัสรายการไม่ถูกต้อง");
  return value;
}
function text(note: unknown) {
  if (note === undefined || note === null) return "";
  if (typeof note !== "string" || note.length > 300 || /[\p{Cc}\p{Cf}]/u.test(note)) throw new OpsError(400, "หมายเหตุไม่ถูกต้อง");
  return note.trim();
}
export function scorePatch(raw: unknown): ScorePatch {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new OpsError(400, "ทักษะไม่ถูกต้อง");
  const entries = Object.entries(raw);
  if (entries.length > SKILL_IDS.length || entries.some(([k,v]) => !SKILL_IDS.includes(k) || ![0,1,2].includes(v as number))) {
    throw new OpsError(400, "เลือกทักษะและระดับ 0–2 เท่านั้น");
  }
  return Object.fromEntries(entries);
}
async function activeProject(db: OpsReader, id: string) {
  const project=await db.get<OpsProject & {lmsSourceId?:string}>("projects",id);
  return !!project&&assessmentProjectActive(project);
}
async function managed(db: OpsReader, actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">) {
  const w = await db.get<Worker>(workforceBucket(ref.kind), safeId(ref.workerId));
  if (!w || !canAccessProject(actor, w.projectId)) throw new OpsError(404, "ไม่พบแรงงานในโครงการที่ดูแล");
  return w;
}
async function guest(db: OpsReader, input: AssessCredential) {
  const { kind, accessCode } = input;
  if (typeof accessCode !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(accessCode)) throw hidden();
  let id: string;
  try { id = sha(normalizeWorkerCode(input.code)); } catch { throw hidden(); }
  const grantId = personKey({ kind, id });
  const grant = await db.get<Access>(GRANTS, grantId);
  if (!grant || grant.consumed || grant.expires <= Date.now() || !/^[a-f0-9]{64}$/.test(grant.digest) ||
      !timingSafeEqual(Buffer.from(grant.digest,"hex"), Buffer.from(sha(accessCode),"hex"))) throw hidden();
  const w = await db.get<Worker>(workforceBucket(kind), id);
  if (!w || !current(w) || w.projectId !== grant.projectId || generation(w) !== grant.generation) throw hidden();
  const project = await db.get<OpsProject & {lmsSourceId?:string}>("projects",w.projectId);
  if (!project||(w.kind==="COMPANY"&&companyAssessmentRouting(project)!=="LEGACY")||!await assessmentProjectActive(project)) throw hidden();
  return { w, grant, grantId, project };
}
export async function issueAccess(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, db = opsStore()) {
  const accessCode = randomBytes(24).toString("base64url");
  return db.run(async tx => {
    const w = await managed(tx, actor, ref);
    if (!current(w) || !await activeProject(tx,w.projectId)) throw stale();
    const project=await tx.get<OpsProject & {lmsSourceId?:string}>("projects",w.projectId);
    if(w.kind==="COMPANY"&&project&&companyAssessmentRouting(project)!=="LEGACY")throw new OpsError(409,"ใช้ทะเบียนแรงงานบริษัทจาก LMS");
    const expires = Date.now() + EXPIRY_MS;
    tx.set(GRANTS,personKey(w),{ digest: sha(accessCode), expires, projectId: w.projectId, generation: generation(w), consumed: false } satisfies Access);
    return { accessCode, expires: new Date(expires).toISOString() };
  });
}
export async function revokeAccess(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, db = opsStore()) {
  return db.run(async tx => {
    const w = await managed(tx, actor, ref);
    tx.set(GRANTS,personKey(w),{ digest: "", expires: 0, projectId: w.projectId, generation: generation(w), consumed: true } satisfies Access);
    return { revoked: true };
  });
}
export async function previewGuest(input: AssessCredential, db = opsStore()) {
  const { w, project } = await guest(db,input);
  const first = Array.from(new Intl.Segmenter("th",{granularity:"grapheme"}).segment(w.name))[0]?.segment;
  return { identityHint: first ? first + "•••" : "•••", projectName: project.name }; // Only the verified worker’s current project, no directory, full name, score or photo.
}
async function ensureSlot(tx: OpsTransaction, p: Proposal) {
  const prior = await tx.get<Proposal>(PROPOSALS,p.id);
  if (prior?.status === "PENDING" && prior.generation === p.generation) {
    throw new OpsError(409, p.type === "PHOTO" ? "รูปกำลังรอผู้ดูแลตรวจ กรุณารอผลก่อนส่งรูปใหม่" : "คะแนนกำลังรอผู้ดูแลตรวจ กรุณารอผลก่อนเสนอใหม่");
  }
}
type Change = { skills?: unknown; photo?: Buffer; photos?: Buffer[]; note?: unknown; proposerEmployeeCode?: string };
function changeSet(change: Change) {
  const scores = scorePatch(change.skills ?? {}), entries = Object.entries(scores);
  const note = text(change.note);
  const photos = change.photos ?? (change.photo ? [change.photo] : []);
  if (photos.length > MAX_PROPOSAL_PHOTOS) throw new OpsError(400,"แนบได้ไม่เกิน 3 รูปต่อครั้ง");
  if (!entries.length && !photos.length) throw new OpsError(400,"เลือกทักษะหรือแนบรูปอย่างน้อยหนึ่งรายการ");
  return { scores, entries, note, images: photos.map(encodePortrait) };
}
function makeProposals(w: Worker, change: ReturnType<typeof changeSet>, identity?: { proposerEmployeeCode: string; submittingActorId?: string }) {
  const { entries, scores, note, images } = change;
  const source = identity ? {unverified:true,...identity} : {};
  const score = entries.length ? {
    ...candidate(w,"SKILLS","GUEST",note), ...source, skills: scores,
    beforeSkills: Object.fromEntries(entries.map(([id])=>[id,w.skills[id]??null])),
  } : null;
  const picture = images.length ? {
    ...candidate(w,"PHOTO","GUEST",""), ...source, portraitVersion: w.portraitVersion ?? "", photoCount:images.length,
  } : null;
  return {score,picture};
}
export async function submitGuest(input: AssessCredential, change: Change, db = opsStore()): Promise<ProposeResult> {
  const prepared = changeSet(change);
  return db.run(async tx => {
    const { w, grant, grantId } = await guest(tx,input);
    const {score,picture} = makeProposals(w,prepared);
    for (const p of [score,picture]) if (p) await ensureSlot(tx,p);
    tx.set(GRANTS,grantId,{...grant,consumed:true});
    if (score) tx.set(PROPOSALS,score.id,score);
    if (picture) writePhotoProposal(tx,picture,{images:prepared.images});
    return { skills: !!score, photo: !!picture };
  });
}
async function codeMatches(db: OpsReader, code: string) {
  const id = sha(normalizeWorkerCode(code));
  const rows = await Promise.all((["COMPANY","CONTRACTOR"] as const).map(kind=>db.get<Worker>(workforceBucket(kind),id)));
  return rows.filter((w):w is Worker=>!!w&&current(w));
}
function workerChoice(w: Worker, project: OpsProject): ManagedWorkerChoice {
  return {kind:w.kind,workerId:w.id,projectId:project.id,projectName:project.name,workerName:w.name,
    workerCode:w.code,position:w.position,companyName:workerCompanyName(w),hasPortrait:!!w.hasPortrait};
}
export async function previewManagedCode(actor: OpsActor, code: string, db = opsStore()): Promise<ManagedWorkerChoice | null> {
  return db.run(async tx=>{
    const matches=(await codeMatches(tx,code)).filter(w=>canAccessProject(actor,w.projectId));
    if (matches.length!==1) return null;
    const w=matches[0], project=await tx.get<OpsProject & {lmsSourceId?:string}>("projects",w.projectId);
    return project?.active&&(w.kind!=="COMPANY"||companyAssessmentRouting(project)==="LEGACY") ? workerChoice(w,project) : null;
  });
}
/** Filter the whole authorized active-project slice, never the public intake.
 * Only the result count is capped; an injected store stays isolated in tests. */
export async function searchManagedWorkers(actor: OpsActor, input:{projectId:string;query:string;employer?:string;exactEmployer?:boolean;kind?:WorkerKind}, db?:OpsStore): Promise<ManagedWorkerSearch> {
  const projectId=safeId(input.projectId);
  assertProjectAccess(actor,projectId);
  const query=input.query.normalize("NFKC").trim().toLocaleLowerCase("th");
  const employer=(input.employer??"").normalize("NFKC").trim().toLocaleLowerCase("th");
  if (query.length>72 || employer.length>140 || /[\p{Cc}\p{Cf}]/u.test(query+employer)) throw new OpsError(400,"คำค้นไม่ถูกต้อง");
  const source=db??opsStore();
  const requireActive=async()=>{
    const project=await source.get<OpsProject>("projects",projectId);
    if (!project?.active) throw new OpsError(404,"ไม่พบโครงการที่เปิดใช้งาน");
    return project;
  };
  await requireActive();
  const kinds: readonly WorkerKind[] = input.kind ? [input.kind] : ["COMPANY","CONTRACTOR"];
  const lists=await Promise.all(kinds.map(kind=>workforceServerCache.roster(actor,{projectId,kind},db)));
  const project=await requireActive();
  const candidates=lists.flat().filter(w=>current(w)&&w.projectId===projectId);
  const clean=(s:string)=>s.normalize("NFKC").toLocaleLowerCase("th");
  const employers=[...new Set(candidates.flatMap(w=>workerCompanyName(w)??[]))].sort((a,b)=>a.localeCompare(b,"th"));
  const filtered=candidates.filter(w=>{
    const company=clean(workerCompanyName(w)??"");
    return (!employer||(input.exactEmployer?company===employer:company.includes(employer))) &&
    (!query||clean(w.code).includes(query)||clean(w.name).includes(query));
  });
  filtered.sort((a,b)=>Number(clean(b.code)===query)-Number(clean(a.code)===query)||a.name.localeCompare(b.name,"th")||a.code.localeCompare(b.code));
  return {workers:filtered.slice(0,30).map(w=>workerChoice(w,project)),employers,truncated:filtered.length>30};
}
/** Write-only intake. Never return a match, conflict, queue status or worker metadata.
 * The entered employee code is an unverified claim, even if a site admin submitted it. */
export async function submitByCode(code: string, change: Change, actor: OpsActor | null, db = opsStore(), target?: ManagedWorkerTarget, subjectKind?: WorkerKind) {
  const prepared=changeSet(change);
  let proposerEmployeeCode: string;
  try { proposerEmployeeCode=normalizeWorkerCode(change.proposerEmployeeCode??""); }
  catch { throw new OpsError(400,"กรอกรหัสพนักงานผู้เสนอให้ถูกต้อง"); }
  if (target && !actor) throw new OpsError(401,"กรุณาเข้าสู่ระบบก่อน");
  await db.run(async tx=>{
    const matches=await codeMatches(tx,code);
    // A signed-in assessor cannot submit into another site's queue. Ambiguous
    // guest codes are never attached; only signed-in users may select a specific result.
    const eligible=matches.filter(w=>(!actor||canAccessProject(actor,w.projectId))&&(!subjectKind||subjectKind===w.kind)&&
      (!target||(target.kind===w.kind&&target.workerId===w.id&&target.projectId===w.projectId)));
    if (eligible.length!==1) return;
    const w=eligible[0];
    const project=await tx.get<OpsProject & {lmsSourceId?:string}>("projects",w.projectId);
    if (!project||(w.kind==="COMPANY"&&companyAssessmentRouting(project)!=="LEGACY")||!await assessmentProjectActive(project)) return;
    const {score,picture}=makeProposals(w,prepared,{proposerEmployeeCode,...(actor?{submittingActorId:actor.id}:{})});
    const day=iso().slice(0,10);
    const quota = await tx.get<{day:string; count:number}>(INTAKE_QUOTA,personKey(w));
    const count=quota?.day===day ? quota.count : 0;
    if (count >= 3) return;
    // Refuse a conflicting batch; don't replace a proposal already in the queue.
    try { for (const p of [score,picture]) if (p) await ensureSlot(tx,p); }
    catch(e) { if(e instanceof OpsError && e.status===409)return; throw e; }
    tx.set(INTAKE_QUOTA,personKey(w),{day,count:count+1});
    if(score)tx.set(PROPOSALS,score.id,score);
    if(picture)writePhotoProposal(tx,picture,{images:prepared.images});
  });
  return { received:true as const };
}
export async function proposeAdminPhoto(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, raw: Buffer | Buffer[], db = opsStore()) {
  const files=Array.isArray(raw) ? raw : [raw];
  if (!files.length || files.length>MAX_PROPOSAL_PHOTOS) throw new OpsError(400,"แนบได้ 1–3 รูปต่อครั้ง");
  const images=files.map(encodePortrait);
  return db.run(async tx => {
    const w = await managed(tx,actor,ref);
    if (!current(w) || !await activeProject(tx,w.projectId)) throw stale();
    const p = { ...candidate(w,"PHOTO","ADMIN",""), portraitVersion:w.portraitVersion??"",photoCount:images.length };
    await ensureSlot(tx,p);
    writePhotoProposal(tx,p,{images});
    return { pending:true };
  });
}
export async function listPending(actor: OpsActor, projectId: string, type: Proposal["type"], db = opsStore()) {
  assertProjectAccess(actor,safeId(projectId));
  if (type !== "SKILLS" && type !== "PHOTO") throw new OpsError(400,"ประเภทคิวไม่ถูกต้อง");
  const rows = await db.list<Proposal>(PROPOSALS,{projectId,type,status:"PENDING"},PROPOSAL_PAGE_SIZE);
  // Keep submission-time affiliation on new records. For older proposals
  // only, read at most one worker per distinct kind/ID in this bounded page.
  // Never look up or expose a different project's current affiliation.
  const legacy = new Map<string, Promise<Worker | null>>();
  const enriched = await Promise.all(rows.map(async p => {
    if (p.companyName !== undefined) return p;
    const key = personKey({ kind: p.kind, id: p.workerId });
    let pending = legacy.get(key);
    if (!pending) {
      pending = db.get<Worker>(workforceBucket(p.kind), p.workerId);
      legacy.set(key, pending);
    }
    const w = await pending;
    const companyName = w && w.projectId === projectId && generation(w) === p.generation && current(w)
      ? workerCompanyName(w) : null;
    return { ...p, companyName };
  }));
  return enriched.sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
}
async function reviewItem(db: OpsReader, actor: OpsActor, id: string, requestId: string) {
  const p = await db.get<Proposal>(PROPOSALS,safeId(id));
  if (!p || !canAccessProject(actor,p.projectId)) throw new OpsError(404,"ไม่พบข้อเสนอในโครงการที่ดูแล");
  if (p.requestId !== requestId || p.status !== "PENDING") throw stale();
  return p;
}
export async function decideProposal(actor: OpsActor, input: {
  id: string; requestId: string; decision: "APPROVE" | "REJECT"; skills?: unknown; note?: unknown; keepPhotoIds?: unknown; coverPhotoId?: unknown;
}, db = opsStore()) {
  if (input.decision !== "APPROVE" && input.decision !== "REJECT") throw new OpsError(400, "คำตัดสินไม่ถูกต้อง");
  const note = text(input.note);
  return db.run(async tx => {
    const p = await reviewItem(tx,actor,input.id,input.requestId);
    const w = await tx.get<Worker>(workforceBucket(p.kind),p.workerId);
    const at = iso(), accept = input.decision === "APPROVE";
    const sameAssignment = w && w.projectId === p.projectId && generation(w) === p.generation;
    const result: Proposal = {...p,status:accept?"APPROVED":"REJECTED",decidedAt:at,decidedBy:actor.id,decisionNote:note};
    if (accept) {
      if (!w || !sameAssignment || !current(w) || !await activeProject(tx,w.projectId)) throw stale();
      if (p.type === "SKILLS") {
        const project=await tx.get<OpsProject & {lmsSourceId?:string}>("projects",w.projectId);
        if(w.kind==="COMPANY"&&project&&companyAssessmentRouting(project)!=="LEGACY")throw new OpsError(409,"คะแนนนี้อยู่ในทะเบียนเดิม กรุณาประเมินจากทะเบียน LMS");
        const values = input.skills === undefined ? p.skills! : scorePatch(input.skills);
        const ids = Object.keys(p.beforeSkills ?? {});
        if (!Object.keys(values).length || Object.keys(values).some(id=>!ids.includes(id))) throw new OpsError(400,"แก้ได้เฉพาะทักษะที่เสนอ");
        if (ids.some(id=>(w.skills[id]??null) !== p.beforeSkills![id])) throw stale();
        const updated = {...w,skills:{...w.skills,...values},revision:w.revision+1,updatedAt:at,assessedAt:at,assessedBy:actor.id};
        tx.set(workforceBucket(w.kind),w.id,updated);
        markWorkforceSlices(tx,{projectId:w.projectId,panel:w.kind});
        recordWorkerEvent(tx,actor,updated,"ASSESS",at,{before:w.skills,after:updated.skills,note,source:"PROPOSAL",requestId:p.requestId});
        result.appliedSkills = values;
      } else {
        if ((w.portraitVersion??"") !== p.portraitVersion) throw stale();
        const batch = await tx.get<StagedPhotoBatch>(STAGED_PHOTOS,p.id);
        const retained = await approveGallery(tx,w,p.requestId,batch,input.keepPhotoIds,input.coverPhotoId);
        const updated = {...w,hasPortrait:true,portraitVersion:p.requestId,revision:w.revision+1,updatedAt:at};
        tx.set(workforceBucket(w.kind),w.id,updated);
        markWorkforceSlices(tx,{projectId:w.projectId,panel:w.kind});
        recordWorkerEvent(tx,actor,updated,"PHOTO_APPROVE",at,{note,source:p.source,requestId:p.requestId,photosKept:retained.ids.length,newPhotos:retained.keptNew,removedPhotos:retained.removed});
      }
    } else if (w && sameAssignment) {
      recordWorkerEvent(tx,actor,w,"PROPOSAL_REJECT",at,{note,type:p.type,requestId:p.requestId});
    }
    tx.set(PROPOSALS,p.id,result);
    if (p.type === "PHOTO") tx.set(STAGED_PHOTOS,p.id,{cleared:true}); // Retain no superseded/rejected image bytes.
    return { status: result.status };
  });
}
export async function readPortrait(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, db = opsStore(), photoId?: string) {
  // Transaction ensures current site and portrait are from the same consistent snapshot.
  return db.run(async tx => {
    const w = await managed(tx,actor,ref);
    const photo = await galleryImage(tx,w,photoId===undefined ? undefined : safeId(photoId));
    if (!photo?.jpeg) throw new OpsError(404,"ยังไม่มีรูปที่อนุมัติ");
    return Buffer.from(photo.jpeg,"base64");
  });
}
export async function readApprovedGallery(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, db = opsStore()) {
  return db.run(async tx=>{
    const w = await managed(tx,actor,ref);
    return (await loadGallery(tx,w)).gallery;
  });
}
export async function readProposedPortrait(actor: OpsActor, id: string, requestId: string, db = opsStore(), index = 0) {
  return db.run(async tx => {
    const p = await reviewItem(tx,actor,id,requestId);
    if (p.type !== "PHOTO") throw new OpsError(404,"ไม่พบรูป");
    const w = await managed(tx,actor,{kind:p.kind,workerId:p.workerId});
    if (w.projectId !== p.projectId || generation(w) !== p.generation || !current(w)) throw stale();
    const photo = stagedPhotos(await tx.get<StagedPhotoBatch>(STAGED_PHOTOS,p.id))[index];
    if (!photo?.jpeg) throw new OpsError(404,"ไม่พบรูป");
    return Buffer.from(photo.jpeg,"base64");
  });
}
