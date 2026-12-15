import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { decideProposal, issueAccess, listPending, proposeAdminPhoto, readPortrait, submitGuest } from "../assessment/service";
import { OpsError, type OpsActor } from "../ops-contract";
import { createMemoryOpsStore } from "../ops-db";
import { archiveWorker, createTransfer, createTransferGroup, createWorker, decideTransfer, getHistory, listRoster, listTransfers, saveAssessment } from "./service";
import { MAX_TRANSFER_GROUP_SIZE, type CreateTransferGroupRequest, type Worker } from "./types";

const site = (id: string): OpsActor => ({
  id, email: id + "@example.invalid", displayName: id, role: "SITE_ADMIN", projectIds: [id],
});
const a = site("A"), b = site("B"), c = site("C");
const org: OpsActor = { ...site("root"), role: "ORG_ADMIN" };
const status = (n: number) => (e: unknown) => e instanceof OpsError && e.status === n;
const ref = (w: Worker) => ({ kind: w.kind, workerId: w.id, expectedRevision: w.revision });
const roster = (project: OpsActor, kind: Worker["kind"], db: ReturnType<typeof createMemoryOpsStore>) =>
  listRoster(project, { projectId: project.id, kind }, db);
async function fixture() {
  const db = createMemoryOpsStore();
  await db.run(async tx => {
    for (const id of ["A", "B", "C", "OFF"]) tx.set("projects", id, { id, name: id, active: id !== "OFF" });
  });
  const row = { code: "QA-GROUP-1", name: "Synthetic worker", position: "Synthetic role", projectId: "A" };
  const company = await createWorker(a, { ...row, kind: "COMPANY" }, db);
  // Same normalized code across the independent registries must not collide.
  const contractor = await createWorker(a, { ...row, kind: "CONTRACTOR", contractor: "Synthetic contractor" }, db);
  assert.equal(company.id, contractor.id);
  const request = (workers = [company, contractor]): CreateTransferGroupRequest => ({
    sourceProjectId: "A", destinationProjectId: "B", reason: "Synthetic group transfer", workers: workers.map(ref),
  });
  return { db, company, contractor, request };
}

test("one mixed-kind job preserves site, skills, photos and per-worker audit; concurrent retries move once", async () => {
  const { db, company, contractor, request } = await fixture();
  const scored = await saveAssessment(a, { ...ref(company), skills: { s01: 0, s02: 2 } }, db);
  const img = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#5588bb" } }).jpeg().toBuffer();
  await proposeAdminPhoto(a, ref(contractor), img, db);
  const [photo] = await listPending(a, "A", "PHOTO", db);
  await decideProposal(a, { ...photo, decision: "APPROVE" }, db);
  const [withPhoto] = await roster(a, "CONTRACTOR", db);
  const originalPortrait = await readPortrait(a, ref(withPhoto), db);
  const attempts = await Promise.allSettled([1, 2].map(() => createTransferGroup(a, request([scored, withPhoto]), db)));
  const [success, ...others] = attempts.filter(x => x.status === "fulfilled");
  assert.ok(success);
  assert.equal(others.length, 0);
  const order = success.value;
  assert.equal(order.status, "PENDING_RECEIPT");
  assert.equal(await db.get("workforceTransfers", order.id), null); // R6 cannot decide a group or see it.
  assert.deepEqual(await db.get("workforceTransferGroups", order.id), order);
  assert.deepEqual(order.members?.map(m => m.kind), ["COMPANY", "CONTRACTOR"]);
  assert.equal((await roster(a, "COMPANY", db))[0].pendingTransferId, order.id);
  assert.equal((await roster(a, "CONTRACTOR", db))[0].pendingTransferId, order.id);
  assert.deepEqual(await roster(b, "COMPANY", db), []);
  assert.deepEqual(await roster(b, "CONTRACTOR", db), []);
  for (const actor of [a, b, org]) assert.deepEqual((await listTransfers(actor, {}, db)).map(t => t.id), [order.id]);
  assert.deepEqual(await listTransfers(c, {}, db), []);
  await assert.rejects(listTransfers(c, { projectId: "B" }, db), status(403));
  await assert.rejects(decideTransfer(c, { transferId: order.id, decision: "ACCEPT" }, db), status(404));
  await assert.rejects(decideTransfer(a, { transferId: order.id, decision: "ACCEPT" }, db), status(403));
  await assert.rejects(decideTransfer(b, { transferId: order.id, decision: "CANCEL", reason: "Blocked role" }, db), status(403));
  await assert.rejects(archiveWorker(a, { kind: company.kind, workerId: company.id, reason: "Pending" }, db), status(409));
  await assert.rejects(readPortrait(b, ref(withPhoto), db), status(404));
  const decisions = await Promise.allSettled([1, 2].map(() => decideTransfer(b, { transferId: order.id, decision: "ACCEPT" }, db)));
  assert.equal(decisions.filter(r => r.status === "fulfilled").length, 1);
  assert.equal((await listTransfers(b, {}, db))[0].status, "ACCEPTED");
  assert.equal(await db.get("workforceTransfers", order.id), null);
  assert.equal((await db.get<typeof order>("workforceTransferGroups", order.id))?.status, "ACCEPTED");
  assert.deepEqual(await roster(a, "COMPANY", db), []);
  assert.deepEqual(await roster(a, "CONTRACTOR", db), []);
  const atB = [(await roster(b, "COMPANY", db))[0], (await roster(b, "CONTRACTOR", db))[0]];
  for (const w of atB) {
    assert.equal(w.id, company.id);
    assert.equal(w.assignmentGeneration, 1);
    assert.equal(w.pendingTransferId, null);
    assert.deepEqual((await getHistory(b, ref(w), db)).map(x => x.action), ["TRANSFER_RECEIVE"]);
    const events = (await getHistory(org, ref(w), db)).filter(x => x.details.transferId === order.id);
    assert.deepEqual(new Set(events.map(x => x.action)), new Set(["TRANSFER_REQUEST", "TRANSFER_ACCEPT", "TRANSFER_RECEIVE"]));
    assert.equal(events.length, 3);
    assert.ok(events.every(x => x.details.groupSize === 2));
  }
  assert.deepEqual(atB[0].skills, scored.skills);
  assert.equal(atB[0].skills.s01, 0);
  assert.equal(atB[0].skills.s03, null);
  assert.deepEqual(await readPortrait(b, ref(withPhoto), db), originalPortrait);
  await assert.rejects(readPortrait(a, ref(withPhoto), db), status(404));
});

