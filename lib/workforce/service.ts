import { companyAssessmentRouting } from "../assessment/company-routing";
import { assertLocalRosterIntake } from "./company-native-lms";
import { createHash, randomUUID } from "node:crypto";
import { OpsError, assertProjectAccess, canAccessProject, hasUnrestrictedProjectAccess, type OpsActor, type OpsProject } from "../ops-contract";
import { opsStore } from "../ops-db";
import { ASSESSMENT_PROPOSALS, assessmentSlot } from "../assessment/queue-key";
import type { Proposal } from "../assessment/contracts";
import { assessmentCandidate, encodePortrait, writePhotoProposal } from "../assessment/photo-stage";
import { SKILL_IDS } from "../skills";
import { markWorkforceSlices } from "../workforce-read-versions";
import { MAX_TRANSFER_GROUP_SIZE } from "./types";
import type {
  AuditAction, AuditEvent, CreateTransferGroupRequest, ImportApplyRequest, ImportIssue, ImportPreview, ImportRequest,
  RosterScope, Skills, Transfer, TransferDecision, TransferMember, Worker, WorkerInput, WorkerKind, WorkerRef,
} from "./types";

export const MAX_IMPORT_ROWS = 150;
const PROJECTS = "projects";
const TRANSFERS = "workforceTransfers";
// An older release may still run during a rollback. It cannot partially accept
// groups because its single-worker transfer collection never contains them.
const TRANSFER_GROUPS = "workforceTransferGroups";
export const TRANSFER_BUCKETS = [TRANSFERS,TRANSFER_GROUPS] as const;
const AUDIT = "workforceAudit";
type Store = ReturnType<typeof opsStore>;
type Tx = Parameters<Parameters<Store["run"]>[0]>[0];
type Reader = Pick<Store, "get" | "list">;

function assertKind(kind: WorkerKind) {
  if (kind !== "COMPANY" && kind !== "CONTRACTOR") fail(400, "เลือกประเภทแรงงานให้ถูกต้อง");
}

function bucket(kind: WorkerKind) {
  assertKind(kind);
  return kind === "COMPANY" ? "companyWorkforce" : "contractorWorkforce";
}

