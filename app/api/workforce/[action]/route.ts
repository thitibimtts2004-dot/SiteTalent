import { assertLocalRosterIntake, companyLmsHandoff } from "@/lib/workforce/company-native-lms";
import { workforceServerCache } from "@/lib/workforce-server-cache";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { listWorkers } from "@/lib/data";
import { SKILL_IDS } from "@/lib/skills";
import { currentActor } from "@/lib/identity/session";
import { assertProjectAccess, OpsError, type OpsActor, type OpsProject } from "@/lib/ops-contract";
import { opsStore } from "@/lib/ops-db";
import {
  makeRosterTemplate, MAX_ROSTER_WORKBOOK_BYTES, MAX_ROSTER_WORKBOOK_ROWS,
  parseRosterWorkbook, normalizeRosterCode, type WorkbookKind,
} from "@/lib/workforce-xlsx";
import {
  applyImport, archiveWorker, createTransfer, createTransferGroup, createWorker, decideTransfer,
  editWorker, getHistory, listTransfers, previewImport, restoreWorker, saveAssessment,
} from "@/lib/workforce/service";
import { MAX_TRANSFER_GROUP_SIZE } from "@/lib/workforce/types";
import { readAllProjects, readArchivedProject } from "@/lib/workforce/all-projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };
type Ctx = { params: Promise<{ action: string }> };

function out(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: noStore });
}
function failure(e: unknown) {
  if (e instanceof OpsError) return out({ error: e.message }, e.status);
  // Do not forward identifiers, workbook values, storage errors or stack traces.
  return out({ error: "ดำเนินการไม่ได้ กรุณาลองใหม่หรือติดต่อผู้ดูแล" }, 500);
}
async function actorOrFail() {
  const actor = await currentActor();
  if (!actor) throw new OpsError(401, "กรุณาเข้าสู่ระบบก่อน");
  if (actor.role==="ASSESSOR") throw new OpsError(403,"บัญชีนี้มีสิทธิ์เสนอประเมินเท่านั้น");
  return actor;
}
function kind(v: unknown): WorkbookKind {
  if (v !== "COMPANY" && v !== "CONTRACTOR") throw new OpsError(400, "กรุณาเลือกประเภทแรงงาน");
  return v;
}
function text(v: unknown, max = 160) {
  if (typeof v !== "string" || v.length > max) throw new OpsError(400, "ข้อมูลที่ส่งมาไม่ถูกต้อง");
  return v.trim();
}
function optText(v: unknown, max = 160) {
  return v === undefined || v === null ? undefined : text(v, max);
}
function optionalRevision(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1) throw new OpsError(400, "รุ่นรายการไม่ถูกต้อง");
  return v;
}
function object(v: unknown): Record<string,unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new OpsError(400, "รูปแบบข้อมูลไม่ถูกต้อง");
  return v as Record<string,unknown>;
}
function sameOrigin(req: Request) {
  const expected = process.env.SITETALENT_AUTH_ORIGIN || new URL(req.url).origin;
  if (req.headers.get("origin") !== expected) throw new OpsError(403, "คำขอมาจากแหล่งที่ไม่ได้รับอนุญาต");
}
function limited(req: Request, max: number) {
  if (!req.body) throw new OpsError(400, "ไม่มีข้อมูลในคำขอ");
  const length = req.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > max)) throw new OpsError(413, "คำขอมีขนาดใหญ่เกินกำหนด");
  let received = 0;
  return new Response(req.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > max) throw new OpsError(413, "คำขอมีขนาดใหญ่เกินกำหนด");
      controller.enqueue(chunk);
    },
  })), { headers: { "Content-Type": req.headers.get("content-type") ?? "" } });
}
async function json(req: Request) {
  if (!req.headers.get("content-type")?.includes("application/json")) throw new OpsError(400, "รูปแบบคำขอไม่ถูกต้อง");
  try { return object(await limited(req, 65_536).json()); }
  catch (e) { if (e instanceof OpsError) throw e; throw new OpsError(400, "ข้อมูลที่ส่งมาไม่ถูกต้อง"); }
}
async function form(req: Request) {
  if (!req.headers.get("content-type")?.includes("multipart/form-data")) throw new OpsError(400, "กรุณาแนบไฟล์ Excel");
  try { return await limited(req, MAX_ROSTER_WORKBOOK_BYTES + 65_536).formData(); }
  catch (e) { if (e instanceof OpsError) throw e; throw new OpsError(400, "ไม่สามารถอ่านไฟล์แนบได้"); }
}

