import { canonicalSiteTalentProjectId } from "./identity/lms-master-catalog";
import { OpsError } from "./ops-contract";

export type LmsCompanyWorker={id:string;projectId:string;code:string;name:string;position:string;active:boolean};

export function parseLmsCompanyRoster(input:unknown, links:readonly {lmsId:string;siteTalentId:string}[], allowedIds:readonly string[], projectId:string|null):LmsCompanyWorker[] {
  const malformed=()=>new OpsError(503,"ข้อมูลทะเบียนแรงงานบริษัทจาก LMS ไม่พร้อม");
  if (!Array.isArray(input)||input.length>1000) throw malformed();
  const mapped=new Map(links.map(link=>[link.lmsId,link.siteTalentId]));
  const scope=new Set(allowedIds);
  const ids=new Set<string>();
  return input.map(raw=>{
    if (!raw||typeof raw!=="object"||typeof raw.id!=="string"||!raw.id||
        typeof raw.projectId!=="string"||typeof raw.code!=="string"||!raw.code.trim()||
        typeof raw.name!=="string"||!raw.name.trim()||typeof raw.position!=="string"||
        typeof raw.active!=="boolean"||ids.has(raw.id)) throw malformed();
    const linked=mapped.get(raw.projectId)??canonicalSiteTalentProjectId(raw.projectId);
    if (!scope.has(linked)||(projectId!==null&&projectId!==linked)) throw malformed();
    ids.add(raw.id);
    return {id:raw.id,projectId:linked,code:raw.code,name:raw.name,position:raw.position,active:raw.active};
  });
}
