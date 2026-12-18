import { cookies } from "next/headers";
import { lmsMode,localIdentityEnabled } from "./lms-mode";
import type { LinkedLmsProject,ProjectDisplay } from "./lms-project-catalog";
import { isWorkspaceToken,lmsMasterCatalogEnabled } from "./lms-workspace";
import { getLmsDepartmentProjects, getLmsSession } from "./lms-session";
import { getSessionFromToken } from "./service";
export const SESSION_COOKIE = "sitetalent_session";
type Local = NonNullable<Awaited<ReturnType<typeof getSessionFromToken>>>;
export async function currentSession():Promise<(Local&{defaultProjectId?:string;departmentCode?:string;projectDisplays?:ProjectDisplay[];lmsCatalog?:LinkedLmsProject[];canIssueLmsInvites?:boolean;canManageLmsAccounts?:boolean;accountAdminProjectIds?:string[]})|null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return !token ? null : (lmsMode() || isWorkspaceToken(token)) ? getLmsSession(token) : localIdentityEnabled()&&!lmsMasterCatalogEnabled() ? getSessionFromToken(token) : null;
}
export async function currentActor() {
  return (await currentSession())?.actor ?? null;
}

export async function currentDepartmentView() {
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  return token ? getLmsDepartmentProjects(token) : null;
}
