// Shared LMS identity policy. Not connected to the existing SiteTalent session yet.
export const LMS_PROJECT = "labor-management-system-33b06";
const lmsIssuer = `https://securetoken.google.com/${LMS_PROJECT}`;
type LmsProfile = { id: string; isActive: boolean; roleId: string; projectLocationIds: string[] };
type SiteLink = { lmsId: string; siteTalentId: string };
export type LmsPermission = "SEARCH_WORKERS" | "SUBMIT_ASSESSMENT" | "REVIEW_ASSESSMENT" |
  "MANAGE_WORKERS" | "TRANSFER_WORKERS";
export type LmsPrincipal = { readonly uid: string; readonly role: "GOD" | "AM" | "FM" | "MD"; readonly projectIds: readonly string[] };
export type LmsIdentitySource = {
  // Production adapter must call Firebase Admin for the LMS project with checkRevoked=true.
  // Never implement with client-supplied claims or a JWT decoder.
  verifyIdToken: (token: string, checkRevoked: true) => Promise<{uid:string; aud:string; iss:string}>;
  // Read by exact LMS Firebase UID only. No email, employee ID, or username fallback.
  loadProfile: (uid: string) => Promise<LmsProfile | null>;
};
class LmsAccessDenied extends Error {
  constructor() { super("LMS identity or site access denied"); }
}
const deny = (): never => { throw new LmsAccessDenied(); };
const safeId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export async function lmsPrincipal(token: string, source: LmsIdentitySource, links: readonly SiteLink[], ownerUids: readonly string[] = []): Promise<LmsPrincipal> {
  if (typeof token !== "string" || !token || token.length > 8192) deny();
  const claim = await source.verifyIdToken(token,true).catch(deny);
  if (!safeId(claim.uid) || claim.aud !== LMS_PROJECT || claim.iss !== lmsIssuer) deny();
  const profile = await source.loadProfile(claim.uid).catch(deny);
  if (!profile || profile.id !== claim.uid || profile.isActive !== true ||
      (profile.roleId !== "GOD" && profile.roleId !== "AM" && profile.roleId !== "FM" &&
       !(profile.roleId === "MD" && ownerUids.includes(claim.uid))) ||
      !Array.isArray(profile.projectLocationIds) || !profile.projectLocationIds.every(safeId)) {
    return deny();
  }
  const sites = new Map<string,string>(), seenTargets = new Set<string>();
  for(const link of links) {
    if (!safeId(link.lmsId)||!safeId(link.siteTalentId)||sites.has(link.lmsId)||seenTargets.has(link.siteTalentId)) deny();
    sites.set(link.lmsId,link.siteTalentId);seenTargets.add(link.siteTalentId);
  }
  // Supply only approved, active links from server-side configuration. The
  // central role may administer settings even before the first site is linked.
  const orgAdmin=profile.roleId==="GOD" || profile.roleId==="MD";
  const mapped=orgAdmin ? [...sites.values()] :
    [...new Set(profile.projectLocationIds.flatMap(site=>sites.get(site)??[]))];
  if (!mapped.length && !orgAdmin) deny();
  return Object.freeze({uid:profile.id,role:profile.roleId,projectIds:Object.freeze(mapped)});
}

export function canUseLmsSite(who: LmsPrincipal, site: string, permission: LmsPermission) {
  if(!who.projectIds.includes(site)) return false;
  switch(permission) {
    case "SEARCH_WORKERS":
    case "SUBMIT_ASSESSMENT":
      return who.role==="GOD" || who.role==="MD" || who.role==="AM" || who.role==="FM";
    case "REVIEW_ASSESSMENT":
    case "MANAGE_WORKERS":
    case "TRANSFER_WORKERS":
      return who.role==="GOD" || who.role==="MD" || who.role==="AM";
    default: return false;
  }
}

/** System settings are separate from project roster permissions. */
export function canManageLmsSystem(who: LmsPrincipal): boolean {
  return who.role === "GOD" || who.role === "MD";
}
