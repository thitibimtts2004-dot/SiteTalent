import { OpsError } from "../ops-contract";
import type { WorkerKind } from "./types";

/** The real LMS DC management screen; it owns the form, parser, and workbook. */
export const COMPANY_LMS_ROSTER_URL = "https://labor-management-system-33b06.web.app/dc-management/";

export function companyNativeLmsEnabled(): boolean {
  return process.env.SITETALENT_COMPANY_NATIVE_LMS === "true";
}

export function companyLmsHandoff(kind: WorkerKind): string | undefined {
  return kind === "COMPANY" && companyNativeLmsEnabled() ? COMPANY_LMS_ROSTER_URL : undefined;
}

/** No duplicate local records or import previews for a company roster owned by LMS. */
export function assertLocalRosterIntake(kind: WorkerKind): void {
  if (companyLmsHandoff(kind)) {
    throw new OpsError(409, "เพิ่มหรือนำเข้าแรงงานบริษัทที่หน้า จัดการแรงงานรายวัน (DC) ใน LMS เท่านั้น");
  }
}
