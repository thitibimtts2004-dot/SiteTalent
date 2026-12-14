import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {
  makeRosterTemplate, parseRosterWorkbook, normalizeRosterCode,
  MAX_ROSTER_WORKBOOK_BYTES, MAX_ROSTER_WORKBOOK_ROWS,
  type WorkbookKind,
} from "./workforce-xlsx";

const dataSheet = { COMPANY: "รายชื่อบริษัท", CONTRACTOR: "รายชื่อผู้รับเหมา" } as const;
const validCompany = ["0007", "คนทดสอบ หนึ่ง", "ช่าง"];
const validContractor = [...validCompany, "ผู้รับเหมาทดสอบ"];
function fixture(kind: WorkbookKind, values: ((string | number | null)[])[], mutate?: (ws: XLSX.WorkSheet, wb: XLSX.WorkBook) => void, bookType: XLSX.BookType = "xlsx"): Buffer {
  const wb = XLSX.read(makeRosterTemplate(kind), { type: "buffer" });
  const ws = wb.Sheets[dataSheet[kind]];
  XLSX.utils.sheet_add_aoa(ws, values, { origin: "A2" });
  mutate?.(ws, wb);
  return XLSX.write(wb, { type: "buffer", bookType, compression: true }) as Buffer;
}

test("blank template has only headings and instructions, and cannot imply archive-all", () => {
  for (const kind of ["COMPANY", "CONTRACTOR"] as const) {
    const template = makeRosterTemplate(kind);
    const wb = XLSX.read(template, { type: "buffer", cellNF: true });
    const ws = wb.Sheets[dataSheet[kind]];
    assert.equal(ws.A2?.z, "@");
    assert.deepEqual(wb.SheetNames, [dataSheet[kind], "คำแนะนำ"]);
    const result = parseRosterWorkbook(template, kind);
    assert.deepEqual(result.rows, []);
    assert.match(result.errors[0], /ไม่พบรายชื่อ/);
  }
});

test("company import preserves leading zeros and skips blank rows", () => {
  const result = parseRosterWorkbook(fixture("COMPANY", [validCompany, [], ["  qa-9 ", "ทดสอบ สอง", "ช่างไฟ"]]), "COMPANY");
  assert.deepEqual(result, { rows: [
    { code: "0007", name: "คนทดสอบ หนึ่ง", position: "ช่าง" },
    { code: "QA-9", name: "ทดสอบ สอง", position: "ช่างไฟ" },
  ], errors: [] });
});

test("valid contractor includes name; wrong kind cannot be imported", () => {
  const file = fixture("CONTRACTOR", [validContractor]);
  assert.equal(parseRosterWorkbook(file, "CONTRACTOR").rows[0]?.contractor, "ผู้รับเหมาทดสอบ");
  assert.deepEqual(parseRosterWorkbook(file, "COMPANY").rows, []);
  assert.match(parseRosterWorkbook(file, "COMPANY").errors[0], /เทมเพลตแรงงานบริษัท/);
});

test("any invalid row blocks the whole upload", () => {
  const { rows, errors } = parseRosterWorkbook(fixture("CONTRACTOR", [validContractor, [7, "คนทดสอบ", null, null]]), "CONTRACTOR");
  assert.deepEqual(rows, []);
  assert.equal(errors.length, 3);
  assert.match(errors[0], /เลขศูนย์นำหน้า/);
});

test("NFKC, whitespace and case normalize to one code", () => {
  assert.equal(normalizeRosterCode("  ａｂ-００１  "), "AB-001");
  const result = parseRosterWorkbook(fixture("COMPANY", [["  ａｂ-００１  ", "หนึ่ง", "ช่าง"], ["AB-001", "สอง", "ช่าง"]]), "COMPANY");
  assert.deepEqual(result.rows, []);
  assert.match(result.errors[0], /ซ้ำกับแถว 2/);
});

test("formula, error value and hyperlink cells are rejected", () => {
  for (const cell of [
    { t: "s", v: "", f: "1+1" },
    { t: "e", v: 7 },
    { t: "s", v: "ชื่อ", l: { Target: "https://example.com" } },
  ] as const) {
    const input = fixture("COMPANY", [validCompany], ws => { ws.B2 = cell; });
    const result = parseRosterWorkbook(input, "COMPANY");
    assert.deepEqual(result.rows, []);
    assert.match(result.errors[0], /สูตร|ลิงก์ภายนอก/);
  }
});

test("input rejects extra/changed columns, macro-enabled files and unrecognized sheets", () => {
  assert.match(parseRosterWorkbook(fixture("COMPANY", [[...validCompany, "เกิน"]]), "COMPANY").errors[0], /นอกคอลัมน์/);
  assert.match(parseRosterWorkbook(fixture("COMPANY", [validCompany], ws => { ws.A1.v = "code"; }), "COMPANY").errors[0], /หัวคอลัมน์/);
  assert.match(parseRosterWorkbook(fixture("COMPANY", [validCompany], (_, wb) => {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["ก"]]), "อีกรายการ");
  }), "COMPANY").errors[0], /เพิ่มชีตอื่น/);
  assert.ok(parseRosterWorkbook(fixture("COMPANY", [validCompany], undefined, "xlsm"), "COMPANY").errors.length);
});

test("150 rows maximum, 1 MiB cap, rejects malformed files", () => {
  const rows = Array.from({ length: MAX_ROSTER_WORKBOOK_ROWS }, (_, i) => [String(i).padStart(4, "0"), "คนทดสอบ", "ช่าง"]);
  assert.equal(parseRosterWorkbook(fixture("COMPANY", rows), "COMPANY").rows.length, MAX_ROSTER_WORKBOOK_ROWS);
  assert.match(parseRosterWorkbook(fixture("COMPANY", [...rows, ["X", "คน", "ช่าง"]]), "COMPANY").errors[0], /ไม่เกิน 150/);
  assert.match(parseRosterWorkbook(Buffer.alloc(MAX_ROSTER_WORKBOOK_BYTES + 1), "COMPANY").errors[0], /1 MiB/);
  assert.ok(parseRosterWorkbook(Buffer.from("not excel"), "COMPANY").errors.length);
});