function fail(status: number, message: string): never { throw new OpsError(status, message); }
function sha(value: string) { return createHash("sha256").update(value).digest("hex"); }
function now() { return new Date().toISOString(); }
function safeId(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) fail(400, "รหัสอ้างอิงไม่ถูกต้อง");
  return value;
}
function text(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== "string" && (value !== undefined || required)) fail(400, `กรุณากรอก${label}`);
  const result = ((value as string | undefined) ?? "").normalize("NFC").trim().replace(/\s+/gu, " ");
  if ((required && !result) || result.length > max || /[\p{Cc}\p{Cf}]/u.test(result)) fail(400, `${label}ไม่ถูกต้องหรือยาวเกินกำหนด`);
  return result;
}
export function normalizeWorkerCode(value: unknown): string {
  const result = text(value, "รหัสแรงงาน", 64).normalize("NFKC").toUpperCase();
  if (!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}._ -]*$/u.test(result) || result.length > 64) fail(400, "รหัสแรงงานใช้ตัวอักษร ตัวเลข ช่องว่าง หรือ . _ - เท่านั้น");
  return result;
}
function workerId(code: string) { return sha(code); }
function contractorKey(value: string) { return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase(); }
function cleanFields(kind: WorkerKind, raw: Omit<WorkerInput, "code">) {
  assertKind(kind);
  if (!raw || typeof raw !== "object") fail(400, "ข้อมูลแรงงานไม่ถูกต้อง");
  return {
    name: text(raw.name, "ชื่อ-นามสกุล", 140),
    position: text(raw.position, "ตำแหน่ง", 100),
    contractor: kind === "CONTRACTOR" ? text(raw.contractor, "ชื่อผู้รับเหมา", 140) : "",
  };
}
function cleanInput(kind: WorkerKind, raw: WorkerInput) {
  return { ...cleanFields(kind, raw), code: normalizeWorkerCode(raw.code) };
}
const canAccess = canAccessProject;
function assertCurrent(w: Worker, expected?: number) {
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected !== w.revision)) fail(409, "ข้อมูลเปลี่ยนแล้ว กรุณาโหลดรายการใหม่");
  if (w.status !== "ACTIVE") fail(409, "แรงงานรายนี้ถูกเก็บเข้าคลังประวัติแล้ว");
  if (w.pendingTransferId) fail(409, "แรงงานรายนี้มีใบงานรอรับโอนอยู่");
}
async function findProject(db: Reader, id: string, needActive: boolean): Promise<OpsProject> {
  safeId(id);
  const p = await db.get<OpsProject>(PROJECTS, id);
  if (!p || (needActive && !p.active)) fail(404, "ไม่พบโครงการที่ใช้งานได้");
  return p;
}
async function readWorker(db: Reader, actor: OpsActor, ref: WorkerRef) {
  const w = await db.get<Worker>(bucket(ref.kind), safeId(ref.workerId));
  if (!w || !canAccess(actor, w.projectId)) fail(404, "ไม่พบแรงงานในขอบเขตที่เข้าถึงได้");
  return w;
}
function event(tx: Tx, actor: OpsActor, w: Worker, action: AuditAction, at: string, details: AuditEvent["details"] = {}) {
  const id = randomUUID();
  tx.set(AUDIT, id, { id, kind: w.kind, workerId: w.id, action, at, revision: w.revision,
    actorId: actor.id, actorName: actor.displayName, projectId: w.projectId, details } satisfies AuditEvent);
}
function validateSkills(raw: unknown): [string, 0 | 1 | 2 | null][] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail(400, "กรุณาระบุผลประเมินทักษะ");
  const values = raw as Record<string, unknown>;
  if (Object.entries(values).some(([k, v]) => !SKILL_IDS.includes(k) || (v !== null && v !== 0 && v !== 1 && v !== 2))) {
    fail(400, "ทักษะหรือระดับประเมินไม่ถูกต้อง");
  }
  return SKILL_IDS.filter((k) => Object.hasOwn(values, k)).map((k) => [k, values[k] as 0 | 1 | 2 | null]);
}
function newWorker(kind: WorkerKind, projectId: string, row: WorkerInput & { skills?: Skills }, at: string): Worker {
  return {
    id: workerId(row.code), ...row, contractor: row.contractor ?? "", kind, projectId, status: "ACTIVE",
    pendingTransferId: null, skills: { ...Object.fromEntries(SKILL_IDS.map((key) => [key, null])), ...row.skills },
    revision: 1, createdAt: at, updatedAt: at,
  };
}
function next(w: Worker, patch: Partial<Worker>, at: string): Worker {
  return { ...w, ...patch, revision: w.revision + 1, updatedAt: at };
}
function archive(w: Worker, reason: string, at: string): Worker {
  return next(w, { status: "ARCHIVED", archivedAt: at, archiveReason: reason }, at);
}

export async function listRoster(actor: OpsActor, scope: RosterScope, db: Reader = opsStore()): Promise<Worker[]> {
  safeId(scope.projectId);
  assertProjectAccess(actor, scope.projectId);
  const rows = await db.list<Worker>(bucket(scope.kind), scope.includeArchived
    ? { projectId: scope.projectId }
    : { projectId: scope.projectId, status: "ACTIVE" });
  return rows.sort((a, b) => a.code.localeCompare(b.code, "th", { numeric: true }));
}
/** Projection used only by the verified department view; never mingles read and write scope. */
export async function listDepartmentRoster(verifiedProjects:readonly {id:string}[], projectId:string, kind:WorkerKind, db:Reader=opsStore()) {
  if (!verifiedProjects.some(project=>project.id===projectId)) fail(403,"ไม่มีสิทธิ์ดูโครงการนี้");
  await findProject(db,projectId,true);
  const rows=await db.list<Worker>(bucket(kind),{projectId,status:"ACTIVE"},201);
  const people=rows.slice(0,200).map(({name,position,contractor})=>({name,position,contractor}));
  return {people,truncated:rows.length>200};
}

