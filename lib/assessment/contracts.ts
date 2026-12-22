import type { WorkerKind } from "../workforce/types";

export const MAX_PORTRAIT_UPLOAD = 6 * 1024 * 1024;
export const MAX_PORTRAIT_STORED = 128 * 1024;
export const MAX_PROPOSAL_PHOTOS = 3;
export const MAX_WORKER_PHOTOS = 10;
export const MAX_PORTRAIT_BATCH_BYTES = MAX_PORTRAIT_UPLOAD;
export type PortraitGallery = { ids: string[]; coverId: string };
export type WorkerPhotoPreview = { kind: WorkerKind; workerId: string; projectName: string; workerName: string; companyName: string | null; hasPortrait: boolean };
export type ManagedWorkerChoice = WorkerPhotoPreview & { workerCode: string; projectId: string; position: string; source?: "LMS_COMPANY" };
export type ManagedWorkerSearch = { workers: ManagedWorkerChoice[]; employers: string[]; truncated: boolean; companyUnavailable?: boolean };
export type ManagedWorkerTarget = Pick<ManagedWorkerChoice, "kind" | "workerId" | "projectId">;
export const PROPOSAL_PAGE_SIZE = 50;
export const PORTRAIT_ACCEPT = "image/jpeg,image/png,image/webp";
export type ProposalType = "SKILLS" | "PHOTO";
export type ScorePatch = Record<string, 0 | 1 | 2>;
export type AssessCredential = { kind: WorkerKind; code: string; accessCode: string };
export type ProposeResult = { skills: boolean; photo: boolean };
export type Proposal = {
  id: string; requestId: string; projectId: string; workerId: string; kind: WorkerKind;
  workerCode: string; workerName: string; companyName?: string | null; generation: number; type: ProposalType;
  status: "PENDING" | "APPROVED" | "REJECTED"; source: "GUEST" | "ADMIN"; unverified?: boolean; proposerEmployeeCode?: string; submittingActorId?: string; photoCount?: number; createdAt: string;
  note: string; beforeSkills?: Record<string, 0 | 1 | 2 | null>; skills?: ScorePatch; portraitVersion?: string;
  decidedAt?: string; decidedBy?: string; decisionNote?: string; appliedSkills?: ScorePatch;
};
