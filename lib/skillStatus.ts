import type { SkillLevel } from "./types";

export const SKILL_STATUS_LABELS = {
  "-": "รอประเมิน",
  "0": "0 · ทำไม่ได้",
  "1": "1 · ทำได้บางส่วน",
  "2": "2 · ผ่านมาตรฐาน",
} as const;

export function skillStatusLabel(value: SkillLevel | null | undefined): string {
  return SKILL_STATUS_LABELS[String(value ?? "-") as keyof typeof SKILL_STATUS_LABELS] ??
    SKILL_STATUS_LABELS["-"];
}

/** A blank workbook cell is pending, not a scored zero. Invalid nonblank cells
 * remain flagged for the import validator instead of becoming new zero scores. */
export function decodeWorkbookSkill(raw: unknown): { level: SkillLevel | null; valid: boolean } {
  if (raw == null || (typeof raw === "string" && !raw.trim())) return { level: null, valid: true };
  const value = typeof raw === "string" && /^[012]$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  return value === 0 || value === 1 || value === 2
    ? { level: value, valid: true }
    : { level: null, valid: false };
}

/** Only explicit digits are levels; empty cells and older absent keys are pending. */
export function compactSkillAt(encoded: string | undefined, index: number): SkillLevel | null {
  const value = encoded?.[index];
  return value === "0" ? 0 : value === "1" ? 1 : value === "2" ? 2 : null;
}
