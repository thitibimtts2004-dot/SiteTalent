import { test } from "node:test";
import assert from "node:assert/strict";
import type { OpsActor } from "../ops-contract";
import { OpsError } from "../ops-contract";
import { createMemoryOpsStore } from "../ops-db";
import {
  applyImport, archiveWorker, createTransfer, createWorker, decideTransfer, editWorker, getHistory,
  listRoster, listTransfers, previewImport, saveAssessment,
} from "./service";
import type { ImportRequest, WorkerInput } from "./types";

const actor = (id: string, projectIds: string[], role: OpsActor["role"] = "SITE_ADMIN"): OpsActor =>
  ({ id, displayName: id, email: `${id}@example.invalid`, role, projectIds });
const a = actor("alpha", ["A"]), b = actor("beta", ["B"]), noop = actor("gamma", ["C"]);
const org = actor("org", [], "ORG_ADMIN");
const row = (code: string, name = "ชื่อทดสอบ"): WorkerInput => ({ code, name, position: "ช่าง" });
const company = (code: string, projectId = "A") => ({ ...row(code), projectId, kind: "COMPANY" as const });
const hasStatus = (status: number) => (e: unknown) => e instanceof OpsError && e.status === status;
const ref = (id: string) => ({ kind: "COMPANY" as const, workerId: id });

async function seed() {
  const db = createMemoryOpsStore();
  await db.run(async (tx) => {
    for (const id of ["A", "B", "C", "OFF"]) tx.set("projects", id, { id, name: id, active: id !== "OFF" });
  });
  return db;
}

test("normalized code stable, company/contractor separated, site boundaries enforced", async () => {
  const db = await seed();
  const w = await createWorker(a, company("  ａｂ－００１  "), db);
  assert.equal(w.code, "AB-001");
  await assert.rejects(createWorker(b, company("ab-001", "B"), db), hasStatus(409));
  await assert.rejects(createWorker(a, company("other", "B"), db), hasStatus(403));
  await assert.rejects(createWorker(a, { ...row("AB-001"), projectId: "A", kind: "CONTRACTOR" }, db), hasStatus(400));
  await createWorker(a, { ...row("AB-001"), projectId: "A", kind: "CONTRACTOR", contractor: "ทีมทดสอบ" }, db);
  assert.equal((await listRoster(a, { projectId: "A", kind: "COMPANY" }, db)).length, 1);
  assert.equal((await listRoster(a, { projectId: "A", kind: "CONTRACTOR" }, db)).length, 1);
  await assert.rejects(listRoster(a, { projectId: "B", kind: "COMPANY" }, db), hasStatus(403));
  await assert.rejects(getHistory(b, ref(w.id), db), hasStatus(404));
});

test("edits cannot change identity or site; archive requires reason and preserves record and audit", async () => {
  const db = await seed(), w = await createWorker(a, company("EDIT-1"), db);
  const edit = { ...ref(w.id), ...row("FORGED", "ชื่อแก้ไข"), projectId: "B", expectedRevision: w.revision };
  const updated = await editWorker(a, edit, db);
  assert.equal(updated.code, "EDIT-1");
  assert.equal(updated.projectId, "A");
  assert.equal(updated.name, "ชื่อแก้ไข");
  await assert.rejects(editWorker(a, edit, db), hasStatus(409));
  await assert.rejects(archiveWorker(a, { ...ref(w.id), reason: " " }, db), hasStatus(400));
  await archiveWorker(a, { ...ref(w.id), reason: "สิ้นสุดการทำงาน" }, db);
  assert.equal((await listRoster(a, { kind: "COMPANY", projectId: "A" }, db)).length, 0);
  const [archived] = await listRoster(a, { kind: "COMPANY", projectId: "A", includeArchived: true }, db);
  assert.equal(archived.status, "ARCHIVED");
  assert.equal(archived.name, updated.name);
  assert.equal(archived.archiveReason, "สิ้นสุดการทำงาน");
  assert.deepEqual(new Set((await getHistory(a, ref(w.id), db)).map(x => x.action)), new Set(["CREATE", "EDIT", "ARCHIVE"]));
});

