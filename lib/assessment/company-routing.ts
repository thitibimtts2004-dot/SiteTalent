import { companyAssessmentMode, companyAssessmentPilotLmsProjects } from "./availability";
import { canonicalSiteTalentProjectId } from "../identity/lms-master-catalog";
import type { OpsProject } from "../ops-contract";

type RoutingProject=Pick<OpsProject,"id"|"active">&{lmsSourceId?:string};
type ProjectLink={lmsId:string;siteTalentId:string};
const safeId=(s:unknown):s is string=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(s)&&!/^__.*__$/.test(s);
const canonicalLooking=(s:string)=>/^lms-project-[a-f0-9]{64}$/.test(s);
function links():ProjectLink[]|null {
  try {
    const raw:unknown=JSON.parse(process.env.SITETALENT_LMS_PROJECT_MAP??"[]");
    if(!Array.isArray(raw)||raw.length>200||raw.some(x=>!x||!safeId(x.lmsId)||!safeId(x.siteTalentId))||
      new Set(raw.map(x=>x.lmsId)).size!==raw.length||new Set(raw.map(x=>x.siteTalentId)).size!==raw.length)return null;
    return raw as ProjectLink[];
  } catch { return null; }
}
function canonicalLink(project:RoutingProject, routes:ProjectLink[]) {
  const native=project.lmsSourceId;
  if(!project.active||!safeId(native)||!safeId(project.id))return null;
  // Reuse the routing identity rule used by the canonical LMS master catalog.
  const expected=routes.find(row=>row.lmsId===native)?.siteTalentId??canonicalSiteTalentProjectId(native);
  return expected===project.id && !routes.some(row=>row.siteTalentId===project.id&&row.lmsId!==native)?native:null;
}
/** A visible alias is not an authority to address an arbitrary LMS project. */
export function linkedCompanyAssessmentProject(project:RoutingProject) {
  const routes=links();
  return routes?canonicalLink(project,routes):null;
}
/** Distinguish positively legacy rows from inconsistent canonical configuration.
 * An inconsistent mapping must not re-enable a shadow company score write. */
export function companyAssessmentRouting(project:RoutingProject):"LEGACY"|"CANONICAL"|"UNAVAILABLE" {
  const mode=companyAssessmentMode();
  if(mode==="OFF")return "LEGACY";
  const routes=links();
  if(!routes)return "UNAVAILABLE";
  const configured=routes.find(row=>row.siteTalentId===project.id);
  const native=canonicalLink(project,routes);
  if(mode==="ALL_ACTIVE")return native?"CANONICAL":
    (project.lmsSourceId!==undefined||configured||canonicalLooking(project.id)?"UNAVAILABLE":"LEGACY");
  const targets=companyAssessmentPilotLmsProjects();
  if(native&&targets.has(native))return "CANONICAL";
  if((project.lmsSourceId&&targets.has(project.lmsSourceId))||(configured&&targets.has(configured.lmsId))||
    [...targets].some(id=>project.id===id||project.id===canonicalSiteTalentProjectId(id)))return "UNAVAILABLE";
  return "LEGACY";
}
