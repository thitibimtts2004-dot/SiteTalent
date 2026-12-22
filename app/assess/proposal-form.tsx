"use client";

import Link from "next/link";
import RoleGuideLink from "@/components/RoleGuideLink";
import SearchWorkers from "./search-workers";
import { useEffect, useRef, useState, type FormEvent } from "react";
import AssessmentPhotoAttachments, { PersonaIcon } from "@/components/AssessmentPhotoAttachments";
import { SiteTalentBrand, SiteTalentMark } from "@/components/SiteTalentBrand";
import type { CompanyAssessmentDetails } from "@/lib/assessment/company-contract";
import { assessmentRequest } from "@/lib/assessment/client";
import { type AssessCredential, type ManagedWorkerChoice, type ProposeResult, type ScorePatch, type WorkerPhotoPreview } from "@/lib/assessment/contracts";
import { SKILLS } from "@/lib/skills";
import { SKILL_STATUS_LABELS } from "@/lib/skillStatus";

const field="mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-violet-700 focus:ring-2 focus:ring-violet-700/25";
const button="inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700 disabled:opacity-50";
const primary=button+" bg-violet-700 text-white hover:bg-violet-800";
const subtle=button+" border border-slate-300 bg-white text-slate-800 hover:bg-slate-50";
const blank:AssessCredential={kind:"COMPANY",code:"",accessCode:""};

function FlowSteps({index,codeOnly}:{index:1|2|3;codeOnly:boolean}) {
  return <ol aria-label="ขั้นตอนการเสนอ" className="mb-5 grid grid-cols-3 gap-1 text-center text-xs sm:text-sm">
    {[codeOnly?"เลือกแรงงาน":"ยืนยันแรงงาน","ใส่ข้อเสนอ","ส่งสำเร็จ"].map((name,i)=><li key={name} aria-current={index===i+1?"step":undefined}
      className={"rounded-lg px-1 py-2 font-semibold "+(index===i+1?"bg-violet-100 text-violet-950":"bg-slate-50 text-slate-600")}>
      {i+1}. {name}
    </li>)}
  </ol>;
}

type Selection = {identityHint?: string; projectName?: string; worker?: ManagedWorkerChoice | null; companyRevision?: Pick<CompanyAssessmentDetails,"revision"|"workerVersion">};
function WorkerAvatar({worker}:{worker?:WorkerPhotoPreview|null}) {
  const [failed,setFailed]=useState(false);
  return <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-violet-200 bg-white text-violet-700">
    {worker?.hasPortrait&&!failed?
      // eslint-disable-next-line @next/next/no-img-element
      <img src={"/api/assessment/portrait?"+new URLSearchParams({kind:worker.kind,workerId:worker.workerId})}
        alt="รูปแรงงานที่อนุมัติแล้ว" onError={()=>setFailed(true)} className="h-full w-full object-cover"/> :
      <span role="img" aria-label="ไอคอนแรงงาน"><PersonaIcon/></span>}
  </div>;
}

