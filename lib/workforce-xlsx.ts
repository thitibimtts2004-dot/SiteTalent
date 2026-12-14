import { inflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";

export type WorkbookKind = "COMPANY" | "CONTRACTOR";
export type RosterInputRow = { code: string; name: string; position: string; contractor?: string };

export const MAX_ROSTER_WORKBOOK_BYTES = 1_048_576;
export const MAX_ROSTER_WORKBOOK_ROWS = 150;
const MAX_XML_BYTES = 8 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 96;
const NOTES = "คำแนะนำ";
const SHEET = { COMPANY: "รายชื่อบริษัท", CONTRACTOR: "รายชื่อผู้รับเหมา" } as const;
const LABEL = { COMPANY: "แรงงานบริษัท", CONTRACTOR: "แรงงานผู้รับเหมา" } as const;
const columns = (kind: WorkbookKind): string[] =>
  kind === "COMPANY" ? ["รหัสแรงงาน", "ชื่อ-นามสกุล", "ตำแหน่ง"] : ["รหัสแรงงาน", "ชื่อ-นามสกุล", "ตำแหน่ง", "ผู้รับเหมา"];
export const normalizeRosterCode = (value: string): string => value.normalize("NFKC").trim().toUpperCase();

export function makeRosterTemplate(kind: WorkbookKind): Buffer {
  const book = XLSX.utils.book_new();
  const data = XLSX.utils.aoa_to_sheet([columns(kind)]);
  data["!cols"] = [{ wch: 22 }, { wch: 38 }, { wch: 28 }, { wch: 33 }].slice(0, columns(kind).length);
  for (let row = 2; row <= MAX_ROSTER_WORKBOOK_ROWS + 1; row++) {
    // Reserve editable, text-formatted cells so Excel retains a code such as 0007.
    data[`A${row}`] = { t: "s", v: "", z: "@" };
  }
  data["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: MAX_ROSTER_WORKBOOK_ROWS, c: columns(kind).length - 1 },
  });
  const notes = XLSX.utils.aoa_to_sheet([
    [`SiteTalent: เทมเพลต${LABEL[kind]}`],
    [`กรอกเฉพาะชีต “${SHEET[kind]}” โดยไม่แก้ชื่อชีตและหัวคอลัมน์`],
    ["เลือกโครงการก่อสร้างบนหน้าจอนำเข้า ไม่ต้องกรอกชื่อโครงการใน Excel"],
    ["กรอกรหัสแรงงานเป็นข้อความ เช่น 0007 เพื่อเก็บเลขศูนย์นำหน้า รหัสซ้ำใช้ไม่ได้"],
    ["กรอกชื่อ-นามสกุลและตำแหน่งให้ครบทุกแถวที่ใช้งาน"],
    ...(kind === "CONTRACTOR" ? [["ต้องกรอกชื่อผู้รับเหมาทุกแถว"]] : []),
    [`ใส่ข้อมูลได้ไม่เกิน ${MAX_ROSTER_WORKBOOK_ROWS} รายต่อไฟล์ และไม่ใช้สูตร`],
    ["ถ้าอัปโหลดไม่ครบทั้งไซต์และประเภทนี้ ให้เลือกโหมดเพิ่มอย่างเดียว"],
    ["ระบบจะแสดงตัวอย่างก่อนบันทึก รายชื่อที่หายไปจะไม่ถูกนำออกโดยอัตโนมัติ"],
  ]);
  notes["!cols"] = [{ wch: 100 }];
  XLSX.utils.book_append_sheet(book, data, SHEET[kind]);
  XLSX.utils.book_append_sheet(book, notes, NOTES);
  return XLSX.write(book, { bookType: "xlsx", type: "buffer", compression: true }) as Buffer;
}