test("preview writes nothing; full import adds new, does not overwrite, and archives only confirmed IDs", async () => {
  const db = await seed();
  const keep = await createWorker(a, company("KEEP"), db);
  const miss1 = await createWorker(a, company("MISS-1"), db);
  const miss2 = await createWorker(a, company("MISS-2"), db);
  await createWorker(b, company("ELSEWHERE", "B"), db);
  const req: ImportRequest = { kind: "COMPANY", projectId: "A", fullRoster: true, rows: [row("KEEP", "ไม่ใช้ชื่อที่แนบ"), row("NEW")] };
  const p = await previewImport(a, req, db);
  assert.deepEqual(new Set(p.missing.map(x => x.id)), new Set([miss1.id, miss2.id]));
  assert.equal(p.unchanged.length, 1);
  assert.equal(p.additions.length, 1);
  assert.equal((await listRoster(a, req, db)).length, 3);
  await assert.rejects(applyImport(a, { ...req, fingerprint: p.fingerprint, archiveIds: [keep.id], archiveReason: "ยืนยัน" }, db), hasStatus(400));
  const result = await applyImport(a, { ...req, fingerprint: p.fingerprint, archiveIds: [miss1.id], archiveReason: "ยืนยัน" }, db);
  assert.deepEqual(result, { added: 1, unchanged: 1, archived: 1 });
  const roster = await listRoster(a, { ...req, includeArchived: true }, db);
  assert.equal(roster.find(x => x.id === keep.id)?.name, keep.name);
  assert.equal(roster.find(x => x.id === miss1.id)?.status, "ARCHIVED");
  assert.equal(roster.find(x => x.id === miss2.id)?.status, "ACTIVE");
  assert.equal(roster.find(x => x.code === "NEW")?.status, "ACTIVE");
});

test("duplicate, out-of-site and archived rows block the entire import; stale and additive archives rejected", async () => {
  const db = await seed();
  const a1 = await createWorker(a, company("A-1"), db);
  const a2 = await createWorker(a, company("A-2"), db);
  await createWorker(b, company("B-1", "B"), db);
  await archiveWorker(a, { ...ref(a2.id), reason: "ยืนยัน" }, db);
  const req: ImportRequest = { kind: "COMPANY", projectId: "A", rows: [row("X"), row("ｘ"), row("B-1"), row("A-2"), row("NEW")] };
  const p = await previewImport(a, req, db);
  assert.deepEqual(p.issues.map(x => x.row).sort(), [2, 3, 4]);
  assert.equal(p.canApply, false);
  await assert.rejects(applyImport(a, { ...req, fingerprint: p.fingerprint }, db), hasStatus(400));
  assert.equal((await listRoster(a, req, db)).length, 1);
  const additive = { ...req, rows: [row("NEW")] };
  const pa = await previewImport(a, additive, db);
  assert.deepEqual(pa.missing, []);
  await assert.rejects(applyImport(a, { ...additive, fingerprint: pa.fingerprint, archiveIds: [a1.id], archiveReason: "ยืนยัน" }, db), hasStatus(400));
  const full = { ...additive, fullRoster: true };
  const pf = await previewImport(a, full, db);
  await editWorker(a, { ...ref(a1.id), name: "แก้ไขหลังแสดงตัวอย่าง", position: "ช่าง" }, db);
  await assert.rejects(applyImport(a, { ...full, fingerprint: pf.fingerprint }, db), hasStatus(409));
  assert.equal((await listRoster(a, req, db)).length, 1);
});

test("contractor scope matches names and never sweeps another contractor", async () => {
  const db = await seed();
  for (const contractor of ["ทีม แรก", "ทีม อื่น"]) {
    await createWorker(a, { ...row(contractor === "ทีม แรก" ? "FIRST" : "OTHER"), contractor, kind: "CONTRACTOR", projectId: "A" }, db);
  }
  const req: ImportRequest = { kind: "CONTRACTOR", projectId: "A", fullRoster: true, contractorScope: "ทีม แรก", rows: [{ ...row("NEW"), contractor: "ทีม แรก" }] };
  const p = await previewImport(a, req, db);
  assert.deepEqual(p.missing.map(x => x.code), ["FIRST"]);
  const wrong = await previewImport(a, { ...req, rows: [{ ...row("NEW"), contractor: "ทีม อื่น" }] }, db);
  assert.equal(wrong.canApply, false);
});

