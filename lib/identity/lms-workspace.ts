import { localIdentityEnabled } from "./lms-mode";
const safeId = /^[A-Za-z0-9_-]{1,128}$/;
export const LMS_WORKSPACE_PREFIX = "lw1_";
export function readWorkspaceAccess(now=Date.now()) {
  if (!localIdentityEnabled()) return null;
  const raw=process.env.SITETALENT_LMS_WORKSPACE_ACCESS;
  if (!raw || raw.length>512) return null;
  const parts=raw.split("|");
  const [uid,username,lmsId,siteTalentId,until]=parts;
  if (parts.length!==5 || !safeId.test(uid) || !/^[a-z0-9._-]{3,40}$/.test(username) ||
      !safeId.test(lmsId) || !safeId.test(siteTalentId) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(until) ||
      !(process.env.SITETALENT_LMS_OWNER_UIDS??"").split(",").map(x=>x.trim()).includes(uid)) return null;
  const expires=Date.parse(until);
  if (!Number.isSafeInteger(expires) || expires<=now || expires-now>24*60*60_000 ||
      new Date(expires).toISOString().replace(".000Z","Z")!==until) return null;
  return {uid,username,lmsId,siteTalentId,expires,binding:raw};
}
export const isWorkspaceToken=(token:string)=>/^lw1_[A-Za-z0-9_-]{43}$/.test(token);

export function parallelLmsEnabled() {
  return localIdentityEnabled() && process.env.SITETALENT_LMS_PARALLEL_ENABLED==="true";
}
export const lmsMasterCatalogEnabled=()=>process.env.SITETALENT_LMS_MASTER_CATALOG_ENABLED==="true";
export const workspaceLoginEnabled=()=>parallelLmsEnabled()||!!readWorkspaceAccess();