/** Validate the envelope before passing XML to the workbook parser. Limits apply to real inflation. */
function validatePackage(bytes: Buffer): boolean {
  try {
    if (bytes.length < 22) return false;
    let end = bytes.length - 22;
    const earliest = Math.max(0, bytes.length - 65_557);
    while (end >= earliest && (bytes.readUInt32LE(end) !== 0x06054b50 || end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length)) end--;
    if (end < earliest || bytes.readUInt16LE(end + 4) !== 0 || bytes.readUInt16LE(end + 6) !== 0) return false;
    const count = bytes.readUInt16LE(end + 10);
    const start = bytes.readUInt32LE(end + 16);
    if (count < 3 || count > MAX_ARCHIVE_ENTRIES || count !== bytes.readUInt16LE(end + 8) || start + bytes.readUInt32LE(end + 12) !== end) return false;
    let at = start;
    let total = 0;
    const names = new Set<string>();
    const ranges: [number, number][] = [];
    let validContentTypes = false;
    for (let i = 0; i < count; i++) {
      if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50) return false;
      const flags = bytes.readUInt16LE(at + 8);
      const method = bytes.readUInt16LE(at + 10);
      const packed = bytes.readUInt32LE(at + 20);
      const unpacked = bytes.readUInt32LE(at + 24);
      const n = bytes.readUInt16LE(at + 28);
      const next = at + 46 + n + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
      const offset = bytes.readUInt32LE(at + 42);
      if ((flags & 1) || (method !== 0 && method !== 8) || !n || next > end || offset + 30 > start) return false;
      const name = bytes.toString("utf8", at + 46, at + 46 + n);
      const canonical = name.toLowerCase();
      if (!/^[a-z0-9_.\[\]/-]+$/i.test(name) || name.startsWith("/") ||
          name.split("/").some(s => s === "..") || names.has(canonical) ||
          /vbaproject|macrosheet|externallink|embeddings|activex/i.test(name)) return false;
      names.add(canonical);
      if (bytes.readUInt32LE(offset) !== 0x04034b50 || bytes.readUInt16LE(offset + 6) !== flags ||
          bytes.readUInt16LE(offset + 8) !== method || bytes.readUInt16LE(offset + 26) !== n ||
          bytes.toString("utf8", offset + 30, offset + 30 + n) !== name) return false;
      const body = offset + 30 + n + bytes.readUInt16LE(offset + 28);
      if (body + packed > start || ranges.some(([a,b]) => offset < b && body + packed > a) ||
          (!(flags & 8) && (bytes.readUInt32LE(offset + 18) !== packed || bytes.readUInt32LE(offset + 22) !== unpacked))) return false;
      ranges.push([offset, body + packed]);
      if ((total += unpacked) > MAX_XML_BYTES) return false;
      const input = bytes.subarray(body, body + packed);
      const payload = method === 0 ? input : inflateRawSync(input, { maxOutputLength: Math.max(1, unpacked) });
      if (payload.length !== unpacked) return false;
      if (canonical.endsWith(".xml") || canonical.endsWith(".rels")) {
        const xml = payload.toString("utf8").replace(/\u0000/g, "");
        if (/<!\s*(?:DOCTYPE|ENTITY)\b|application\/vnd\.ms-excel\.(?:macroenabled|sheet\.macroenabled)|application\/vnd\.ms-office\.vbaproject/i.test(xml)) return false;
        if (canonical === "[content_types].xml") validContentTypes = xml.includes("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml");
      }
      at = next;
    }
    return at === end && validContentTypes && names.has("xl/workbook.xml");
  } catch {
    return false;
  }
}

type Row = Map<number, XLSX.CellObject>;
const isBlank = (c?: XLSX.CellObject): boolean =>
  c == null || (c.f == null && c.F == null && c.t !== "e" && (c.v == null || (typeof c.v === "string" && c.v.trim() === "")));
const invalidText = /[\p{Cc}\p{Cf}]/u;
const badValue = (c: XLSX.CellObject): boolean => c.f != null || c.F != null || c.t === "e" || c.l != null;

