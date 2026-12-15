/** Server-only: one small opaque revision per Operations read slice, no PII. */
import { createHash, randomUUID } from "node:crypto";
import type { OpsTransaction } from "./ops-db";
import type { WorkerKind } from "./workforce/types";

export const WORKFORCE_READ_VERSIONS = "workforceReadVersions";
export type WorkforceReadVersion = { token: string };

export function workforceVersionId(projectId: string, panel: WorkerKind | "TRANSFERS") {
  return createHash("sha256").update(JSON.stringify([projectId,panel])).digest("hex");
}

export function markWorkforceSlices(
  tx: Pick<OpsTransaction,"set">,
  ...slices: { projectId: string; panel: WorkerKind | "TRANSFERS" }[]
) {
  const token = randomUUID();
  const ids = new Set(slices.map(({ projectId,panel }) => workforceVersionId(projectId,panel)));
  for (const id of ids) tx.set(WORKFORCE_READ_VERSIONS, id, { token } satisfies WorkforceReadVersion);
}
