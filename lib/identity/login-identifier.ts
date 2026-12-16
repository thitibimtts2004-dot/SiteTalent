import { OpsError } from "../ops-contract";

export function loginIdentifierField(lms: boolean, verifiedEmailEnabled: boolean) {
  return {
    name: lms ? "username" : "email",
    label: lms ? (verifiedEmailEnabled ? "Username หรือ Email" : "Username ของ LMS") : "อีเมล SiteTalent",
    inputMode: lms ? "text" : "email",
  } as const;
}

/** Remove browser email constraints without switching providers or retrying with a different provider. */
export function readLoginIdentifier(form: URLSearchParams, lms: boolean): string {
  const { name } = loginIdentifierField(lms, false);
  const entries = form.getAll(name);
  const value = entries[0]?.trim();
  if (entries.length !== 1 || !value || value.length > 254) throw new OpsError(400,"กรุณาระบุชื่อบัญชีให้ถูกต้อง");
  if (!lms && !value.includes("@")) {
    throw new OpsError(400,"ยังไม่เปิดใช้ Username ของ LMS บนหน้าเข้าสู่ระบบหลัก กรุณาใช้อีเมล SiteTalent");
  }
  return value;
}
