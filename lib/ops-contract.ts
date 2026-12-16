/** Server-enforced access contracts. Client filters never grant access. */
export type OpsActor = {
  id: string;
  email: string;
  displayName: string;
  role: "ORG_ADMIN" | "SITE_ADMIN" | "ASSESSOR";
  projectIds: string[];
  /** LMS actors, including central admins, may use only mapped active projects. */
  projectScope?: "LMS_MAPPED";
  lmsWorkspacePilot?: true;
};

export type OpsProject = {
  id: string;
  name: string;
  active: boolean;
  legacySiteName?: string;
};

export class OpsError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "OpsError";
  }
}

export function hasUnrestrictedProjectAccess(actor: OpsActor): boolean {
  return actor.role === "ORG_ADMIN" && actor.projectScope !== "LMS_MAPPED";
}

export function canAccessProject(actor: OpsActor, projectId: string): boolean {
  return hasUnrestrictedProjectAccess(actor) || actor.projectIds.includes(projectId);
}

export function assertProjectAccess(actor: OpsActor, projectId: string): void {
  if (!canAccessProject(actor, projectId)) {
    throw new OpsError(403, "บัญชีนี้ไม่มีสิทธิ์จัดการโครงการนี้");
  }
}