async function existingAssessmentBatch(actor: OpsActor, projectId: string, partRaw: unknown) {
  assertProjectAccess(actor, projectId);
  const project = await opsStore().get<OpsProject>("projects", projectId);
  if (!project?.active || !project.legacySiteName?.trim()) {
    throw new OpsError(409, "ยังไม่ได้ผูกชื่อไซต์ในรายงานเดิมกับโครงการนี้");
  }
  const part = Number(partRaw ?? 1);
  if (!Number.isSafeInteger(part) || part < 1) throw new OpsError(400, "เลขชุดข้อมูลไม่ถูกต้อง");
  // Intentional, operator-triggered read only. The legacy report is contractor data.
  const alias = project.legacySiteName.trim();
  const mapped = (await opsStore().list<OpsProject>("projects", { active: true }))
    .filter((candidate) => candidate.legacySiteName?.trim() === alias);
  if (mapped.length !== 1 || mapped[0].id !== project.id) throw new OpsError(409, "ชื่อไซต์เดิมจับคู่ได้มากกว่าหนึ่งโครงการ");
  const workers = (await listWorkers()).filter((w) => w.site.trim() === alias);
  if (workers.length === 0) throw new OpsError(404, "ไม่พบรายชื่อผู้รับเหมาในข้อมูลเดิมของไซต์นี้");
  const visited = new Set<string>();
  const all = workers.map((w) => {
    const code = normalizeRosterCode(w.code);
    if (!code || visited.has(code)) throw new OpsError(409, "ข้อมูลเดิมมีรหัสว่างหรือซ้ำ กรุณาตรวจรหัสให้ชัดก่อนนำเข้า");
    visited.add(code);
    return { code, name: w.name, position: w.position, contractor: w.contractor, skills: Object.fromEntries(SKILL_IDS.map(id=>[id,w.skills?.[id]??null])) };
  }).sort((a,b) => a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  const count = Math.ceil(all.length / MAX_ROSTER_WORKBOOK_ROWS);
  if (part > count) throw new OpsError(400, "ไม่พบชุดข้อมูลที่เลือก");
  const sourceVersion = createHash("sha256").update(JSON.stringify(all)).digest("hex");
  const rows = all.slice((part - 1) * MAX_ROSTER_WORKBOOK_ROWS, part * MAX_ROSTER_WORKBOOK_ROWS);
  return { part, count, total: all.length, sourceVersion, rows };
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    const actor = await actorOrFail();
    const { action } = await ctx.params;
    const q = new URL(req.url).searchParams;
    if(action==="archive-roster"){
      const type=kind(q.get("kind")),cursor=q.get("cursor");
      if(q.get("scope")==="all"){
        if(q.has("projectId"))throw new OpsError(400,"เลือกทุกโครงการหรือเลือกโครงการเดียว");
        return out(await readAllProjects(actor,{panel:type,archived:true,archivedOnly:true},cursor));
      }
      return out(await readArchivedProject(actor,text(q.get("projectId"),80),type,cursor));
    }
    if (q.get("scope")==="all"&&(action==="roster"||action==="transfers")) {
      if (actor.role!=="ORG_ADMIN") throw new OpsError(403,"เฉพาะผู้ดูแลส่วนกลางเท่านั้นที่ดูทุกโครงการได้");
      if (q.has("projectId")) throw new OpsError(400,"เลือกทุกโครงการหรือเลือกโครงการเดียว");
      return out(await readAllProjects(actor,action==="transfers"?{panel:"TRANSFERS"}:
        {panel:kind(q.get("kind")),archived:q.get("archive")==="yes"},q.get("cursor")));
    }
    const fresh = q.get("fresh") === "yes";
    if (action === "roster") return out(await workforceServerCache.roster(actor, {
      projectId: text(q.get("projectId"), 80), kind: kind(q.get("kind")),
      includeArchived: q.get("archive") === "yes",
    },undefined,fresh));
    if (action === "history") return out(await getHistory(actor, {
      kind: kind(q.get("kind")), workerId: text(q.get("workerId"), 120),
    }));
    if (action === "transfers") {
      const projectId=optText(q.get("projectId"),80);
      return out(await (projectId ? workforceServerCache.transfers(actor,projectId,undefined,fresh) : listTransfers(actor)));
    }
    if (action === "template") {
      const type = kind(q.get("kind"));
      const nativeLms = companyLmsHandoff(type);
      if (nativeLms) return new Response(null, { status: 303, headers: { ...noStore, Location: nativeLms, "Referrer-Policy": "no-referrer" } });
      const bytes = makeRosterTemplate(type);
      return new Response(new Uint8Array(bytes), { headers: {
        ...noStore,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="SiteTalent-${type.toLowerCase()}-roster.xlsx"`,
        "X-Content-Type-Options": "nosniff",
      } });
    }
    return out({ error: "ไม่พบคำสั่ง" }, 404);
  } catch (e) { return failure(e); }
}

export async function POST(req: Request, ctx: Ctx) {
  try {
    sameOrigin(req);
    const actor = await actorOrFail();
    const { action } = await ctx.params;
    if (action === "import-preview" || action === "import-apply") {
      const f = await form(req);
      const projectId = text(f.get("projectId"), 80);
      assertProjectAccess(actor, projectId);
      const k = kind(f.get("kind"));
      assertLocalRosterIntake(k);
      const file = f.get("file");
      if (!(file instanceof File) || !/\.xlsx$/i.test(file.name) || file.size < 1 || file.size > MAX_ROSTER_WORKBOOK_BYTES) {
        throw new OpsError(400, "กรุณาเลือกไฟล์ .xlsx ขนาดไม่เกิน 1 MB");
      }
      const parsed = parseRosterWorkbook(Buffer.from(await file.arrayBuffer()), k);
      if (parsed.errors.length) return out({ error: "ไฟล์ยังไม่ผ่านการตรวจ", details: parsed.errors }, 422);
      const request = { kind: k, projectId, rows: parsed.rows, fullRoster: f.get("fullRoster") === "yes",
        contractorScope: optText(f.get("contractorScope")) || undefined };
      if (action === "import-preview") return out(await previewImport(actor, request));
      return out(await applyImport(actor, {
        ...request, fingerprint: text(f.get("fingerprint"), 128),
        archiveIds: f.getAll("archiveIds").map((id) => text(id, 120)),
        archiveReason: optText(f.get("archiveReason"), 500),
      }));
    }
    const b = await json(req);
    if (action === "legacy-preview" || action === "legacy-apply") {
      const projectId = text(b.projectId, 80);
      const batch = await existingAssessmentBatch(actor, projectId, b.part);
      const request = { kind: "CONTRACTOR" as const, projectId, source: "LEGACY" as const, rows: batch.rows };
      if (action === "legacy-preview") {
        const preview = await previewImport(actor, request);
        return out({ ...preview, part: batch.part, parts: batch.count, total: batch.total, sourceVersion: batch.sourceVersion });
      }
      if (batch.sourceVersion !== b.sourceVersion) throw new OpsError(409, "ข้อมูลเดิมเปลี่ยนแล้ว กรุณาตรวจตัวอย่างใหม่");
      return out(await applyImport(actor, { ...request, fingerprint: text(b.fingerprint, 128) }));
    }
    if (action === "transfer-decide") {
      const decision = b.decision;
      if (decision !== "ACCEPT" && decision !== "REJECT" && decision !== "CANCEL") throw new OpsError(400, "คำสั่งใบงานไม่ถูกต้อง");
      return out(await decideTransfer(actor, { transferId: text(b.transferId, 120), decision, reason: optText(b.reason, 500) }));
    }
    if (action === "transfer-group-create") {
      if (!Array.isArray(b.workers) || b.workers.length < 2 || b.workers.length > MAX_TRANSFER_GROUP_SIZE) {
        throw new OpsError(400, `เลือกแรงงานตั้งแต่ 2 ถึง ${MAX_TRANSFER_GROUP_SIZE} คนต่อใบงานกลุ่ม`);
      }
      const workers = b.workers.map((raw) => {
        const entry = object(raw);
        const expectedRevision = optionalRevision(entry.expectedRevision);
        if (expectedRevision === undefined) throw new OpsError(400, "รุ่นรายการไม่ถูกต้อง");
        return { kind: kind(entry.kind), workerId: text(entry.workerId, 120), expectedRevision };
      });
      return out(await createTransferGroup(actor, {
        sourceProjectId: text(b.sourceProjectId, 80), destinationProjectId: text(b.destinationProjectId, 80),
        reason: text(b.reason, 500), workers,
      }), 201);
    }
    const k = kind(b.kind);
    const expectedRevision = optionalRevision(b.expectedRevision);
    if (action === "worker-create") return out(await createWorker(actor, {
      kind: k, projectId: text(b.projectId, 80), code: text(b.code, 64), name: text(b.name),
      position: text(b.position), contractor: optText(b.contractor),
    }), 201);
    const workerId = text(b.workerId, 120);
    if (action === "worker-edit") return out(await editWorker(actor, {
      kind: k, workerId, expectedRevision, name: text(b.name), position: text(b.position), contractor: optText(b.contractor),
    }));
    if (action === "worker-archive") return out(await archiveWorker(actor, {
      kind: k, workerId, expectedRevision, reason: text(b.reason, 500),
    }));
    if (action === "worker-restore") {
      if(expectedRevision===undefined)throw new OpsError(400,"รุ่นรายการไม่ถูกต้อง");
      return out(await restoreWorker(actor,{kind:k,workerId,projectId:text(b.projectId,80),expectedRevision}));
    }
    if (action === "transfer-create") return out(await createTransfer(actor, {
      kind: k, workerId, expectedRevision, destinationProjectId: text(b.destinationProjectId, 80), reason: text(b.reason, 500),
    }), 201);
    if (action === "assessment") {
      const skills: Record<string, 0 | 1 | 2 | null> = {};
      for (const [key,value] of Object.entries(object(b.skills))) {
        if (!/^s\d{2}$/.test(key) || (value !== null && value !== 0 && value !== 1 && value !== 2)) {
          throw new OpsError(400, "ระดับหรือรหัสทักษะไม่ถูกต้อง");
        }
        skills[key] = value;
      }
      return out(await saveAssessment(actor, { kind: k, workerId, expectedRevision, skills, note: optText(b.note, 500) }));
    }
    return out({ error: "ไม่พบคำสั่ง" }, 404);
  } catch (e) { return failure(e); }
}
