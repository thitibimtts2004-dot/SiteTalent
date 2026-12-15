export type WorkerKind = "COMPANY" | "CONTRACTOR";
export type WorkerStatus = "ACTIVE" | "ARCHIVED";
export type Skills = Record<string, 0 | 1 | 2 | null>;
export interface WorkerInput {
  code: string;
  name: string;
  position: string;
  contractor?: string;
}
export interface RosterScope { projectId: string; kind: WorkerKind; includeArchived?: boolean }
export interface WorkerRef { kind: WorkerKind; workerId: string; expectedRevision?: number }

export interface Worker extends Omit<WorkerInput, "contractor"> {
  id: string;
  kind: WorkerKind;
  projectId: string;
  contractor: string;
  status: WorkerStatus;
  pendingTransferId: string | null;
  assignmentGeneration?: number; // Bumped only when a transfer is received.
  hasPortrait?: boolean;
  portraitVersion?: string;
  skills: Skills;
  assessedAt?: string;
  assessedBy?: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  archiveReason?: string;
}

export interface ImportRequest extends Pick<RosterScope, "kind" | "projectId"> {
  rows: Array<WorkerInput & { skills?: Skills }>;
  source?: "LEGACY";
  fullRoster?: boolean;
  contractorScope?: string;
}
export interface ImportIssue { row: number; code: string; message: string }
export interface ImportPreview {
  fingerprint: string;
  additions: Array<WorkerInput & { skills?: Skills }>;
  unchanged: WorkerInput[];
  missing: Worker[];
  issues: ImportIssue[];
  canApply: boolean;
}
export interface ImportApplyRequest extends ImportRequest {
  fingerprint: string;
  archiveIds?: string[];
  archiveReason?: string;
}

export type TransferDecision = "ACCEPT" | "REJECT" | "CANCEL";
export type TransferStatus = "PENDING_RECEIPT" | "ACCEPTED" | "REJECTED" | "CANCELLED";
export const MAX_TRANSFER_GROUP_SIZE = 30;
export interface TransferMember {
  kind: WorkerKind;
  workerId: string;
  workerCode: string;
  workerName: string;
}
export interface CreateTransferGroupRequest {
  sourceProjectId: string;
  destinationProjectId: string;
  reason: string;
  workers: Array<Required<WorkerRef>>;
}
export interface Transfer extends TransferMember {
  id: string;
  /** Group orders carry the complete list; legacy worker fields mirror the first member. */
  members?: TransferMember[];
  sourceProjectId: string;
  destinationProjectId: string;
  status: TransferStatus;
  reason: string;
  createdAt: string;
  createdBy: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionReason?: string;
}

export type AuditAction = "PHOTO_APPROVE" | "PROPOSAL_REJECT" | "CREATE" | "EDIT" | "ARCHIVE" | "RESTORE" | "ASSESS" | "TRANSFER_REQUEST" | "TRANSFER_ACCEPT" | "TRANSFER_RECEIVE" | "TRANSFER_REJECT" | "TRANSFER_CANCEL";
export interface AuditEvent {
  id: string;
  kind: WorkerKind;
  workerId: string;
  action: AuditAction;
  at: string;
  revision: number;
  actorId: string;
  actorName: string;
  projectId: string;
  details: Record<string, unknown>;
}
