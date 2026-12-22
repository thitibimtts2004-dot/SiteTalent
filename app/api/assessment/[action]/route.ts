import { companyInboxStaffInput, companyInboxSubmitInput, type CompanyInboxCandidate } from "@/lib/assessment/company-inbox-contract";
import { companyAssessmentRouting } from "@/lib/assessment/company-routing";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requestLmsCompanyAssessment, requestLmsCompanyPhotos, reviewLmsCompanyAssessmentInbox, submitLmsCompanyAssessmentInbox } from "@/lib/identity/lms-session";
import { currentActor, SESSION_COOKIE } from "@/lib/identity/session";
import type { WorkerKind } from "@/lib/workforce/types";
import { OpsError, assertProjectAccess, type OpsProject } from "@/lib/ops-contract";
import { opsStore } from "@/lib/ops-db";
import { assertLocalRosterIntake } from "@/lib/workforce/company-native-lms";
import { createWorker } from "@/lib/workforce/service";
import { assessmentEnabled, codeOnlyAssessmentEnabled, companyAssessmentEnabled, companyAssessmentInboxEnabled } from "@/lib/assessment/availability";
import { MAX_PORTRAIT_UPLOAD, MAX_PORTRAIT_BATCH_BYTES, MAX_PROPOSAL_PHOTOS, type AssessCredential, type ProposalType } from "@/lib/assessment/contracts";
import { companyAssessmentInput, type CompanyAssessmentSearch } from "@/lib/assessment/company-contract";
import { workerCompanyName } from "@/lib/assessment/photo-stage";
import type { ManagedWorkerChoice } from "@/lib/assessment/contracts";
import { sanitizePortrait } from "@/lib/assessment/portrait";
import { createAssessmentRequestBudget } from "@/lib/assessment/request-budget";
import {
  decideProposal, issueAccess, listPending, previewGuest, previewManagedCode, proposeAdminPhoto, readApprovedGallery, readPortrait, readProposedPortrait,
  revokeAccess, searchManagedWorkers, submitByCode, submitGuest,
} from "@/lib/assessment/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ action: string }> };
const privacy = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const out = (body: unknown, status = 200) => NextResponse.json(body,{ status,headers:privacy });
const photo = (buf: Buffer) => new Response(new Uint8Array(buf), { headers:{ ...privacy,"Content-Type":"image/jpeg" } });
function error(e: unknown) {
  return e instanceof OpsError ? out({error:e.message},e.status) : out({error:"ดำเนินการไม่ได้ กรุณาลองใหม่ภายหลัง"},500);
}
function origin(req: Request) {
  if (req.headers.get("origin") !== (process.env.SITETALENT_AUTH_ORIGIN || new URL(req.url).origin)) {
    throw new OpsError(403,"คำขอมาจากแหล่งที่ไม่ได้รับอนุญาต");
  }
}
async function admin(assessorAllowed=false) {
  const who = await currentActor();
  if (!who) throw new OpsError(401,"กรุณาเข้าสู่ระบบก่อน");
  if (who.role==="ASSESSOR"&&!assessorAllowed) throw new OpsError(403,"บัญชีนี้มีสิทธิ์เสนอประเมินเท่านั้น");
  return who;
}
function str(raw: unknown,max: number) {
  if (typeof raw !== "string" || raw.length > max) throw new OpsError(400,"รูปแบบข้อมูลไม่ถูกต้อง");
  return raw.trim();
}
function kind(raw: unknown): WorkerKind {
  if (raw !== "COMPANY" && raw !== "CONTRACTOR") throw new OpsError(400,"กรุณาเลือกประเภทแรงงาน");
  return raw;
}
function credential(b: FormData | Record<string,unknown>): AssessCredential {
  const get = (k: string) => b instanceof FormData ? b.get(k) : b[k];
  return { kind:kind(get("kind")),code:str(get("code"),64),accessCode:str(get("accessCode"),80) };
}
function limited(req: Request,size: number) {
  const length = req.headers.get("content-length");
  if (!req.body || (length && (!/^\d+$/.test(length) || Number(length)>size))) {
    throw new OpsError(413,"คำขอมีขนาดเกินกำหนด");
  }
  let read=0;
  return new Response(req.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller) {
      read+=chunk.byteLength;
      if (read>size) throw new OpsError(413,"คำขอมีขนาดเกินกำหนด");
      controller.enqueue(chunk);
    },
  })),{headers:{"Content-Type":req.headers.get("content-type")??""}});
}
async function json(req: Request): Promise<Record<string,unknown>> {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new OpsError(415,"รูปแบบคำขอไม่ถูกต้อง");
  try {
    const value = await limited(req,16_384).json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch(e) { if(e instanceof OpsError) throw e; throw new OpsError(400,"รูปแบบข้อมูลไม่ถูกต้อง"); }
}
async function form(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0] !== "multipart/form-data") throw new OpsError(415,"รูปแบบไฟล์ไม่ถูกต้อง");
  try { return await limited(req,MAX_PORTRAIT_BATCH_BYTES+16_384).formData(); }
  catch(e) { if(e instanceof OpsError) throw e; throw new OpsError(400,"ไม่สามารถอ่านไฟล์ได้"); }
}
const takeBudget=createAssessmentRequestBudget();
let activeDecodes = 0;
function raiseLimit() { throw new OpsError(429,"มีคำขอจำนวนมาก กรุณารอสักครู่แล้วลองใหม่"); }
function budget(req: Request, isSearch=false) {
  if(!takeBudget(req,isSearch))raiseLimit();
}
async function cleanFile(value: FormDataEntryValue | null) {
  if (value === null || (value instanceof File && !value.size && !value.name)) return undefined;
  if (!(value instanceof File) || value.size>MAX_PORTRAIT_UPLOAD) throw new OpsError(413,"รูปต้องมีขนาดไม่เกิน 6 MB");
  if (activeDecodes>=2) raiseLimit();
  activeDecodes++;
  try { return await sanitizePortrait(Buffer.from(await value.arrayBuffer())); }
  finally { activeDecodes--; }
}
async function cleanBatch(f: FormData) {
  const files=f.getAll("photo");
  if (files.length>MAX_PROPOSAL_PHOTOS) throw new OpsError(400,"แนบได้ไม่เกิน 3 รูปต่อครั้ง");
  if (files.reduce((sum,file)=>sum+(file instanceof File ? file.size : 0),0)>MAX_PORTRAIT_BATCH_BYTES) {
    throw new OpsError(413,"รูปที่แนบรวมกันต้องไม่เกิน 6 MB");
  }
  const result:Buffer[]=[];
  for (const file of files) {
    const clean=await cleanFile(file);
    if (clean) result.push(clean);
  }
  return result;
}
function parsedScores(form: FormData) {
  try { return JSON.parse(str(form.get("skills")??"{}",1024)); }
  catch { throw new OpsError(400,"คะแนนไม่ถูกต้อง"); }
}

