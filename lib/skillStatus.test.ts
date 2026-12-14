import assert from "node:assert/strict";
import { test } from "node:test";
import { compactSkillAt, decodeWorkbookSkill, skillStatusLabel } from "./skillStatus";

test("explicit 0 is an assessed result and missing is waiting", () => {
  assert.equal(skillStatusLabel(0), "0 · ทำไม่ได้");
  assert.equal(skillStatusLabel(null), "รอประเมิน");
  assert.equal(skillStatusLabel(undefined), "รอประเมิน");
  assert.equal(compactSkillAt("0-2", 0), 0);
  assert.equal(compactSkillAt("0-2", 1), null);
  assert.equal(compactSkillAt("0-2", 2), 2);
  assert.equal(compactSkillAt("0-2", 3), null);
  assert.equal(compactSkillAt(undefined, 0), null);
});

test("future legacy workbook normalization does not turn empty cells into zero", () => {
  for (const value of [undefined, null, "", "   "]) {
    assert.deepEqual(decodeWorkbookSkill(value), { level: null, valid: true });
  }
  for (const value of [0, "0", " 0 "]) {
    assert.deepEqual(decodeWorkbookSkill(value), { level: 0, valid: true });
  }
  for (const value of ["0.5", "0 extra", false, 3]) {
    assert.deepEqual(decodeWorkbookSkill(value), { level: null, valid: false });
  }
});