export async function getHistory(actor: OpsActor, ref: WorkerRef, db = opsStore()): Promise<AuditEvent[]> {
  const w = await readWorker(db, actor, ref);
  const rows = await db.list<AuditEvent>(AUDIT, { kind: w.kind, workerId: w.id });
  return rows.filter((r) => canAccess(actor, r.projectId)).sort((a, b) => b.at.localeCompare(a.at) || b.revision - a.revision || a.id.localeCompare(b.id));
}
export async function createWorker(
  actor: OpsActor,
  input: WorkerInput & { kind: WorkerKind; projectId: string },
  db = opsStore(),
  sanitizedPortrait?: Buffer,
) {
  assertLocalRosterIntake(input.kind);
  const row = cleanInput(input.kind, input);
  const name = bucket(input.kind);
  assertProjectAccess(actor, safeId(input.projectId));
  const portrait = sanitizedPortrait ? encodePortrait(sanitizedPortrait) : null;
  return db.run(async (tx) => {
    await findProject(tx, input.projectId, true);
    const at = now(), w = newWorker(input.kind, input.projectId, row, at);
    if (await tx.get(name, w.id)) fail(409, "รหัสแรงงานนี้มีอยู่แล้วในประเภทเดียวกัน");
    tx.set(name, w.id, w);
    markWorkforceSlices(tx,{projectId:w.projectId,panel:w.kind});
    event(tx, actor, w, "CREATE", at, { source: "FORM", ...(portrait ? { portraitPending:true } : {}) });
    if (portrait) writePhotoProposal(tx,{...assessmentCandidate(w,"PHOTO","ADMIN",""),portraitVersion:""},portrait);
    return w;
  });
}
export async function editWorker(actor: OpsActor, input: WorkerRef & Omit<WorkerInput, "code">, db = opsStore()) {
  const patch = cleanFields(input.kind, input);
  return db.run(async (tx) => {
    const old = await readWorker(tx, actor, input);
    assertCurrent(old, input.expectedRevision);
    await findProject(tx, old.projectId, true);
    const at = now(), w = next(old, patch, at);
    tx.set(bucket(w.kind), w.id, w);
    markWorkforceSlices(tx,{projectId:w.projectId,panel:w.kind});
    event(tx, actor, w, "EDIT", at, { before: { name: old.name, position: old.position, contractor: old.contractor }, after: patch });
    return w;
  });
}
export async function archiveWorker(actor: OpsActor, input: WorkerRef & { reason: string }, db = opsStore()) {
  const reason = text(input.reason, "เหตุผลการเก็บประวัติ", 300);
  return db.run(async (tx) => {
    const old = await readWorker(tx, actor, input);
    assertCurrent(old, input.expectedRevision);
    const at = now(), w = archive(old, reason, at);
    tx.set(bucket(w.kind), w.id, w);
    markWorkforceSlices(tx,{projectId:w.projectId,panel:w.kind});
    event(tx, actor, w, "ARCHIVE", at, { reason, source: "FORM" });
    return w;
  });
}