export function parseRosterWorkbook(bytes: Buffer, kind: WorkbookKind): { rows: RosterInputRow[]; errors: string[] } {
  const fail = (message: string) => ({ rows: [], errors: [message] });
  if (!Buffer.isBuffer(bytes) || !bytes.length) return fail("ไม่พบไฟล์ Excel");
  if (bytes.length > MAX_ROSTER_WORKBOOK_BYTES) return fail("ไฟล์ต้องมีขนาดไม่เกิน 1 MiB");
  if (!validatePackage(bytes)) return fail("ไฟล์ไม่ใช่ .xlsx ที่รองรับ หรือมีมาโคร ลิงก์ภายนอก หรือส่วนประกอบที่ไม่รองรับ");
  try {
    const book = XLSX.read(bytes, { type: "buffer", cellFormula: true, bookVBA: true, cellDates: false, cellHTML: false });
    if (book.vbaraw || !book.SheetNames.includes(SHEET[kind]) ||
        book.SheetNames.some(s => s !== SHEET[kind] && s !== NOTES)) {
      return fail(`ใช้เทมเพลต${LABEL[kind]} และอย่าเปลี่ยนชื่อชีตหรือเพิ่มชีตอื่น`);
    }
    const sheet = book.Sheets[SHEET[kind]];
    if (!sheet || (sheet["!type"] != null && sheet["!type"] !== "sheet")) return fail("ไม่พบชีตรายชื่อที่รองรับ");
    const required = columns(kind);
    const rowsByNum = new Map<number, Row>();
    for (const [address, value] of Object.entries(sheet)) {
      if (!/^[A-Z]+[1-9][0-9]*$/.test(address)) continue;
      const cell = value as XLSX.CellObject;
      if (badValue(cell)) return fail(`ช่อง ${address}: ต้องเป็นค่าข้อความ ไม่ใช้สูตร ลิงก์ หรือค่า Excel ที่ผิดพลาด`);
      if (isBlank(cell)) continue;
      const { r, c } = XLSX.utils.decode_cell(address);
      if (c >= required.length) return fail(`ช่อง ${address}: มีข้อมูลนอกคอลัมน์ของเทมเพลต`);
      if (r > MAX_ROSTER_WORKBOOK_ROWS) return fail(`กรอกได้เฉพาะแถว 2–${MAX_ROSTER_WORKBOOK_ROWS + 1} (ไม่เกิน ${MAX_ROSTER_WORKBOOK_ROWS} ราย)`);
      const row = rowsByNum.get(r) ?? new Map();
      row.set(c, cell);
      rowsByNum.set(r, row);
    }
    const headers = rowsByNum.get(0);
    if (!required.every((header, i) => headers?.get(i)?.v === header)) return fail("หัวคอลัมน์ไม่ตรงกับเทมเพลต กรุณาดาวน์โหลดเทมเพลตใหม่");
    if (rowsByNum.size === 1) return fail("ไม่พบรายชื่อในไฟล์ จึงยังไม่สามารถนำเข้าหรือนำรายชื่อออกได้");
    const rows: RosterInputRow[] = [];
    const errors: string[] = [];
    const seen = new Map<string, number>();
    for (const [r, values] of [...rowsByNum].sort(([a], [b]) => a - b)) {
      if (r === 0) continue;
      const entries = required.map((header, i) => {
        const value = values.get(i)?.v;
        if (typeof value !== "string" || !value.trim() || invalidText.test(value)) {
          const suffix = i === 0 ? " (ตั้งคอลัมน์เป็นข้อความเพื่อเก็บเลขศูนย์นำหน้า)" : "";
          errors.push(`แถว ${r + 1}: ${header}ต้องเป็นข้อความและห้ามเว้นว่าง${suffix}`);
          return "";
        }
        const sv = i === 0 ? normalizeRosterCode(value) : value.trim();
        if (sv.length > (i === 0 ? 64 : 160)) {
          errors.push(`แถว ${r + 1}: ${header}ยาวเกินกำหนด (${i === 0 ? 64 : 160} ตัวอักษร)`);
          return "";
        }
        return sv;
      });
      const [code, name, position, contractor] = entries;
      if (!code || !name || !position || (kind === "CONTRACTOR" && !contractor)) continue;
      if (seen.has(code)) {
        errors.push(`แถว ${r + 1}: รหัสแรงงานซ้ำกับแถว ${seen.get(code)}`);
        continue;
      }
      seen.set(code, r + 1);
      rows.push({ code, name, position, ...(kind === "CONTRACTOR" ? { contractor } : {}) });
    }
    return errors.length ? { rows: [], errors } : { rows, errors: [] };
  } catch {
    return fail("อ่านไฟล์ Excel ไม่ได้ กรุณาดาวน์โหลดเทมเพลตและบันทึกเป็น .xlsx ใหม่");
  }
}