test("duplicates, wrong source, invalid state, over-limit and stale revisions leave the full group unchanged", async () => {
  const { db, company, contractor, request } = await fixture();
  const desired = request();
  const elsewhere = await createWorker(b, { code: "QA-B", name: "Synthetic B", position: "Synthetic job", projectId: "B", kind: "COMPANY" }, db);
  await assert.rejects(createTransferGroup(a, request([company]), db), status(400));
  await assert.rejects(createTransferGroup(a, request(Array.from({length: MAX_TRANSFER_GROUP_SIZE + 1}, () => company)), db), status(400));
  await assert.rejects(createTransferGroup(a, request([company, company]), db), status(400));
  await assert.rejects(createTransferGroup(a, { ...desired, sourceProjectId: "B" }, db), status(403));
  await assert.rejects(createTransferGroup(a, { ...desired, destinationProjectId: "A" }, db), status(400));
  await assert.rejects(createTransferGroup(a, { ...desired, destinationProjectId: "OFF" }, db), status(404));
  await assert.rejects(createTransferGroup(org, request([company, elsewhere]), db), status(404));
  await assert.rejects(createTransferGroup(a, request([company, { ...contractor, revision: contractor.revision + 1 }]), db), status(409));
  assert.deepEqual(await listTransfers(org, {}, db), []);
  assert.equal((await roster(a, "COMPANY", db))[0].revision, company.revision);
  const existing = await createTransfer(a, { ...ref(contractor), destinationProjectId: "B", reason: "Separate single order" }, db);
  assert.equal(existing.members, undefined);
  assert.deepEqual(await db.get("workforceTransfers", existing.id), existing);
  assert.equal(await db.get("workforceTransferGroups", existing.id), null);
  const [pending] = await roster(a, "CONTRACTOR", db);
  await assert.rejects(createTransferGroup(a, request([company, pending]), db), status(409));
  assert.deepEqual(await listTransfers(org, {}, db), [existing]);
  assert.equal((await roster(a, "COMPANY", db))[0].pendingTransferId, null);
});