/** Restore this exact archived identity to its original, still enabled project. */
export async function restoreWorker(
  actor:OpsActor,input:Required<WorkerRef>&{projectId:string},db=opsStore(),
) {
  const projectId=safeId(input.projectId);
  assertProjectAccess(actor,projectId);
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1)fail(400,"รุ่นรายการไม่ถูกต้อง");
  return db.run(async tx=>{
    const old=await readWorker(tx,actor,input);
    // Registries use a unique normalized code as document ID per category:
    // never create a second record or accept a noncanonical duplicate.
    if(old.projectId!==projectId||old.kind!==input.kind||old.id!==input.workerId||
      old.id!==workerId(normalizeWorkerCode(old.code))||old.status!=="ARCHIVED"||old.pendingTransferId||
      old.revision!==input.expectedRevision)fail(409,"คืนกลับไม่ได้ รายการเปลี่ยนแล้วหรือมีใบงานค้าง กรุณาโหลดใหม่");
    await findProject(tx,projectId,true);
    const {archivedAt,archiveReason,...retained}=old,at=now();
    // Retired proposal capabilities/previous assignment cannot reactivate on restore.
    const restored=next(retained,{status:"ACTIVE",assignmentGeneration:(old.assignmentGeneration??0)+1},at);
    tx.set(bucket(restored.kind),restored.id,restored);
    markWorkforceSlices(tx,{projectId,panel:restored.kind});
    event(tx,actor,restored,"RESTORE",at,{source:"FORM",previousArchivedAt:archivedAt??null,previousArchiveReason:archiveReason??null});
    return restored;
  });
}

/** A preview never writes. In apply this same calculation issues all reads before any writes. */
async function reconcile(reader: Reader, actor: OpsActor, req: ImportRequest): Promise<ImportPreview> {
  const projectId = safeId(req.projectId);
  assertProjectAccess(actor, projectId);
  const name = bucket(req.kind);
  await findProject(reader, projectId, true);
  if (!Array.isArray(req.rows) || req.rows.length === 0 || req.rows.length > MAX_IMPORT_ROWS) {
    fail(400, `กรุณาใส่ 1–${MAX_IMPORT_ROWS} รายการต่อครั้ง`);
  }
  if (req.source !== undefined && (req.source !== "LEGACY" || req.fullRoster === true || req.kind !== "CONTRACTOR")) {
    fail(400, "การนำเข้าจากชุดประเมินเดิมใช้ได้เฉพาะเพิ่มรายการผู้รับเหมา");
  }
  const hasScope = req.contractorScope !== undefined && req.contractorScope !== "";
  if (hasScope && req.kind !== "CONTRACTOR") fail(400, "ขอบเขตผู้รับเหมาใช้ได้เฉพาะทะเบียนผู้รับเหมา");
  const scope = hasScope ? contractorKey(text(req.contractorScope, "ชื่อผู้รับเหมา", 140)) : "";
  const issues: ImportIssue[] = [];
  const clean: Array<{ row: number; input: WorkerInput & { skills?: Skills }; id: string }> = [];
  const seen = new Set<string>();
  for (const [i, raw] of req.rows.entries()) {
    const row = i + 1;
    try {
      const input = cleanInput(req.kind, raw);
      const id = workerId(input.code);
      if (seen.has(id)) fail(400, "พบรหัสซ้ำในไฟล์");
      seen.add(id);
      if (scope && contractorKey(input.contractor ?? "") !== scope) fail(400, "ชื่อผู้รับเหมาไม่ตรงกับขอบเขตที่เลือก");
      if (raw.skills !== undefined && req.source !== "LEGACY") fail(400, "เทมเพลตทะเบียนไม่รองรับคะแนนทักษะ");
      const skills = raw.skills !== undefined ? Object.fromEntries(validateSkills(raw.skills)) : undefined;
      clean.push({ row, input: skills ? { ...input, skills } : input, id });
    } catch (e) {
      if (!(e instanceof OpsError)) throw e;
      issues.push({ row, code: typeof raw?.code === "string" ? raw.code.slice(0, 64) : "", message: e.message });
    }
  }
  const [found, scopedRoster] = await Promise.all([
    Promise.all(clean.map((r) => reader.get<Worker>(name, r.id))),
    req.fullRoster === true ? reader.list<Worker>(name, { projectId, status: "ACTIVE" }) : Promise.resolve([]),
  ]);
  const additions: ImportPreview["additions"] = [], unchanged: WorkerInput[] = [];
  clean.forEach(({ row, input }, i) => {
    const record = found[i];
    if (!record) additions.push(input);
    else if (record.projectId !== projectId) issues.push({ row, code: input.code, message: "มีรหัสนี้ในโครงการอื่นแล้ว ใช้ใบงานโอนย้ายแทนการเพิ่มซ้ำ" });
    else if (record.status === "ARCHIVED") issues.push({ row, code: input.code, message: "รหัสนี้ถูกเก็บประวัติแล้ว กรุณาตรวจสอบก่อนนำเข้า" });
    else if (scope && contractorKey(record.contractor) !== scope) issues.push({ row, code: input.code, message: "รหัสนี้อยู่ในขอบเขตผู้รับเหมาอื่น กรุณาตรวจสอบทะเบียน" });
    else unchanged.push(input);
  });
  const missing = scopedRoster.filter((w) => !seen.has(w.id) && (!scope || contractorKey(w.contractor) === scope));
  missing.sort((a, b) => a.id.localeCompare(b.id));
  // Include current revisions in both groups to reject stale or mismatched confirmations.
  const fingerprint = sha(JSON.stringify({
    actorId: actor.id, kind: req.kind, projectId, fullRoster: req.fullRoster === true, source: req.source ?? "WORKBOOK", scope, clean,
    found: found.map((w) => w ? [w.id, w.revision, w.status, w.projectId, w.pendingTransferId] : null),
    missing: missing.map((w) => [w.id, w.revision, w.pendingTransferId]),
    issues,
  }));
  return { fingerprint, additions, unchanged, missing, issues, canApply: issues.length === 0 };
}