async function companyToken() {
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) throw new OpsError(401,"กรุณาเข้าสู่ระบบก่อน");
  return token;
}
async function companyRead(action:string,q:URLSearchParams,req:Request) {
  const op=action.slice(8);
  if (!["details","cover","photo","pending-photo"].includes(op)) throw new OpsError(404,"ไม่พบคำสั่ง");
  if (op!=="cover"&&op!=="photo") budget(req);
  const fields=op==="photo"?{photoId:str(q.get("photoId"),128)}:op==="pending-photo"?
    {requestId:str(q.get("requestId"),60),index:/^[012]$/.test(q.get("index")??"")?Number(q.get("index")):-1}:{};
  const upstream=await requestLmsCompanyPhotos(await companyToken(),str(q.get("projectId"),128),str(q.get("workerId"),128),op,fields);
  if (op==="details") return out((await upstream.json()).data);
  if (upstream.headers.get("content-type")?.split(";")[0]!=="image/jpeg") throw new OpsError(503,"เปิดรูปไม่ได้");
  const bytes=Buffer.from(await upstream.arrayBuffer());
  if (!bytes.length||bytes.length>128*1024) throw new OpsError(503,"เปิดรูปไม่ได้");
  return photo(bytes);
}
async function companyWrite(action:string,req:Request) {
  budget(req);
  const token=await companyToken();
  const op=action.slice(8);
  if (op==="upload") {
    const f=await form(req);
    const projectId=str(f.get("projectId"),128), workerId=str(f.get("workerId"),128);
    const photos=(await cleanBatch(f)).map(jpeg=>jpeg.toString("base64"));
    if (!photos.length) throw new OpsError(400,"กรุณาเลือกรูป");
    return out((await (await requestLmsCompanyPhotos(token,projectId,workerId,op,{photos})).json()).data);
  }
  if (op==="decide") {
    const b=await json(req);
    const fields={requestId:str(b.requestId,60),decision:b.decision,keepPhotoIds:b.keepPhotoIds,coverPhotoId:b.coverPhotoId};
    return out((await (await requestLmsCompanyPhotos(token,str(b.projectId,128),str(b.workerId,128),op,fields)).json()).data);
  }
  throw new OpsError(404,"ไม่พบคำสั่ง");
}
export async function GET(req: Request,ctx: Ctx) {
  if (!assessmentEnabled()) return out({error:"ยังไม่เปิดรับข้อเสนอประเมิน"},404);
  try {
    const {action}=await ctx.params, q=new URL(req.url).searchParams;
    if (action.startsWith("company-")) return await companyRead(action,q,req);
    const who=await admin(action==="portrait");
    if (action==="queue") return out(await listPending(who,str(q.get("projectId"),128),str(q.get("type"),12) as ProposalType));
    if (action==="gallery" || action==="portrait") {
      const ref={kind:kind(q.get("kind")),workerId:str(q.get("workerId"),128)};
      if (action==="gallery") return out(await readApprovedGallery(who,ref));
      const id=q.has("photoId") ? str(q.get("photoId"),128) : undefined;
      return photo(await readPortrait(who,ref,undefined,id));
    }
    if (action==="pending-photo") {
      const i=q.get("index")??"0";
      if (!/^[012]$/.test(i)) throw new OpsError(404,"ไม่พบรูป");
      return photo(await readProposedPortrait(who,str(q.get("id"),128),str(q.get("requestId"),60),undefined,Number(i)));
    }
    return out({error:"ไม่พบคำสั่ง"},404);
  } catch(e){ return error(e); }
}
export async function POST(req: Request,ctx: Ctx) {
  if (!assessmentEnabled()) return out({error:"ยังไม่เปิดรับข้อเสนอประเมิน"},404);
  try {
    origin(req);
    const {action}=await ctx.params;
    if(action==="company-inbox-submit") {
      if(!companyAssessmentInboxEnabled())throw new OpsError(404,"ยังไม่เปิดรับข้อเสนอแรงงานบริษัทโดยไม่เข้าสู่ระบบ");
      budget(req);
      const input=companyInboxSubmitInput(await json(req));
      return out(await submitLmsCompanyAssessmentInbox(input),202);
    }
    if(action==="company-inbox-review") {
      if(!companyAssessmentInboxEnabled())throw new OpsError(404,"ยังไม่เปิดตรวจข้อเสนอแรงงานบริษัท");
      const token=await companyToken();
      budget(req,true);
      const input=companyInboxStaffInput(await json(req));
      const reply=await reviewLmsCompanyAssessmentInbox(token,input);
      if(input.action==="candidate") {
        const {worker}=reply.data as {worker?:CompanyInboxCandidate|null};
        return out({worker:worker?.projectId===reply.lmsProjectId?{...worker,projectId:input.projectId}:null});
      }
      return out(reply.data);
    }
    if (action==="company-skill") {
      if(!companyAssessmentEnabled())throw new OpsError(404,"ยังไม่เปิดประเมินแรงงานบริษัทจาก LMS");
      const token=await companyToken();
      budget(req,true);
      const input=companyAssessmentInput(await json(req));
      if(input.action==="search")throw new OpsError(400,"กรุณาใช้หน้าค้นหาแรงงาน");
      const result=await requestLmsCompanyAssessment(token,input);
      if(input.action==="queue") {
        const queue=result.data as CompanyAssessmentSearch;
        if(!Array.isArray(queue.workers)||queue.workers.length>60)throw new OpsError(503,"คิวประเมินแรงงานบริษัทไม่พร้อม");
        return out({...queue,workers:queue.workers.filter(w=>w.projectId===result.lmsProjectId).map(w=>({...w,projectId:input.projectId}))});
      }
      return out(result.data);
    }
    if (action.startsWith("company-")) return await companyWrite(action,req);
    if (action==="preview") {
      budget(req);
      const ref=credential(await json(req));
      return out(await previewGuest(ref));
    }
    if (action==="search-workers") {
      if (!codeOnlyAssessmentEnabled()) return out({error:"ยังไม่เปิดช่องทางนี้"},404);
      const actor=await admin(true);
      budget(req,true);
      const b=await json(req);
      const input={projectId:str(b.projectId,128),query:str(b.query??"",72),employer:str(b.employer??"",140),exactEmployer:b.exactEmployer===true,kind:b.kind===undefined?undefined:kind(b.kind)};
      if(!companyAssessmentEnabled()||input.kind==="CONTRACTOR")return out(await searchManagedWorkers(actor,input));
      assertProjectAccess(actor,input.projectId);
      const project=await opsStore().get<OpsProject & {lmsSourceId?:string}>("projects",input.projectId);
      const routing=project?companyAssessmentRouting(project):"UNAVAILABLE";
      if(routing==="LEGACY")return out(await searchManagedWorkers(actor,input));
      if(routing==="UNAVAILABLE") {
        if(input.kind==="COMPANY")throw new OpsError(503,"โครงการนี้ยังเปิดทะเบียนแรงงานบริษัทจาก LMS ไม่ได้");
        return out({...await searchManagedWorkers(actor,{...input,kind:"CONTRACTOR"}),companyUnavailable:true});
      }
      const companyName=workerCompanyName({kind:"COMPANY",contractor:""})??"แรงงานบริษัท";
      const fold=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase("th");
      const filter=fold(input.employer);
      const matchesEmployer=!filter||(input.exactEmployer?fold(companyName)===filter:fold(companyName).includes(filter));
      const company=matchesEmployer?await requestLmsCompanyAssessment(await companyToken(),companyAssessmentInput({action:"search",projectId:input.projectId,query:input.query})):null;
      const canonical=company?.data as CompanyAssessmentSearch|undefined;
      if(canonical&&(!Array.isArray(canonical.workers)||canonical.workers.length>30)) throw new OpsError(503,"รายชื่อแรงงานบริษัทไม่พร้อม");
      const workers:ManagedWorkerChoice[]=(canonical?.workers??[]).filter(w=>w.projectId===company?.lmsProjectId).map(w=>({
        kind:"COMPANY",source:"LMS_COMPANY",workerId:w.workerId,projectId:input.projectId,projectName:company?.projectName??"",
        workerCode:w.code,workerName:w.name,companyName,hasPortrait:false,position:w.position,
      }));
      const existing=input.kind==="COMPANY"?{workers:[],employers:[],truncated:false}:
        await searchManagedWorkers(actor,{...input,kind:"CONTRACTOR"});
      const ordered=[...workers,...existing.workers].sort((a,b)=>Number(fold(b.workerCode)===fold(input.query))-Number(fold(a.workerCode)===fold(input.query))||
        a.workerName.localeCompare(b.workerName,"th")||a.workerCode.localeCompare(b.workerCode));
      return out({workers:ordered.slice(0,30),employers:[...new Set([companyName,...existing.employers])].sort((a,b)=>a.localeCompare(b,"th")),
        truncated:Boolean(canonical?.truncated||existing.truncated||ordered.length>30)});
    }
    if (action==="pick-by-code" || action==="submit-by-code") {
      if (!codeOnlyAssessmentEnabled()) return out({error:"ยังไม่เปิดช่องทางนี้"},404);
      budget(req);
      const actor=await currentActor();
      if (action==="pick-by-code") {
        const code=str((await json(req)).code,64);
        return out({worker:actor ? await previewManagedCode(actor,code) : null});
      }
      const f=await form(req), code=str(f.get("code"),64);
      const proposerEmployeeCode=str(f.get("proposerEmployeeCode"),64);
      const selected=f.has("targetId") || f.has("targetKind") || f.has("targetProjectId");
      if (selected && !actor) throw new OpsError(401,"กรุณาเข้าสู่ระบบก่อน");
      const target=selected ? {kind:kind(f.get("targetKind")),workerId:str(f.get("targetId"),128),projectId:str(f.get("targetProjectId"),128)} : undefined;
      if (target && actor) assertProjectAccess(actor,target.projectId);
      const subjectKind=f.has("subjectKind") ? kind(f.get("subjectKind")) : undefined;
      if(target?.kind==="COMPANY"&&companyAssessmentEnabled()) {
        const project=await opsStore().get<OpsProject & {lmsSourceId?:string}>("projects",target.projectId);
        if(project&&companyAssessmentRouting(project)!=="LEGACY")throw new OpsError(400,"กรุณาเลือกแรงงานบริษัทผ่านหน้าค้นหาอีกครั้ง");
      }
      const result=await submitByCode(code,{proposerEmployeeCode,skills:parsedScores(f),note:f.get("note"),photos:await cleanBatch(f)},actor,undefined,target,subjectKind);
      return out(result,202);
    }
    if (action==="submit") {
      budget(req);
      const f=await form(req), ref=credential(f), hasFile=f.get("photo")!==null;
      // Do not decode untrusted photos until the capability is checked. Submit rechecks atomically.
      if (hasFile) await previewGuest(ref);
      const result=await submitGuest(ref,{skills:parsedScores(f),note:f.get("note"),photos:await cleanBatch(f)});
      return out(result,201);
    }
    const who=await admin();
    if (action==="admin-photo") {
      const f=await form(req), raw=await cleanBatch(f);
      if (!raw.length) throw new OpsError(400,"กรุณาเลือกรูป");
      return out(await proposeAdminPhoto(who,{kind:kind(f.get("kind")),workerId:str(f.get("workerId"),128)},raw),201);
    }
    if (action==="create-worker-photo") {
      const f=await form(req), projectId=str(f.get("projectId"),128), category=kind(f.get("kind"));
      assertProjectAccess(who,projectId);
      assertLocalRosterIntake(category);
      const code=str(f.get("code"),64), name=str(f.get("name"),140), position=str(f.get("position"),100);
      const contractor=category==="CONTRACTOR" ? str(f.get("contractor"),140) : undefined;
      const picture=await cleanFile(f.get("photo"));
      if (!picture) throw new OpsError(400,"กรุณาถ่ายรูปหรือเลือกรูป");
      const worker=await createWorker(who,{kind:category,projectId,code,name,position,contractor},opsStore(),picture);
      return out({worker,photoPending:true},201);
    }
    const b=await json(req);
    if (action==="decide") {
      if (b.decision!=="APPROVE" && b.decision!=="REJECT") throw new OpsError(400,"คำตัดสินไม่ถูกต้อง");
      return out(await decideProposal(who,{id:str(b.id,128),requestId:str(b.requestId,60),decision:b.decision,skills:b.skills,note:b.note,keepPhotoIds:b.keepPhotoIds,coverPhotoId:b.coverPhotoId}));
    }
    const ref={kind:kind(b.kind),workerId:str(b.workerId,128)};
    if (action==="issue") return out(await issueAccess(who,ref),201);
    if (action==="revoke") return out(await revokeAccess(who,ref));
    return out({error:"ไม่พบคำสั่ง"},404);
  } catch(e){ return error(e); }
}
