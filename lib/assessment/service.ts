import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { OpsError, assertProjectAccess, canAccessProject, type OpsActor, type OpsProject } from "../ops-contract";
import { opsStore, type OpsReader, type OpsTransaction } from "../ops-db";
import { SKILL_IDS } from "../skills";
import { normalizeWorkerCode, recordWorkerEvent, workforceBucket } from "../workforce/service";
import type { Worker, WorkerKind, WorkerRef } from "../workforce/types";
import { ASSESSMENT_PROPOSALS as PROPOSALS } from "./queue-key";
import { STAGED_PHOTOS, assessmentCandidate as candidate, encodePortrait, writePhotoProposal, type EncodedPhoto } from "./photo-stage";
import { PROPOSAL_PAGE_SIZE, type AssessCredential, type Proposal, type ProposeResult, type ScorePatch } from "./contracts";

const GRANTS = "workforceAssessmentGrants";

const PHOTOS = "workforcePortraits";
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
  return (await db.get<OpsProject>("projects", id))?.active === true;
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
  const project = await db.get<OpsProject>("projects",w.projectId);
  if (!project?.active) throw hidden();
  return { w, grant, grantId, project };
}
export async function issueAccess(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, db = opsStore()) {
  const accessCode = randomBytes(24).toString("base64url");
  return db.run(async tx => {
    const w = await managed(tx, actor, ref);
    if (!current(w) || !await activeProject(tx,w.projectId)) throw stale();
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
export async function submitGuest(
  input: AssessCredential, change: { skills?: unknown; photo?: Buffer; note?: unknown }, db = opsStore(),
): Promise<ProposeResult> {
  const scores = scorePatch(change.skills ?? {}), entries = Object.entries(scores);
  const note = text(change.note);
  const photo = change.photo ? encodePortrait(change.photo) : null;
  if (!entries.length && !photo) throw new OpsError(400,"เลือกทักษะหรือแนบรูปอย่างน้อยหนึ่งรายการ");
  return db.run(async tx => {
    const { w, grant, grantId } = await guest(tx,input);
    const score = entries.length ? {
      ...candidate(w,"SKILLS","GUEST",note), skills: scores,
      beforeSkills: Object.fromEntries(entries.map(([id])=>[id,w.skills[id]??null])),
    } : null;
    const picture = photo ? { ...candidate(w,"PHOTO","GUEST",""), portraitVersion: w.portraitVersion ?? "" } : null;
    for (const p of [score,picture]) if (p) await ensureSlot(tx,p);
    tx.set(GRANTS,grantId,{...grant,consumed:true});
    if (score) tx.set(PROPOSALS,score.id,score);
    if (picture && photo) writePhotoProposal(tx,picture,photo);
    return { skills: !!score, photo: !!picture };
  });
}
export async function proposeAdminPhoto(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, raw: Buffer, db = opsStore()) {
  const photo = encodePortrait(raw);
  return db.run(async tx => {
    const w = await managed(tx,actor,ref);
    if (!current(w) || !await activeProject(tx,w.projectId)) throw stale();
    const p = { ...candidate(w,"PHOTO","ADMIN",""), portraitVersion:w.portraitVersion??"" };
    await ensureSlot(tx,p);
    writePhotoProposal(tx,p,photo);
    return { pending:true };
  });
}
export async function listPending(actor: OpsActor, projectId: string, type: Proposal["type"], db = opsStore()) {
  assertProjectAccess(actor,safeId(projectId));
  if (type !== "SKILLS" && type !== "PHOTO") throw new OpsError(400,"ประเภทคิวไม่ถูกต้อง");
  const rows = await db.list<Proposal>(PROPOSALS,{projectId,type,status:"PENDING"},PROPOSAL_PAGE_SIZE);
  return rows.sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
}
async function reviewItem(db: OpsReader, actor: OpsActor, id: string, requestId: string) {
  const p = await db.get<Proposal>(PROPOSALS,safeId(id));
  if (!p || !canAccessProject(actor,p.projectId)) throw new OpsError(404,"ไม่พบข้อเสนอในโครงการที่ดูแล");
  if (p.requestId !== requestId || p.status !== "PENDING") throw stale();
  return p;
}
export async function decideProposal(actor: OpsActor, input: {
  id: string; requestId: string; decision: "APPROVE" | "REJECT"; skills?: unknown; note?: unknown;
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
        const values = input.skills === undefined ? p.skills! : scorePatch(input.skills);
        const ids = Object.keys(p.beforeSkills ?? {});
        if (!Object.keys(values).length || Object.keys(values).some(id=>!ids.includes(id))) throw new OpsError(400,"แก้ได้เฉพาะทักษะที่เสนอ");
        if (ids.some(id=>(w.skills[id]??null) !== p.beforeSkills![id])) throw stale();
        const updated = {...w,skills:{...w.skills,...values},revision:w.revision+1,updatedAt:at,assessedAt:at,assessedBy:actor.id};
        tx.set(workforceBucket(w.kind),w.id,updated);
        recordWorkerEvent(tx,actor,updated,"ASSESS",at,{before:w.skills,after:updated.skills,note,source:"PROPOSAL",requestId:p.requestId});
        result.appliedSkills = values;
      } else {
        if ((w.portraitVersion??"") !== p.portraitVersion) throw stale();
        const b = await tx.get<EncodedPhoto>(STAGED_PHOTOS,p.id);
        if (!b?.jpeg) throw stale();
        const updated = {...w,hasPortrait:true,portraitVersion:p.requestId,revision:w.revision+1,updatedAt:at};
        tx.set(PHOTOS,personKey(w),b);
        tx.set(workforceBucket(w.kind),w.id,updated);
        recordWorkerEvent(tx,actor,updated,"PHOTO_APPROVE",at,{note,source:p.source,requestId:p.requestId});
      }
    } else if (w && sameAssignment) {
      recordWorkerEvent(tx,actor,w,"PROPOSAL_REJECT",at,{note,type:p.type,requestId:p.requestId});
    }
    tx.set(PROPOSALS,p.id,result);
    if (p.type === "PHOTO") tx.set(STAGED_PHOTOS,p.id,{cleared:true}); // Retain no superseded/rejected image bytes.
    return { status: result.status };
  });
}
export async function readPortrait(actor: OpsActor, ref: Pick<WorkerRef,"kind"|"workerId">, db = opsStore()) {
  // Transaction ensures current site and portrait are from the same consistent snapshot.
  return db.run(async tx => {
    const w = await managed(tx,actor,ref);
    const photo = w.hasPortrait ? await tx.get<EncodedPhoto>(PHOTOS, personKey(w)) : null;
    if (!photo?.jpeg) throw new OpsError(404,"ยังไม่มีรูปที่อนุมัติ");
    return Buffer.from(photo.jpeg,"base64");
  });
}
export async function readProposedPortrait(actor: OpsActor, id: string, requestId: string, db = opsStore()) {
  return db.run(async tx => {
    const p = await reviewItem(tx,actor,id,requestId);
    if (p.type !== "PHOTO") throw new OpsError(404,"ไม่พบรูป");
    const w = await managed(tx,actor,{kind:p.kind,workerId:p.workerId});
    if (w.projectId !== p.projectId || generation(w) !== p.generation || !current(w)) throw stale();
    const photo = await tx.get<EncodedPhoto>(STAGED_PHOTOS,p.id);
    if (!photo?.jpeg) throw new OpsError(404,"ไม่พบรูป");
    return Buffer.from(photo.jpeg,"base64");
  });
}