export async function previewImport(actor: OpsActor, req: ImportRequest, db = opsStore()) {
  assertLocalRosterIntake(req.kind);
  return reconcile(db, actor, req);
}
export async function applyImport(actor: OpsActor, req: ImportApplyRequest, db = opsStore()) {
  assertLocalRosterIntake(req.kind);
  const requested = req.archiveIds ?? [];
  if (!Array.isArray(requested) || requested.length > MAX_IMPORT_ROWS) fail(400, "จำนวนรายการเก็บประวัติมากเกินกำหนด");
  const ids = new Set(requested.map(safeId));
  if (ids.size !== requested.length) fail(400, "พบรายการเก็บประวัติซ้ำ");
  if (ids.size && req.fullRoster !== true) fail(400, "เก็บประวัติได้เฉพาะเมื่อเปรียบเทียบรายชื่อทั้งขอบเขต");
  const reason = ids.size ? text(req.archiveReason, "เหตุผลการเก็บประวัติ", 300) : "";
  return db.run(async (tx) => {
    const preview = await reconcile(tx, actor, req);
    if (!preview.canApply) fail(400, "พบข้อมูลที่ต้องแก้ไข กรุณาตรวจรายการนำเข้าอีกครั้ง");
    if (req.fingerprint !== preview.fingerprint) fail(409, "ทะเบียนเปลี่ยนหลังแสดงตัวอย่าง กรุณาตรวจตัวอย่างใหม่");
    const missing = new Map(preview.missing.map((w) => [w.id, w]));
    const archived = [...ids].map((id) => {
      const w = missing.get(id);
      if (!w) fail(400, "เลือกเก็บประวัติได้เฉพาะรายชื่อที่ไม่พบในไฟล์");
      assertCurrent(w);
      return w;
    });
    if (preview.additions.length + archived.length > MAX_IMPORT_ROWS) fail(400, `บันทึกได้ไม่เกิน ${MAX_IMPORT_ROWS} การเปลี่ยนแปลงต่อครั้ง`);
    const at = now(), name = bucket(req.kind);
    for (const row of preview.additions) {
      const w = newWorker(req.kind, req.projectId, row, at);
      tx.set(name, w.id, w);
      event(tx, actor, w, "CREATE", at, { source: req.source ?? "IMPORT", fingerprint: preview.fingerprint });
    }
    for (const old of archived) {
      const w = archive(old, reason, at);
      tx.set(name, w.id, w);
      event(tx, actor, w, "ARCHIVE", at, { source: "IMPORT", reason, fingerprint: preview.fingerprint });
    }
    if (preview.additions.length || archived.length) markWorkforceSlices(tx,{projectId:req.projectId,panel:req.kind});
    return { added: preview.additions.length, unchanged: preview.unchanged.length, archived: archived.length };
  });
}

