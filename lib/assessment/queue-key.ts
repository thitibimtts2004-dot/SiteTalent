import { createHash } from "node:crypto";
import type { Worker } from "../workforce/types";
import type { ProposalType } from "./contracts";

export const ASSESSMENT_PROPOSALS = "workforceAssessmentQueue";
export function assessmentSlot(w: Pick<Worker,"id"|"kind"|"projectId">, type: ProposalType) {
  return createHash("sha256").update(JSON.stringify([w.projectId,w.kind,w.id,type])).digest("hex");
}