test("pending transfer retains source, destination-only receipt is atomic under concurrent actions", async () => {
  const db = await seed(), w = await createWorker(a, company("MOVE"), db);
  await assert.rejects(createTransfer(a, { ...ref(w.id), destinationProjectId: "A", reason: "ย้าย" }, db), hasStatus(400));
  await assert.rejects(createTransfer(a, { ...ref(w.id), destinationProjectId: "OFF", reason: "ย้าย" }, db), hasStatus(404));
  const intents = await Promise.allSettled([1, 2].map(() => createTransfer(a, { ...ref(w.id), destinationProjectId: "B", reason: "ย้ายทีม" }, db)));
  const success = intents.filter(r => r.status === "fulfilled");
  assert.equal(success.length, 1);
  const [{ value: t }] = success;
  assert.equal(t.status, "PENDING_RECEIPT");
  assert.equal((await listRoster(a, { kind: "COMPANY", projectId: "A" }, db))[0].pendingTransferId, t.id);
  assert.equal((await listRoster(b, { kind: "COMPANY", projectId: "B" }, db)).length, 0);
  assert.deepEqual((await listTransfers(b, {}, db)).map(x => x.id), [t.id]);
  assert.deepEqual(await listTransfers(noop, {}, db), []);
  await assert.rejects(archiveWorker(a, { ...ref(w.id), reason: "ติดใบงาน" }, db), hasStatus(409));
  await assert.rejects(decideTransfer(a, { transferId: t.id, decision: "ACCEPT" }, db), hasStatus(403));
  const accepts = await Promise.allSettled([1, 2].map(() => decideTransfer(b, { transferId: t.id, decision: "ACCEPT" }, db)));
  assert.equal(accepts.filter(r => r.status === "fulfilled").length, 1);
  assert.equal((await listRoster(a, { kind: "COMPANY", projectId: "A" }, db)).length, 0);
  const [moved] = await listRoster(b, { kind: "COMPANY", projectId: "B" }, db);
  assert.equal(moved.id, w.id);
  assert.equal(moved.pendingTransferId, null);
  assert.equal((await listTransfers(a, {}, db))[0].status, "ACCEPTED");
  assert.deepEqual((await getHistory(b, ref(w.id), db)).map(x => x.action), ["TRANSFER_RECEIVE"]);
  assert.equal((await getHistory(org, ref(w.id), db)).length, 4);
});

test("source cancel / destination reject release worker without changing site", async () => {
  const db = await seed(), w = await createWorker(a, company("RETURN"), db);
  const input = { ...ref(w.id), destinationProjectId: "B", reason: "ขอโอน" };
  const t1 = await createTransfer(a, input, db);
  await assert.rejects(decideTransfer(b, { transferId: t1.id, decision: "CANCEL", reason: "ไม่ถูกสิทธิ์" }, db), hasStatus(403));
  await decideTransfer(a, { transferId: t1.id, decision: "CANCEL", reason: "ยกเลิกต้นทาง" }, db);
  const t2 = await createTransfer(a, input, db);
  await assert.rejects(decideTransfer(b, { transferId: t2.id, decision: "REJECT" }, db), hasStatus(400));
  await decideTransfer(b, { transferId: t2.id, decision: "REJECT", reason: "ไม่รับ" }, db);
  const [record] = await listRoster(a, { kind: "COMPANY", projectId: "A" }, db);
  assert.equal(record.pendingTransferId, null);
  assert.equal(record.projectId, "A");
});

test("assessment separates zero from unassessed, preserves current/history and rejects bad fields", async () => {
  const db = await seed(), w = await createWorker(a, company("SKILL"), db);
  assert.equal(w.skills.s01, null);
  await assert.rejects(saveAssessment(b, { ...ref(w.id), skills: { s01: 2 } }, db), hasStatus(404));
  await assert.rejects(saveAssessment(a, { ...ref(w.id), skills: { fake: 2 } }, db), hasStatus(400));
  const v1 = await saveAssessment(a, { ...ref(w.id), skills: { s01: 0, s02: 2 } }, db);
  assert.equal(v1.skills.s01, 0);
  assert.equal(v1.skills.s03, null);
  const v2 = await saveAssessment(a, { ...ref(w.id), skills: { s02: 1 }, expectedRevision: v1.revision, note: "ประเมินซ้ำ" }, db);
  assert.equal(v2.skills.s01, 0);
  assert.equal(v2.skills.s02, 1);
  assert.equal(v2.assessedBy, a.id);
  const assessments = (await getHistory(a, ref(w.id), db)).filter(x => x.action === "ASSESS");
  assert.equal(assessments.length, 2);
  assert.equal(assessments.find(x => x.details.note === "ประเมินซ้ำ")?.actorId, a.id);
});

test("trusted additive legacy import preserves assessment without enabling workbook score writes", async () => {
  const db = await seed();
  const req: ImportRequest = { kind: "CONTRACTOR", projectId: "A", rows: [{ ...row("LEGACY"), contractor: "ทีมทดสอบ", skills: { s01: 2, s02: 0 } }] };
  assert.equal((await previewImport(a, req, db)).canApply, false);
  const migration = { ...req, source: "LEGACY" as const };
  await assert.rejects(previewImport(a, { ...migration, fullRoster: true }, db), hasStatus(400));
  const preview = await previewImport(a, migration, db);
  await applyImport(a, { ...migration, fingerprint: preview.fingerprint }, db);
  const [w] = await listRoster(a, migration, db);
  assert.equal(w.skills.s01, 2);
  assert.equal(w.skills.s02, 0);
  assert.equal(w.skills.s03, null);
});
