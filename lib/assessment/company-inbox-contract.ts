import { SKILL_IDS } from "../skills";
import { OpsError } from "../ops-contract";
import type { ScorePatch } from "./contracts";

export type CompanyInboxSubmit={action:"submit";projectId:string;workerCode:string;proposerEmployeeCode:string;skills:ScorePatch;note:string};
export type CompanyInboxStaffAction=
  |{action:"queue";projectId:string}
  |{action:"candidate";projectId:string;claimId:string}
  |{action:"decide";projectId:string;claimId:string;decision:"REJECT"}
  |{action:"decide";projectId:string;claimId:string;decision:"APPROVE";workerId:string;workerVersion:string;revision:number;confirmIdentity:true;skills?:ScorePatch};
export type CompanyInboxClaim={claimId:string;workerCode:string;proposerEmployeeCode:string;skills:ScorePatch;note:string;submittedAt:string};
export type CompanyInboxCandidate={workerId:string;projectId:string;code:string;name:string;position:string;workerVersion:string;revision:number;skills:ScorePatch};
export type CompanyInboxQueue={claims:CompanyInboxClaim[];truncated:boolean};
const invalid=()=>new OpsError(400,"รูปแบบข้อเสนอแรงงานบริษัทไม่ถูกต้อง");
function id(value:unknown) {
  if(typeof value!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(value)||/^__.*__$/.test(value))throw invalid();
  return value;
}
function code(value:unknown) {
  if(typeof value!=="string"||value.length>64)throw invalid();
  const clean=value.trim();
  if(!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}._ -]{0,63}$/u.test(clean))throw invalid();
  return clean;
}
function note(value:unknown) {
  if(typeof value!=="string"||value.length>300||/[\p{Cc}\p{Cf}]/u.test(value))throw invalid();
  return value.trim();
}
function skills(value:unknown) {
  if(!value||typeof value!=="object"||Array.isArray(value))throw invalid();
  const entries=Object.entries(value);
  if(!entries.length||entries.length>SKILL_IDS.length||entries.some(([key,n])=>!SKILL_IDS.includes(key)||(n!==0&&n!==1&&n!==2)))throw invalid();
  return Object.fromEntries(entries) as ScorePatch;
}
export function companyInboxSubmitInput(raw:Record<string,unknown>):CompanyInboxSubmit {
  const projectId=id(typeof raw.projectId==="string"?raw.projectId.trim():raw.projectId);
  return {action:"submit",projectId,workerCode:code(raw.workerCode),proposerEmployeeCode:code(raw.proposerEmployeeCode),
    skills:skills(raw.skills),note:note(raw.note??"")};
}
export function companyInboxStaffInput(raw:Record<string,unknown>):CompanyInboxStaffAction {
  const projectId=id(raw.projectId);
  if(raw.action==="queue")return {action:"queue",projectId};
  const claimId=id(raw.claimId);
  if(raw.action==="candidate")return {action:"candidate",projectId,claimId};
  if(raw.action==="decide"&&raw.decision==="REJECT")return {action:"decide",projectId,claimId,decision:"REJECT"};
  if(raw.action==="decide"&&raw.decision==="APPROVE"&&raw.confirmIdentity===true&&Number.isSafeInteger(raw.revision)&&Number(raw.revision)>=0&&
    typeof raw.workerVersion==="string"&&raw.workerVersion.length>0&&raw.workerVersion.length<=128&&!/[\p{Cc}\p{Cf}]/u.test(raw.workerVersion)) {
    return {action:"decide",projectId,claimId,decision:"APPROVE",workerId:id(raw.workerId),workerVersion:raw.workerVersion,
      revision:raw.revision as number,confirmIdentity:true,...(raw.skills===undefined?{}:{skills:skills(raw.skills)})};
  }
  throw invalid();
}
