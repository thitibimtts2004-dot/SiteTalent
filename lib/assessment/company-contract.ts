import { SKILL_IDS } from "../skills";
import { OpsError } from "../ops-contract";
import type { ScorePatch } from "./contracts";

type CompanyRef={projectId:string;workerId:string};
export type CompanyAssessmentAction=
  |{action:"search";projectId:string;query:string}
  |{action:"queue";projectId:string}
  |(CompanyRef&(
      |{action:"details"}
      |{action:"propose";revision:number;workerVersion:string;skills:ScorePatch;note:string;proposerEmployeeCode?:string}
      |{action:"decide";proposalId:string;decision:"APPROVE"|"REJECT";skills?:ScorePatch;note?:string}
    ));
export type CompanyProposal={proposalId:string;skills:ScorePatch;note:string;proposedAt:string;proposerEmployeeCode?:string};
export type CompanyHistoryEntry=CompanyProposal&{decision:"APPROVE"|"REJECT";decidedAt:string;projectId?:string;reviewNote?:string};
export type CompanyAssessmentDetails={
  skills:ScorePatch;revision:number;workerVersion:string;pending:CompanyProposal|null;history:CompanyHistoryEntry[];canPropose:boolean;canDecide:boolean;
};
export type CompanyAssessmentSearch={workers:{workerId:string;projectId:string;code:string;name:string;position:string}[];truncated:boolean};

const invalid=()=>new OpsError(400,"ข้อมูลประเมินแรงงานบริษัทไม่ถูกต้อง");
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
function id(x:unknown) { if(typeof x!=="string"||!idPattern.test(x))throw invalid(); return x; }
function text(x:unknown,max:number) {
  if(typeof x!=="string"||x.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(x))throw invalid();
  return x.trim();
}
function skillPatch(raw:unknown) {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw invalid();
  const parts=Object.entries(raw);
  if(!parts.length||parts.length>SKILL_IDS.length||parts.some(([key,n])=>!SKILL_IDS.includes(key)||(n!==0&&n!==1&&n!==2)))throw invalid();
  return Object.fromEntries(parts) as ScorePatch;
}
export function companyAssessmentInput(raw:Record<string,unknown>):CompanyAssessmentAction {
  const projectId=id(raw.projectId);
  if(raw.action==="queue")return {action:"queue",projectId};
  if(raw.action==="search")return {action:"search",projectId,query:text(raw.query??"",72)};
  const workerId=id(raw.workerId);
  if(raw.action==="details")return {action:"details",projectId,workerId};
  if(raw.action==="propose") {
    if(!Number.isSafeInteger(raw.revision)||Number(raw.revision)<0)throw invalid();
    const workerVersion=text(raw.workerVersion,128);
    if(!workerVersion)throw invalid();
    return {action:"propose",projectId,workerId,workerVersion,revision:raw.revision as number,
      skills:skillPatch(raw.skills),note:text(raw.note??"",300),
      ...(raw.proposerEmployeeCode===undefined?{}:{proposerEmployeeCode:text(raw.proposerEmployeeCode,64)})};
  }
  if(raw.action==="decide"&&(raw.decision==="APPROVE"||raw.decision==="REJECT")) {
    return {action:"decide",projectId,workerId,proposalId:id(raw.proposalId),decision:raw.decision,
      ...(raw.decision==="APPROVE"&&raw.skills!==undefined?{skills:skillPatch(raw.skills)}:{}),
      ...(raw.note===undefined?{}:{note:text(raw.note,300)})};
  }
  throw invalid();
}