async function assertNoPendingProposals(tx: Tx, w: Worker) {
  const [score, photo] = await Promise.all([
    tx.get<Proposal>(ASSESSMENT_PROPOSALS,assessmentSlot(w,"SKILLS")),
    tx.get<Proposal>(ASSESSMENT_PROPOSALS,assessmentSlot(w,"PHOTO")),
  ]);
  const waiting = [score,photo].flatMap(p => p?.status === "PENDING" && p.generation === (w.assignmentGeneration ?? 0)
    ? [p.type === "SKILLS" ? "คะแนนทักษะ" : "รูปแรงงาน"] : []);
  if (waiting.length) fail(409,`ยังสร้างใบโอนไม่ได้: มีข้อเสนอ${waiting.join("และ")}รอตรวจ กรุณาอนุมัติหรือไม่รับใน “ตรวจข้อเสนอประเมิน” ของโครงการต้นทางก่อน`);
}

function transferMember(w: Worker): TransferMember {
  return { kind: w.kind, workerId: w.id, workerCode: w.code, workerName: w.name };
}

function writePendingTransfer(tx: Tx, actor: OpsActor, workers: Worker[], transfer: Transfer) {
  tx.set(transfer.members ? TRANSFER_GROUPS : TRANSFERS, transfer.id, transfer);
  markWorkforceSlices(tx,{projectId:transfer.sourceProjectId,panel:"TRANSFERS"},
    {projectId:transfer.destinationProjectId,panel:"TRANSFERS"},...workers.map(w=>({projectId:w.projectId,panel:w.kind})));
  for (const w of workers) {
    const pending = next(w, { pendingTransferId: transfer.id }, transfer.createdAt);
    tx.set(bucket(w.kind), w.id, pending);
    event(tx, actor, pending, "TRANSFER_REQUEST", transfer.createdAt, { transferId: transfer.id,
      destinationProjectId: transfer.destinationProjectId, reason: transfer.reason,
      ...(transfer.members ? { groupSize: transfer.members.length } : {}) });
  }
}

export async function createTransfer(actor: OpsActor, req: WorkerRef & { destinationProjectId: string; reason: string }, db = opsStore()) {
  const destination = safeId(req.destinationProjectId);
  if (actor.projectScope === "LMS_MAPPED") assertProjectAccess(actor, destination);
  const reason = text(req.reason, "เหตุผลการโอนย้าย", 300);
  return db.run(async (tx) => {
    const w = await readWorker(tx, actor, req);
    assertCurrent(w, req.expectedRevision);
    if (w.projectId === destination) fail(400, "เลือกโครงการปลายทางต่างจากต้นทาง");
    await Promise.all([
      findProject(tx,w.projectId,true), findProject(tx,destination,true),
      assertNoPendingProposals(tx, w),
    ]);
    const at = now(), id = randomUUID();
    const t: Transfer = {
      id, ...transferMember(w),
      sourceProjectId: w.projectId, destinationProjectId: destination, status: "PENDING_RECEIPT",
      reason, createdAt: at, createdBy: actor.id,
    };
    writePendingTransfer(tx, actor, [w], t);
    return t;
  });
}

