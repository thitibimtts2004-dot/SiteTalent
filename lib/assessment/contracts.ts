import type { WorkerKind } from "../workforce/types";

export const MAX_PORTRAIT_UPLOAD = 6 * 1024 * 1024;
export const MAX_PORTRAIT_STORED = 128 * 1024;
export const PROPOSAL_PAGE_SIZE = 50;
export const PORTRAIT_ACCEPT = "image/jpeg,image/png,image/webp";
export type ProposalType = "SKILLS" | "PHOTO";
export type ScorePatch = Record<string, 0 | 1 | 2>;
export type AssessCredential = { kind: WorkerKind; code: string; accessCode: string };
export type ProposeResult = { skills: boolean; photo: boolean };
export type Proposal = {
  id: string; requestId: string; projectId: string; workerId: string; kind: WorkerKind;
  workerCode: string; workerName: string; generation: number; type: ProposalType;
  status: "PENDING" | "APPROVED" | "REJECTED"; source: "GUEST" | "ADMIN"; createdAt: string;
  note: string; beforeSkills?: Record<string, 0 | 1 | 2 | null>; skills?: ScorePatch; portraitVersion?: string;
  decidedAt?: string; decidedBy?: string; decisionNote?: string; appliedSkills?: ScorePatch;
};
