import { randomUUID } from "node:crypto";
import { OpsError } from "../ops-contract";
import type { OpsTransaction } from "../ops-db";
import type { Worker } from "../workforce/types";
import { MAX_PORTRAIT_STORED, type Proposal } from "./contracts";
import { ASSESSMENT_PROPOSALS, assessmentSlot } from "./queue-key";

export const STAGED_PHOTOS = "workforceAssessmentPendingPhotos";
export type EncodedPhoto = { jpeg?: string };

/** Only accepts the bounded, metadata-free JPEG returned by the server sanitizer. */
export function encodePortrait(photo: Buffer): EncodedPhoto {
  if (!Buffer.isBuffer(photo) || !photo.length || photo.length > MAX_PORTRAIT_STORED ||
      photo[0] !== 255 || photo[1] !== 216 || photo[2] !== 255) throw new OpsError(422, "รูปยังไม่ผ่านการตรวจ");
  return { jpeg: photo.toString("base64") };
}

export function assessmentCandidate(w: Worker, type: Proposal["type"], source: Proposal["source"], note: string): Proposal {
  return { id: assessmentSlot(w,type), requestId: randomUUID(), projectId: w.projectId, workerId: w.id,
    kind: w.kind, workerCode: w.code, workerName: w.name, generation: w.assignmentGeneration ?? 0, type,
    status: "PENDING", source, createdAt: new Date().toISOString(), note };
}

/** Caller either established the slot is free or confirmed the worker is new in the same transaction. */
export function writePhotoProposal(tx: OpsTransaction, p: Proposal, photo: EncodedPhoto) {
  tx.set(ASSESSMENT_PROPOSALS,p.id,p);
  tx.set(STAGED_PHOTOS,p.id,photo);
}
