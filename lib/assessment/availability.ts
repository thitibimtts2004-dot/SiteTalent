import { isOpsMemoryMode } from "../ops-db";

/** Enable in the existing runtime only after checking the Firestore client access gate. */
export function assessmentEnabled() {
  return process.env.SITETALENT_ASSESSMENT_ENABLED === "true" || isOpsMemoryMode();
}

/** Separate pilot switch. A normal deploy must not silently broaden the public intake. */
export function codeOnlyAssessmentEnabled() {
  return assessmentEnabled() && process.env.SITETALENT_ASSESSMENT_CODE_ONLY === "true";
}
