import { lmsMasterCatalogEnabled } from "../identity/lms-workspace";
import { isOpsMemoryMode } from "../ops-db";

/** Enable in the existing runtime only after checking the Firestore client access gate. */
export function assessmentEnabled() {
  return process.env.SITETALENT_ASSESSMENT_ENABLED === "true" || isOpsMemoryMode();
}

/** Separate pilot switch. A normal deploy must not silently broaden the public intake. */
export function codeOnlyAssessmentEnabled() {
  return assessmentEnabled() && process.env.SITETALENT_ASSESSMENT_CODE_ONLY === "true";
}

/** Paired with LMS assessment and transfer coordination; never on implicitly. */
export function companyAssessmentPilotLmsProjects() {
  const raw=(process.env.SITETALENT_COMPANY_ASSESSMENT_PROJECTS??"").split(",").map(s=>s.trim()).filter(Boolean);
  return new Set(raw.length<=20&&raw.every(s=>/^[A-Za-z0-9_-]{1,128}$/.test(s))?raw:[]);
}
/** The rollout scope is separate from the company transfer pilot. Unknown modes are disabled. */
export function companyAssessmentMode(): "OFF"|"PILOT"|"ALL_ACTIVE" {
  if(!assessmentEnabled()||!lmsMasterCatalogEnabled()||process.env.SITETALENT_COMPANY_ASSESSMENT_ENABLED!=="true")return "OFF";
  const scope=process.env.SITETALENT_COMPANY_ASSESSMENT_SCOPE??"PILOT";
  if(scope==="ALL_ACTIVE")return "ALL_ACTIVE";
  return scope==="PILOT"&&companyAssessmentPilotLmsProjects().size>0?"PILOT":"OFF";
}
export function companyAssessmentEnabled() { return companyAssessmentMode()!=="OFF"; }

/** Blind public intake is independent and requires the full active-company workflow. */
export function companyAssessmentInboxEnabled() {
  return companyAssessmentMode()==="ALL_ACTIVE"&&codeOnlyAssessmentEnabled()&&
    process.env.SITETALENT_COMPANY_ASSESSMENT_INBOX_ENABLED==="true";
}