test("any pending proposal blocks a group; rejected/cancelled group releases every member at source", async () => {
  const { db, company, contractor, request } = await fixture();
  const img = await sharp({ create: { width: 200, height: 200, channels: 3, background: "#8899aa" } }).jpeg().toBuffer();
  await proposeAdminPhoto(a, ref(contractor), img, db);
  await assert.rejects(createTransferGroup(a, request(), db), status(409));
  const [photo] = await listPending(a, "A", "PHOTO", db);
  await decideProposal(a, { ...photo, decision: "REJECT" }, db);
  const { accessCode } = await issueAccess(a, ref(company), db);
  await submitGuest({ kind: company.kind, code: company.code, accessCode }, { skills: { s01: 0 } }, db);
  const [score] = await listPending(a, "A", "SKILLS", db);
  await assert.rejects(createTransferGroup(a, request(), db), status(409));
  assert.deepEqual(await listTransfers(org, {}, db), []);
  await decideProposal(a, { ...score, decision: "REJECT" }, db);
  for (const [decision, actor, result] of [["REJECT", b, "REJECTED"], ["CANCEL", a, "CANCELLED"]] as const) {
    const workers = [(await roster(a, "COMPANY", db))[0], (await roster(a, "CONTRACTOR", db))[0]];
    const order = await createTransferGroup(a, request(workers), db);
    await assert.rejects(decideTransfer(actor, { transferId: order.id, decision }, db), status(400));
    const resolved = await decideTransfer(actor, { transferId: order.id, decision, reason: "Synthetic decline" }, db);
    assert.equal(resolved.status, result);
    for (const kind of ["COMPANY", "CONTRACTOR"] as const) {
      const [w] = await roster(a, kind, db);
      assert.equal(w.pendingTransferId, null);
      assert.equal(w.assignmentGeneration, undefined);
      assert.deepEqual(await roster(b, kind, db), []);
      const events = (await getHistory(a, ref(w), db)).filter(x => x.details.transferId === order.id);
      assert.equal(events.length, 2);
      assert.ok(events.some(x => x.action === `TRANSFER_${decision}`));
    }
  }
});

test("inactive destination or inconsistent member aborts the entire decision", async () => {
  const { db, company, contractor, request } = await fixture();
  const order = await createTransferGroup(a, request(), db);
  await db.run(async tx => tx.set("projects", "B", { id: "B", name: "B", active: false }));
  await assert.rejects(decideTransfer(b, { transferId: order.id, decision: "ACCEPT" }, db), status(404));
  await db.run(async tx => {
    const w = await tx.get<Worker>("contractorWorkforce", contractor.id);
    tx.set("contractorWorkforce", contractor.id, { ...w!, pendingTransferId: null });
    tx.set("projects", "B", { id: "B", name: "B", active: true });
  });
  await assert.rejects(decideTransfer(b, { transferId: order.id, decision: "ACCEPT" }, db), status(409));
  assert.equal((await listTransfers(b, {}, db))[0].status, "PENDING_RECEIPT");
  assert.equal((await roster(a, "COMPANY", db))[0].pendingTransferId, order.id);
  assert.equal((await roster(b, "COMPANY", db)).length, 0);
  assert.equal((await getHistory(org, ref(company), db)).filter(x => x.details.transferId === order.id).length, 1);
});

test("a maximum-size 30-person group commits as one bounded order and leaves unselected or archived workers untouched", async () => {
  const { db, request } = await fixture();
  const people = await Promise.all(Array.from({ length: MAX_TRANSFER_GROUP_SIZE }, (_, i) => createWorker(a, {
    kind: "COMPANY", code: `MAX-GROUP-${i}`, name: "Synthetic max roster", position: "Synthetic work", projectId: "A",
  }, db)));
  const firstArchived = await createWorker(a, { kind: "COMPANY", code: "QA-ARCHIVED", name: "Synthetic archived", position: "Synthetic work", projectId: "A" }, db);
  const archived = await archiveWorker(a, { ...ref(firstArchived), reason: "Synthetic archive" }, db);
  await assert.rejects(createTransferGroup(a, request([people[0], archived]), db), status(409));
  const t = await createTransferGroup(a, request(people), db);
  assert.equal(t.members?.length, MAX_TRANSFER_GROUP_SIZE);
  assert.equal((await listTransfers(org, {}, db)).length, 1);
  await decideTransfer(b, { transferId: t.id, decision: "ACCEPT" }, db);
  assert.equal((await roster(b, "COMPANY", db)).length, MAX_TRANSFER_GROUP_SIZE);
  const remaining = await listRoster(a, { projectId: "A", kind: "COMPANY", includeArchived: true }, db);
  assert.equal(remaining.length, 2);
  assert.equal(remaining.find(w => w.id === archived.id)?.status, "ARCHIVED");
  assert.ok(remaining.every(w => w.pendingTransferId === null));
});