export async function createTransferGroup(actor: OpsActor, req: CreateTransferGroupRequest, db = opsStore()) {
  const source = safeId(req.sourceProjectId), destination = safeId(req.destinationProjectId);
  assertProjectAccess(actor, source);
  if (actor.projectScope === "LMS_MAPPED") assertProjectAccess(actor, destination);
  if (source === destination) fail(400, "เลือกโครงการปลายทางต่างจากต้นทาง");
  const reason = text(req.reason, "เหตุผลการโอนย้าย", 300);
  if (!Array.isArray(req.workers) || req.workers.length < 2 || req.workers.length > MAX_TRANSFER_GROUP_SIZE) {
    fail(400, `เลือกแรงงานตั้งแต่ 2 ถึง ${MAX_TRANSFER_GROUP_SIZE} คนต่อใบงานกลุ่ม`);
  }
  const seen = new Set<string>();
  const refs = req.workers.map((ref) => {
    if (!ref || typeof ref !== "object") fail(400, "ข้อมูลแรงงานไม่ถูกต้อง");
    assertKind(ref.kind);
    const id = safeId(ref.workerId);
    if (!Number.isSafeInteger(ref.expectedRevision) || ref.expectedRevision < 1) fail(400, "รุ่นรายการไม่ถูกต้อง");
    const key = `${ref.kind}:${id}`;
    if (seen.has(key)) fail(400, "เลือกแรงงานรายเดิมซ้ำ");
    seen.add(key);
    return { kind: ref.kind, workerId: id, expectedRevision: ref.expectedRevision };
  });
  return db.run(async (tx) => {
    await Promise.all([findProject(tx, source, true), findProject(tx, destination, true)]);
    const workers = await Promise.all(refs.map(async (ref) => {
      const w = await readWorker(tx, actor, ref);
      if (w.projectId !== source || w.kind !== ref.kind || w.id !== ref.workerId) fail(404, "ไม่พบแรงงานในโครงการต้นทาง");
      assertCurrent(w, ref.expectedRevision);
      return w;
    }));
    await Promise.all(workers.map((w) => assertNoPendingProposals(tx, w)));
    const members = workers.map(transferMember);
    const t: Transfer = { id: randomUUID(), ...members[0], members, sourceProjectId: source,
      destinationProjectId: destination, status: "PENDING_RECEIPT", reason, createdAt: now(), createdBy: actor.id };
    writePendingTransfer(tx, actor, workers, t);
    return t;
  });
}

