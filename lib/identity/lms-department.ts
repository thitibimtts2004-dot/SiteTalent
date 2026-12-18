import type { LinkedLmsProject } from "./lms-project-catalog";

export const lmsDepartmentReadEnabled = () => process.env.SITETALENT_LMS_DEPARTMENT_READ_ENABLED === "true";

/** Undefined preserves the unmodified UI when disabled/legacy. Empty means choose explicitly. */
export function defaultAssignedSite(sourceId: unknown, catalog: readonly LinkedLmsProject[] | undefined, activeIds: readonly string[]): string {
  if (typeof sourceId !== "string" || !catalog) return "";
  const match = catalog.find(project => project.id === sourceId);
  return match && activeIds.includes(match.siteTalentId) ? match.siteTalentId : "";
}

/** null is a denied explicit selection. Empty is no unambiguous default. */
export function departmentProjectSelection(explicit: unknown, home: string|undefined, verified: readonly {id:string}[]): string|null {
  if (explicit!==undefined) return typeof explicit==="string" && verified.some(p=>p.id===explicit)?explicit:null;
  return home && verified.some(p=>p.id===home)?home:"";
}