export default function ProposalForm({codeOnly,managed,assessorOnly,projects,defaultProjectId,canonicalCompany=false,companyAllActive=false,companyInbox=false}:{canonicalCompany?:boolean;companyAllActive?:boolean;companyInbox?:boolean;codeOnly:boolean;managed:boolean;assessorOnly?:boolean;defaultProjectId?:string;projects:{id:string;name:string}[]}) {
  const [credential,setCredential]=useState<AssessCredential>(blank);
  const [proposer,setProposer]=useState("");
  const [subjectKind,setSubjectKind]=useState<AssessCredential["kind"]|"">("");
  const [companySource,setCompanySource]=useState<"LMS"|"LEGACY">("LMS");
  const [guestProject,setGuestProject]=useState("");
  const [searchOpen,setSearchOpen]=useState(false);
  const [selectedWorker,setSelectedWorker]=useState<ManagedWorkerChoice|null>(null);
  const [pickedWorker,setPickedWorker]=useState<Selection|null>(null);
  const [scores,setScores]=useState<ScorePatch>({});
  const [photos,setPhotos]=useState<File[]>([]);
  const [result,setResult]=useState<ProposeResult|{received:true;companyInbox?:true}|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const start=useRef<HTMLInputElement>(null);
  const picked=useRef<HTMLHeadingElement>(null);
  const sent=useRef<HTMLHeadingElement>(null);
  const count=Object.keys(scores).length;
  const companySelection=pickedWorker?.worker?.source==="LMS_COMPANY";
  const anonymousCompany=codeOnly&&!managed&&companyInbox&&subjectKind==="COMPANY"&&companySource==="LMS";
  const noPhotos=companySelection||anonymousCompany;
  useEffect(()=>{if(pickedWorker)picked.current?.focus();if(result)sent.current?.focus();},[pickedWorker,result]);
  useEffect(()=>{
    const clear=()=>{setCredential(blank);setProposer("");setSubjectKind("");setCompanySource("LMS");setGuestProject("");setSelectedWorker(null);setSearchOpen(false);setPickedWorker(null);setScores({});setPhotos([]);setResult(null);};
    window.addEventListener("pagehide",clear);
    return()=>window.removeEventListener("pagehide",clear);
  },[]);

  function reset(){setCredential(blank);setProposer("");setSubjectKind("");setCompanySource("LMS");setGuestProject("");setSelectedWorker(null);setSearchOpen(false);setPickedWorker(null);setScores({});setPhotos([]);setResult(null);setError("");requestAnimationFrame(()=>start.current?.focus());}
  async function check(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    try{
      if(codeOnly) {
        const code=anonymousCompany?credential.code.trim():credential.code.trim().normalize("NFKC");
        const employee=anonymousCompany?proposer.trim():proposer.trim().normalize("NFKC");
        if(!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}._ -]*$/u.test(employee)||employee.length>64) throw new Error("กรอกรหัสพนักงานผู้เสนอให้ถูกต้อง");
        if(!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}._ -]*$/u.test(code)||code.length>64) throw new Error("กรอกรหัสแรงงานที่ถูกประเมินให้ถูกต้อง");
        if(anonymousCompany&&!/^[A-Za-z0-9_-]{1,128}$/.test(guestProject.trim()))throw new Error("กรอกรหัสโครงการให้ถูกต้อง");
        // No directory lookup at all for signed-out guests.
        const selection:Selection=managed ? (selectedWorker?.workerCode===code ? {worker:selectedWorker} : await assessmentRequest<{worker:ManagedWorkerChoice|null}>("pick-by-code",{code})) : {};
        if(managed && !selection.worker) throw new Error(canonicalCompany?
          "ไม่พบรหัสที่ตรงกัน หากเป็นแรงงานบริษัทจากทะเบียน LMS ให้เลือกจาก «ค้นหาแรงงาน»":
          "ไม่พบรหัสในไซต์ที่ดูแล หรือรหัสซ้ำ กรุณาตรวจสอบทะเบียน");
        if(selection.worker?.source==="LMS_COMPANY") {
          const {workerId,projectId}=selection.worker;
          const detail=await assessmentRequest<CompanyAssessmentDetails>("company-skill",{action:"details",workerId,projectId});
          if(!detail.canPropose||detail.pending)throw new Error("ยังเสนอคะแนนไม่ได้ อาจมีข้อเสนอรอตรวจหรืออยู่ระหว่างโอน");
          selection.companyRevision={revision:detail.revision,workerVersion:detail.workerVersion};
        }
        setCredential({...credential,code});
        setPickedWorker(selection);
      } else {
        const r=await assessmentRequest<{identityHint:string;projectName:string}>("preview",credential);
        setPickedWorker(r);
      }
    }
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    try{
      const note=new FormData(e.currentTarget).get("note")??"";
      if(anonymousCompany) {
        await assessmentRequest<{received:true}>("company-inbox-submit",{
          projectId:guestProject.trim(),workerCode:credential.code,proposerEmployeeCode:proposer.trim(),skills:scores,note,
        });
        setCredential(blank);setProposer("");setSubjectKind("");setCompanySource("LMS");setGuestProject("");setSelectedWorker(null);setSearchOpen(false);setPickedWorker(null);setScores({});setPhotos([]);setResult({received:true,companyInbox:true});
        return;
      }
      if(companySelection&&pickedWorker?.worker&&pickedWorker.companyRevision) {
        const {workerId,projectId}=pickedWorker.worker;
        await assessmentRequest<CompanyAssessmentDetails>("company-skill",{
          action:"propose",workerId,projectId,...pickedWorker.companyRevision,skills:scores,note,proposerEmployeeCode:proposer.trim(),
        });
        setCredential(blank);setProposer("");setSubjectKind("");setCompanySource("LMS");setGuestProject("");setSelectedWorker(null);setSearchOpen(false);setPickedWorker(null);setScores({});setPhotos([]);setResult({skills:true,photo:false});
        return;
      }
      if(companySelection) throw new Error("กรุณาเลือกแรงงานบริษัทอีกครั้งก่อนส่ง");
      const form=new FormData();
      if(codeOnly){
        form.set("code",credential.code);
        form.set("proposerEmployeeCode",proposer);
        if (!managed&&subjectKind) form.set("subjectKind",subjectKind);
        if (pickedWorker?.worker) {
          form.set("targetId",pickedWorker.worker.workerId);
          form.set("targetKind",pickedWorker.worker.kind);
          form.set("targetProjectId",pickedWorker.worker.projectId);
        }
      }
      else for(const [k,v] of Object.entries(credential))form.set(k,v);
      form.set("skills",JSON.stringify(scores));
      form.set("note",note);
      for(const photo of photos)form.append("photo",photo);
      const response=await assessmentRequest<ProposeResult|{received:true}>(codeOnly?"submit-by-code":"submit",form);
      setCredential(blank);setProposer("");setSubjectKind("");setCompanySource("LMS");setGuestProject("");setSelectedWorker(null);setSearchOpen(false);setPickedWorker(null);setScores({});setPhotos([]);setResult(response);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const inputStage=!pickedWorker&&!result;
  const canBrowse=codeOnly&&managed&&projects.length>0;
  return <main className={"flex min-h-[100svh] w-full justify-center bg-[#f2f0f8] px-3 py-6 sm:px-8 sm:py-10 "+(inputStage?"items-start sm:items-center":"items-start")}>
    {searchOpen&&managed&&codeOnly&&<SearchWorkers projects={projects} defaultProjectId={defaultProjectId} initialQuery={credential.code} close={()=>setSearchOpen(false)} select={worker=>{
      setSelectedWorker(worker);setCredential(old=>({...old,code:worker.workerCode}));setSearchOpen(false);
    }}/>}
    <div className={"w-full rounded-3xl border border-violet-100 bg-white shadow-[0_22px_65px_-34px_rgba(44,28,87,0.36)] "+(inputStage?"max-w-5xl overflow-hidden lg:grid lg:min-h-[552px] lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1.07fr)]":"max-w-6xl")}>
      <aside aria-label="เกี่ยวกับ SiteTalent" className={"relative flex gap-3 overflow-hidden border-b border-violet-100 bg-violet-50 px-5 py-5 text-slate-950 sm:px-8 lg:bg-[#2b1b51] lg:text-white "+(inputStage?"flex-col lg:px-10 lg:py-10":"flex-wrap items-center justify-between rounded-t-3xl lg:px-8")}>
        <SiteTalentBrand />
        {inputStage&&<><div className="relative z-10 mt-12 hidden lg:block">
          <p className="mb-3 text-sm font-semibold text-violet-200">สำหรับผู้ประเมินหน้างาน</p>
          <p className="text-[32px] font-bold leading-snug">ส่งคะแนนหรือรูป<br/>ให้ผู้ดูแลไซต์ตรวจ</p>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-violet-100">{codeOnly?"กรอกรหัสพนักงานผู้เสนอและรหัสแรงงานที่ถูกประเมิน เลือกส่งคะแนน รูป หรือส่งทั้งสองอย่างได้เลย":"ไม่ต้องมีบัญชี ยืนยันแรงงานก่อน แล้วเลือกส่งเฉพาะคะแนน เฉพาะรูป หรือส่งทั้งสองพร้อมกัน"}</p>
        </div><div className="hidden lg:block"><SiteTalentMark gridId="site-assess-grid"/></div></>}
        <div className="relative z-10 flex min-w-0 flex-wrap items-center gap-x-3">
        <Link href={managed?(assessorOnly?"/account":"/operations"):"/login?next=%2Fassess"} prefetch={false}
          className="relative z-10 inline-flex min-h-11 items-center self-start rounded-lg px-1 text-sm font-semibold text-violet-800 underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-violet-700 lg:text-violet-100">
          {managed?(assessorOnly?"บัญชีของฉัน":"กลับไปจัดการแรงงาน"):"สำหรับผู้ดูแล: เข้าสู่ระบบ"}
        </Link>
        <RoleGuideLink audience="assessor" className="text-violet-800 focus-visible:outline-violet-700 lg:text-violet-100 lg:focus-visible:outline-violet-200" />
        </div>
      </aside>
      <section aria-labelledby="assess-title" className={"min-w-0 px-5 py-5 sm:px-8 "+(inputStage?"flex flex-col justify-center lg:px-14 lg:py-9":"sm:py-7")}>
        <p className="text-xs font-semibold text-violet-800">{managed?(assessorOnly?"เข้าสู่ระบบแล้ว · ผู้เสนอประเมิน":"เข้าสู่ระบบแล้ว · ผู้ดูแลโครงการ"):"ไม่ต้องเข้าสู่ระบบ"}</p>
        <h1 id="assess-title" className="mb-4 mt-1 text-[24px] font-bold leading-tight text-slate-950 sm:text-[30px]">เสนอประเมินทักษะแรงงาน</h1>
        <FlowSteps index={result?3:pickedWorker?2:1} codeOnly={codeOnly}/>
        {error&&<p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-950">{error}</p>}
        {result?<div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <h2 ref={sent} tabIndex={-1} className="text-xl font-bold text-emerald-950">{"received" in result?"ส่งคำขอแล้ว":"ส่งข้อเสนอแล้ว"}</h2>
          {"received" in result ? <p>{result.companyInbox?"รับคำขอส่งข้อเสนอแล้ว ยังไม่ได้ยืนยันว่ารหัสตรงกับทะเบียน ผู้ดูแลจะตรวจเฉพาะรายการที่เข้าคิวได้":"ถ้ารหัสตรงกับทะเบียนและรับรายการได้ ผู้ดูแลไซต์จะตรวจข้อเสนอให้"}</p> : <>
            {result.skills&&<p>คะแนนทักษะ: รอผู้ดูแลอนุมัติ</p>}
            {result.photo&&<p>รูปแรงงาน: รอผู้ดูแลอนุมัติ</p>}
          </>}
          <p className="text-sm text-slate-700">ทะเบียนจริงยังไม่เปลี่ยนจนกว่าผู้ดูแลจะตรวจแต่ละรายการ</p>
          <button className={subtle} onClick={reset}>เริ่มใหม่</button>
        </div>:pickedWorker?<form onSubmit={submit} className="space-y-4">
          <header className="flex items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50 p-4">
            {codeOnly&&<WorkerAvatar key={pickedWorker.worker?.workerId??credential.code} worker={pickedWorker.worker}/>}
            <div className="min-w-0">
              <h2 ref={picked} tabIndex={-1} className="break-words text-lg font-bold text-violet-950">
                {pickedWorker.worker?.workerName??(pickedWorker.projectName?"โครงการ: "+pickedWorker.projectName:"รหัสแรงงานที่ถูกประเมิน: "+credential.code)}
              </h2>
              <p className="mt-1 break-words text-sm text-violet-950">
                {pickedWorker.worker?`${credential.code} · ${pickedWorker.worker.projectName}`:codeOnly?
                  "ตรวจรหัสแรงงานให้ตรงก่อนส่ง ระบบจะไม่แสดงชื่อหรือรูปจากทะเบียน":
                  `รหัสแรงงาน ${credential.code} · ชื่อขึ้นต้น ${pickedWorker.identityHint}`}
              </p>
              {pickedWorker.worker&&<dl className="mt-2 text-sm text-violet-950 sm:flex sm:flex-wrap sm:gap-x-2">
                <dt className="font-semibold">บริษัทที่สังกัด:</dt>
                <dd className="min-w-0 break-words">{pickedWorker.worker.companyName??"ยังไม่ได้ระบุ"}</dd>
                <dt className="font-semibold">ตำแหน่ง:</dt><dd className="min-w-0 break-words">{pickedWorker.worker.position||"ยังไม่ได้ระบุ"}</dd>
              </dl>}
            </div>
          </header>
          {!noPhotos&&<nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="เลือกสิ่งที่ต้องการส่ง">
            <a href="#guest-scores" className={subtle}>ไปที่คะแนนทักษะ</a>
            <a href="#guest-photo" className={subtle}>ไปที่แนบรูป</a>
            <span className="text-xs text-slate-600">ส่งอย่างเดียวหรือส่งพร้อมกันได้</span>
          </nav>}
          {noPhotos&&<p className="rounded-lg bg-violet-50 p-2 text-sm">แบบนี้ใช้เสนอคะแนนแรงงานบริษัท รูปแรงงานจัดการแยกผ่านเมนูจัดการรูปของผู้ดูแล</p>}
          {anonymousCompany&&<p className="text-sm text-slate-600">รหัสโครงการที่ระบุ: {guestProject} · ไม่แสดงชื่อหรือรูปจากทะเบียน ผู้ดูแลจะตรวจรหัสก่อนบันทึก</p>}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(255px,0.52fr)]">
            {!noPhotos&&<section id="guest-photo" aria-labelledby="photo-title" tabIndex={-1} className="space-y-2 rounded-2xl border border-violet-200 bg-violet-50/50 p-4 lg:col-start-2 lg:row-start-1">
              <h3 id="photo-title" className="font-semibold text-violet-950">เสนอรูปแรงงาน (ไม่บังคับ)</h3>
              <p className="text-sm leading-relaxed text-slate-700">แนบได้ครั้งละ 3 รูป ใช้เฉพาะรูปที่ได้รับอนุญาต ไม่แนบบัตรหรือเอกสารส่วนตัว</p>
              <AssessmentPhotoAttachments files={photos} change={setPhotos} disabled={busy} buttonClass={subtle} label={photos.length?"แนบรูปเพิ่ม":"เลือกรูป"} onError={setError}/>
              <p className="text-xs text-slate-600">ผู้ดูแลไซต์เท่านั้นที่เห็นรูป</p>
            </section>}
            <div id="guest-scores" tabIndex={-1} className="space-y-3 lg:col-start-1 lg:row-start-1">
              <fieldset className="min-w-0 rounded-2xl border border-slate-200 px-3 pb-3 sm:px-4">
                <legend className="px-1 font-semibold">คะแนนที่ต้องการเสนอ</legend>
                <p className="mt-1 text-sm text-slate-600">กรอกเฉพาะทักษะที่ประเมินจริง ถ้าไม่เสนอให้เว้นไว้ ส่วน 0 หมายถึงทำไม่ได้</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">{SKILLS.map(({id,label})=><label key={id} className="min-w-0 rounded-xl border border-slate-200 p-2 text-sm font-medium">
                  {label}
                  <select aria-label={label} className={field} value={scores[id]??""} disabled={busy} onChange={e=>{const v=e.target.value;setScores(old=>{
                    const next={...old}; if(v==="")delete next[id];else next[id]=Number(v) as 0|1|2; return next;
                  });}}>
                    <option value="">ไม่เสนอ (คงเดิม)</option>
                    {[0,1,2].map(v=><option key={v} value={v}>{SKILL_STATUS_LABELS[String(v) as "0"|"1"|"2"]}</option>)}
                  </select>
                </label>)}</div>
              </fieldset>
              <label className="block text-sm font-medium">หมายเหตุสำหรับคะแนน
                <textarea className={field} name="note" rows={2} maxLength={300} placeholder="เช่น อธิบายงานที่สังเกต ไม่ใส่เลขบัตรหรือข้อมูลติดต่อ" />
              </label>
            </div>
          </div>
          <div className="sticky bottom-0 z-10 -mx-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-5 py-3 shadow-[0_-12px_22px_-21px_#334155] sm:-mx-8 sm:px-8">
            <p className="w-full text-xs font-medium text-slate-700 sm:w-auto" role="status">จะส่ง {count} ทักษะ · {photos.length?`มีรูปแนบ ${photos.length} รูป`:"ไม่ได้แนบรูป"}</p>
            <div className="flex flex-wrap gap-2">
              <button className={primary} disabled={busy||(!count&&(noPhotos||!photos.length))}>{busy?"กำลังส่ง…":"ส่งให้ผู้ดูแลตรวจ"}</button>
              <button type="button" className={subtle} disabled={busy} onClick={reset}>เลือกแรงงานใหม่</button>
            </div>
          </div>
        </form>:<form onSubmit={check} className="space-y-3">
          {!codeOnly&&<label className="block text-sm font-medium">ประเภทแรงงาน
            <select className={field} value={credential.kind} onChange={e=>setCredential({...credential,kind:e.target.value as AssessCredential["kind"]})}>
              <option value="COMPANY">แรงงานบริษัท</option><option value="CONTRACTOR">แรงงานผู้รับเหมา</option>
            </select>
          </label>}
          <div>
            <label htmlFor="assess-subject-code" className="block text-sm font-medium">{codeOnly?"รหัสแรงงานที่ถูกประเมิน":"รหัสแรงงาน"}</label>
            <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
              <input id="assess-subject-code" ref={start} className={field+" sm:flex-1"} value={credential.code} onChange={e=>{setSelectedWorker(null);setCredential({...credential,code:e.target.value});}} onDoubleClick={canBrowse&&!busy?()=>setSearchOpen(true):undefined} onKeyDown={e=>{if(canBrowse&&!busy&&e.key==="ArrowDown"){e.preventDefault();setSearchOpen(true);}}} required maxLength={64} autoComplete="off" autoCapitalize={companyInbox&&!managed?"none":"characters"} autoCorrect={companyInbox&&!managed?"off":undefined} spellCheck={false}/>
              {canBrowse&&<button type="button" className={subtle+" shrink-0"} onClick={()=>setSearchOpen(true)} disabled={busy}>ค้นหาแรงงาน</button>}
            </div>
          </div>
          {codeOnly&&!managed&&<div className="rounded-xl border border-violet-200 bg-violet-50 p-3">
            <p className="text-sm font-semibold text-violet-950">จำรหัสแรงงานไม่ได้?</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-700">ทีมงานที่มีสิทธิ์ค้นชื่อและเปิดการ์ดแรงงานของโครงการได้หลังเข้าสู่ระบบ จากนั้นกลับมาหน้านี้แล้วกด «ค้นหาแรงงาน»</p>
            <Link href="/login?next=%2Fassess" prefetch={false} className={subtle+" mt-2"}>เข้าสู่ระบบเพื่อค้นหาแรงงาน</Link>
          </div>}
          {canonicalCompany&&!managed&&!companyInbox&&<p className="rounded-xl bg-violet-50 p-3 text-sm text-violet-950">ถ้าต้องการประเมินแรงงานบริษัท{companyAllActive?"จากทะเบียน LMS":"ในโครงการนำร่อง"} <Link href="/login?next=%2Fassess" className="font-semibold underline">กรุณาเข้าสู่ระบบ</Link> แล้วเลือกแรงงานจากทะเบียน ผู้รับเหมาและโครงการที่ยังใช้ทะเบียนเดิมส่งด้วยรหัสได้ตามเดิม</p>}
          {canonicalCompany&&managed&&<p className="text-xs text-slate-600">สำหรับแรงงานบริษัท{companyAllActive?"จากทะเบียน LMS":"ในโครงการนำร่อง"} กรุณากด «ค้นหาแรงงาน» แล้วเลือกจากโครงการที่ดูแล</p>}
          {codeOnly&&!managed&&<label className="block text-sm font-medium">ประเภทแรงงานที่ถูกประเมิน (ถ้าทราบ)
            <select className={field} value={subjectKind} onChange={e=>setSubjectKind(e.target.value as AssessCredential["kind"]|"")}>
              <option value="">ไม่ระบุ</option><option value="COMPANY">แรงงานบริษัท</option><option value="CONTRACTOR">แรงงานผู้รับเหมา</option>
            </select>
          </label>}
          {codeOnly&&!managed&&companyInbox&&<p className="text-sm text-violet-950">ถ้าเป็นแรงงานบริษัทจาก LMS ให้เลือก «แรงงานบริษัท» และกรอกรหัสโครงการก่อนส่ง ผู้รับเหมาส่งด้วยรหัสได้เหมือนเดิม</p>}
          {codeOnly&&!managed&&companyInbox&&subjectKind==="COMPANY"&&<div className="space-y-2 rounded-xl bg-violet-50 p-3">
            <label className="block text-sm font-medium">ทะเบียนของแรงงานบริษัท
              <select className={field} value={companySource} onChange={e=>{setCompanySource(e.target.value==="LEGACY"?"LEGACY":"LMS");setGuestProject("");}}>
                <option value="LMS">ทะเบียน LMS</option><option value="LEGACY">ทะเบียนเดิมที่ยังไม่เชื่อม LMS</option>
              </select>
            </label>
            {companySource==="LMS"&&<><label className="block text-sm font-medium">รหัสโครงการ
              <input className={field} value={guestProject} onChange={e=>setGuestProject(e.target.value)} required maxLength={128} placeholder="เช่น P003" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}/>
            </label><p className="text-xs text-slate-700">ใช้รหัสโครงการและรหัสแรงงานตามที่ได้รับ รวมตัวพิมพ์เล็กและใหญ่ หน้านี้ไม่ค้นชื่อหรือยืนยันว่ารหัสตรงกับทะเบียน</p></>}
          </div>}
          {selectedWorker&&<p className="text-sm text-slate-700">เลือก: {selectedWorker.workerName} · {selectedWorker.projectName}</p>}
          {codeOnly&&<><label className="block text-sm font-medium">รหัสพนักงานผู้เสนอ
            <input className={field} value={proposer} onChange={e=>setProposer(e.target.value)} required maxLength={64} autoComplete="off" autoCapitalize={companyInbox&&!managed?"none":undefined} autoCorrect={companyInbox&&!managed?"off":undefined} spellCheck={false} aria-describedby="proposer-help"/>
          </label><p id="proposer-help" className="text-xs text-slate-600">ไม่ต้องขอรหัสจากผู้ดูแล รหัสนี้เป็นข้อมูลที่ผู้เสนอระบุ ไม่ใช่การยืนยันตัวตน ผู้ดูแลยังต้องตรวจข้อเสนอก่อนบันทึกผล</p></>}
          {!codeOnly&&<><label className="block text-sm font-medium">รหัสจากผู้ดูแลไซต์
            <input className={field} value={credential.accessCode} onChange={e=>setCredential({...credential,accessCode:e.target.value})} type="password" required maxLength={80} autoComplete="off" spellCheck={false} aria-describedby="guest-code-help"/>
          </label>
          <p id="guest-code-help" className="rounded-lg bg-violet-50 p-2 text-xs leading-relaxed text-violet-950">รหัสนี้คนละตัวกับรหัสแรงงาน ใช้ส่งข้อเสนอได้หนึ่งครั้งหรือหมดอายุใน 24 ชั่วโมง หากยังไม่มี ให้ขอจากผู้ดูแลไซต์</p></>}
          <button className={primary+" w-full"} disabled={busy}>{busy?"กำลังตรวจสอบ…":codeOnly?"ไปที่แบบเสนอ":"ยืนยันรหัสแรงงาน"}</button>
        </form>}
      </section>
    </div>
  </main>;
}