export async function listTransfers(actor: OpsActor, scope: { projectId?: string } = {}, db: Reader = opsStore()) {
  if (scope.projectId !== undefined) assertProjectAccess(actor, safeId(scope.projectId));
  const projects = scope.projectId !== undefined ? [scope.projectId] : [...new Set(actor.projectIds)];
  const collections = [TRANSFERS, TRANSFER_GROUPS];
  const list = hasUnrestrictedProjectAccess(actor) && scope.projectId === undefined
    ? (await Promise.all(collections.map((bucket) => db.list<Transfer>(bucket)))).flat()
    : (await Promise.all(collections.flatMap((bucket) => projects.flatMap((id) => [
      db.list<Transfer>(bucket, { sourceProjectId: id }),
      db.list<Transfer>(bucket, { destinationProjectId: id }),
    ])))).flat();
  return [...new Map(list.map((t) => [t.id, t])).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function decideTransfer(actor: OpsActor, req: { transferId: string; decision: TransferDecision; reason?: string }, db = opsStore()) {
  const id = safeId(req.transferId);
  if (!["ACCEPT", "REJECT", "CANCEL"].includes(req.decision)) fail(400, "การตัดสินใจใบงานไม่ถูกต้อง");
  const decisionReason = text(req.reason, "เหตุผล", 300, req.decision !== "ACCEPT");
  return db.run(async (tx) => {
    const [single, group] = await Promise.all([tx.get<Transfer>(TRANSFERS, id), tx.get<Transfer>(TRANSFER_GROUPS, id)]);
    const old = group ?? single;
    if (!old || (!canAccess(actor, old.sourceProjectId) && !canAccess(actor, old.destinationProjectId))) fail(404, "ไม่พบใบงานในขอบเขตที่เข้าถึงได้");
    assertProjectAccess(actor, req.decision === "CANCEL" ? old.sourceProjectId : old.destinationProjectId);
    if (old.status !== "PENDING_RECEIPT") fail(409, "ใบงานนี้ดำเนินการไปแล้ว");
    const members = group ? group.members : [old];
    if (!Array.isArray(members) || single?.members !== undefined || (group && (single || members.length < 2 || members.length > MAX_TRANSFER_GROUP_SIZE ||
        new Set(members.map((m) => `${m.kind}:${m.workerId}`)).size !== members.length))) {
      fail(409, "ทะเบียนแรงงานไม่ตรงกับใบงานนี้");
    }
    const workers = await Promise.all(members.map(async (m) => {
      const w = await tx.get<Worker>(bucket(m.kind), m.workerId);
      if (!w || w.kind !== m.kind || w.id !== m.workerId || w.projectId !== old.sourceProjectId ||
          w.pendingTransferId !== id || w.status !== "ACTIVE") fail(409, "ทะเบียนแรงงานไม่ตรงกับใบงานนี้");
      return w;
    }));
    if (req.decision === "ACCEPT") await findProject(tx, old.destinationProjectId, true);
    const at = now(), accepted = req.decision === "ACCEPT";
    const status = accepted ? "ACCEPTED" : req.decision === "REJECT" ? "REJECTED" : "CANCELLED";
    const t: Transfer = { ...old, status, decidedAt: at, decidedBy: actor.id, ...(decisionReason ? { decisionReason } : {}) };
    tx.set(group ? TRANSFER_GROUPS : TRANSFERS, id, t);
    markWorkforceSlices(tx,{projectId:old.sourceProjectId,panel:"TRANSFERS"},{projectId:old.destinationProjectId,panel:"TRANSFERS"},
      ...workers.flatMap(w=>[{projectId:w.projectId,panel:w.kind},
        ...(accepted?[{projectId:old.destinationProjectId,panel:w.kind}]:[])]));
    const details = { transferId: id, sourceProjectId: old.sourceProjectId, destinationProjectId: old.destinationProjectId, reason: decisionReason,
      ...(old.members ? { groupSize: old.members.length } : {}) };
    for (const w of workers) {
      const changed = next(w, { projectId: accepted ? t.destinationProjectId : w.projectId, pendingTransferId: null,
        ...(accepted ? { assignmentGeneration: (w.assignmentGeneration ?? 0) + 1 } : {}) }, at);
      tx.set(bucket(w.kind), w.id, changed);
      event(tx, actor, { ...w, revision: changed.revision }, accepted ? "TRANSFER_ACCEPT" : status === "REJECTED" ? "TRANSFER_REJECT" : "TRANSFER_CANCEL", at, details);
      if (accepted) event(tx, actor, changed, "TRANSFER_RECEIVE", at, details);
    }
    return t;
  });
}

export async function saveAssessment(actor: OpsActor, req: WorkerRef & { skills: Skills; note?: string }, db = opsStore()) {
  const entries = validateSkills(req.skills);
  if (!entries.length) fail(400, "กรุณาระบุผลประเมินทักษะ");
  const note = text(req.note, "หมายเหตุ", 300, false);
  return db.run(async (tx) => {
    const old = await readWorker(tx, actor, req);
    assertCurrent(old, req.expectedRevision);
    const project=await findProject(tx, old.projectId, true);
    if(old.kind==="COMPANY"&&companyAssessmentRouting(project)!=="LEGACY")fail(409,"กรุณาประเมินทักษะจากทะเบียนแรงงานบริษัทใน LMS");
    const at = now(), skills = { ...old.skills, ...Object.fromEntries(entries) } as Skills;
    const w = next(old, { skills, assessedAt: at, assessedBy: actor.id }, at);
    tx.set(bucket(w.kind), w.id, w);
    markWorkforceSlices(tx,{projectId:w.projectId,panel:w.kind});
    event(tx, actor, w, "ASSESS", at, { before: old.skills, after: skills, note });
    return w;
  });
}

export { bucket as workforceBucket, event as recordWorkerEvent };
