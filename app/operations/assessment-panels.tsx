"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import AssessmentPhotoAttachments from "@/components/AssessmentPhotoAttachments";
import { assessmentRequest } from "@/lib/assessment/client";
import { MAX_WORKER_PHOTOS, PROPOSAL_PAGE_SIZE, type PortraitGallery, type Proposal, type ProposalType, type ScorePatch } from "@/lib/assessment/contracts";
import { skillLabel } from "@/lib/skills";
import { skillStatusLabel } from "@/lib/skillStatus";
import type { Worker, WorkerKind } from "@/lib/workforce/types";

const button="inline-flex min-h-11 items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-violet-700 focus-visible:ring-offset-2 disabled:opacity-50";
const primary=button+" bg-violet-700 text-white hover:bg-violet-800";
const secondary=button+" border border-slate-300 bg-white text-slate-800 hover:bg-slate-50";
const field="mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-violet-700 focus:ring-2 focus:ring-violet-700/25";
const kindText={COMPANY:"แรงงานบริษัท",CONTRACTOR:"แรงงานผู้รับเหมา"};
const typeText={SKILLS:"คิวคะแนนทักษะ",PHOTO:"คิวรูปแรงงาน"};
function report(e: unknown){return e instanceof Error?e.message:"ดำเนินการไม่ได้";}
const apiImage=(type:string,query:Record<string,string>)=>"/api/assessment/"+type+"?"+new URLSearchParams(query);
const photoFrame="flex min-h-40 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center sm:min-h-44";
function Symbol({type}:{type:"photo"|"scores"|"key"}){
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {type==="photo"?<><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m21 16-5-5-6 6-2-2-4 4"/></>:
      type==="scores"?<><path d="m4 6 2 2 4-4m-6 8 2 2 4-4m-6 8 2 2 4-4m3-9h7m-7 6h7m-7 6h7"/></>:
      <><circle cx="7" cy="9" r="4"/><path d="m10 12 8 8 2-2-2-2 2-2"/></>}
  </svg>;
}
function PhotoPanel({title,description,children,featured=false}:{title:string;description:string;children:ReactNode;featured?:boolean}){
  return <section className={"min-w-0 space-y-3 rounded-2xl border p-3 sm:p-4 "+(featured?"border-violet-200 bg-violet-50/50":"border-slate-200 bg-slate-50")}>
    <header className="space-y-1">
      <h3 className={"flex items-center gap-2 font-semibold "+(featured?"text-violet-950":"text-slate-900")}><Symbol type="photo"/>{title}</h3>
      <p className="text-xs leading-relaxed text-slate-600">{description}</p>
    </header>
    {children}
  </section>;
}
function ImagePreview({src,label,onReady,missingText,lazy=false,compact=false}:{src:string;label:string;onReady?:()=>void;missingText?:string;lazy?:boolean;compact?:boolean}){
  const [state,setState]=useState<"loading"|"ready"|"missing">("loading");
  const frame=compact?"flex min-h-24 items-center justify-center rounded-lg border border-slate-200 bg-white p-1 text-center":photoFrame;
  if(state==="missing")return <div className={frame}><p role="status" className="text-sm text-slate-700">{missingText??"เปิดรูปไม่ได้ กรุณาตรวจสิทธิ์หรือรีเฟรช"}</p></div>;
  // Use the scoped, no-store endpoint directly, never a public CDN/image optimizer URL.
  return <div className={frame+" relative overflow-hidden"} aria-busy={state==="loading"}>
    {state==="loading"&&<p role="status" className="absolute inset-0 grid place-items-center bg-white text-sm text-slate-700">กำลังเปิดรูป…</p>}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={src} loading={lazy?"lazy":"eager"} onError={()=>setState("missing")} onLoad={e=>{if(e.currentTarget.naturalWidth){setState("ready");onReady?.();}}} alt={label}
      className={(compact?"h-24":"h-32 sm:h-40")+" w-full max-w-full rounded-lg bg-slate-50 object-contain"} />
  </div>;
}

type PhotoWorker=Pick<Worker,"id"|"kind"|"status"|"hasPortrait"|"pendingTransferId">;
type WorkerPhotoTransport={
  gallery:()=>Promise<PortraitGallery>;
  portrait:(photoId:string)=>string;
  upload:(files:readonly File[])=>Promise<unknown>;
};
export function WorkerAssessmentTools({worker:w,codeOnly,photoTransport,pending=false,onBusyChange}:{
  worker:PhotoWorker;codeOnly:boolean;photoTransport?:WorkerPhotoTransport;pending?:boolean;onBusyChange?:(busy:boolean)=>void;
}){
  const [access,setAccess]=useState("");
  const [expires,setExpires]=useState("");
  const [note,setNote]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [files,setFiles]=useState<File[]>([]);
  const [gallery,setGallery]=useState<PortraitGallery|null>(null);
  const ref={kind:w.kind,workerId:w.id}, canChange=w.status==="ACTIVE"&&!w.pendingTransferId;
  useEffect(()=>{
    const clear=()=>{setAccess("");setExpires("");setGallery(null);setFiles([]);};
    window.addEventListener("pagehide",clear);
    return ()=>window.removeEventListener("pagehide",clear);
  },[]);
  async function perform(work:()=>Promise<void>){
    setBusy(true);onBusyChange?.(true);setError("");setNote("");
    try{await work();}catch(e){setError(report(e));}finally{setBusy(false);onBusyChange?.(false);}
  }
  async function upload(e:FormEvent<HTMLFormElement>){
    e.preventDefault(); if(busy||pending||!files.length) return;
    await perform(async()=>{
      if (photoTransport) await photoTransport.upload(files);
      else {
        const body=new FormData();body.set("kind",w.kind);body.set("workerId",w.id);for(const file of files)body.append("photo",file);
        await assessmentRequest("admin-photo",body);
      }
      setFiles([]);
      setNote("ส่งรูปเข้าคิวแล้ว รูปเดิมจะไม่เปลี่ยนจนกว่าจะอนุมัติที่คิวรูปแรงงาน");
    });
  }
  return <div className="space-y-4">
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-950">{error}</p>}
    {note&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950">{note}</p>}
    <div className={canChange?"grid gap-3 sm:grid-cols-2":"grid gap-3"}>
      <PhotoPanel title="รูปที่อนุมัติแล้ว" description="รูปหลักแสดงในทะเบียน คลังรูปเปิดได้เฉพาะผู้ดูแลไซต์">
        {gallery?<div className="space-y-2">
          <p className="text-sm font-semibold text-violet-950">เก็บไว้ {gallery.ids.length}/{MAX_WORKER_PHOTOS} รูป</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{gallery.ids.map((id,i)=><figure key={id} className="min-w-0">
            <ImagePreview src={photoTransport?photoTransport.portrait(id):apiImage("portrait",{...ref,photoId:id})} label={id===gallery.coverId?"รูปปัจจุบันของแรงงาน":`รูปในคลังที่ ${i+1}`} lazy={i>1} />
            <figcaption className="mt-1 text-xs">{id===gallery.coverId?"รูปหลัก":`รูปในคลังที่ ${i+1}`}</figcaption>
          </figure>)}</div>
        </div>:<div className={photoFrame}>{w.hasPortrait?
            <button className={secondary} type="button" disabled={busy} onClick={()=>void perform(async()=>{
              setGallery(await (photoTransport?photoTransport.gallery():assessmentRequest<PortraitGallery>("gallery?"+new URLSearchParams(ref))));
            })}>เปิดรูปปัจจุบัน</button>:
            <p className="text-sm text-slate-600">ยังไม่มีรูปที่อนุมัติ</p>}</div>}
      </PhotoPanel>
      {canChange&&<PhotoPanel featured title="แนบรูปจากหน้าผู้ดูแล" description="รูปจะรออนุมัติในคิวรูปแรงงาน ไม่แทนรูปเดิมทันที">
        {pending?<p role="status" className="text-sm text-amber-900">มีรูปชุดก่อนหน้ารอตรวจ เปิดข้อเสนอด้านล่างก่อนส่งรูปเพิ่ม</p>:<form onSubmit={upload} className="space-y-2">
          <AssessmentPhotoAttachments files={files} change={next=>{setFiles(next);setNote("");}} disabled={busy}
            buttonClass={secondary} firstPreviewAlt="ตัวอย่างไฟล์แนบจากเครื่อง" label={files.length?"แนบรูปเพิ่ม":"เลือกรูปจากเครื่อง"} onError={setError}/>
          <button className={primary+" w-full sm:w-auto"} disabled={busy||!files.length}>ส่งรูปเข้าคิวตรวจ</button>
        </form>}
      </PhotoPanel>}
    </div>
    {canChange&&!codeOnly&&<section className="space-y-3 rounded-2xl border border-slate-200 p-4">
      <h3 className="flex items-center gap-2 font-semibold text-slate-900"><Symbol type="key"/>ให้ผู้ประเมินส่งข้อเสนอโดยไม่ต้องมีบัญชี</h3>
      <p className="text-sm leading-relaxed text-slate-600">ส่งรหัสแรงงานพร้อมรหัสจากผู้ดูแลไซต์ให้ผู้ประเมินโดยตรง เพื่อป้องกันการส่งข้อเสนอผิดคน รหัสใช้ส่งได้ครั้งเดียวหรือหมดอายุใน 24 ชั่วโมง ออกรหัสใหม่แล้วรหัสเดิมใช้ไม่ได้</p>
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy} onClick={()=>void perform(async()=>{
          const grant=await assessmentRequest<{accessCode:string;expires:string}>("issue",ref);
          setAccess(grant.accessCode);setExpires(grant.expires);
        })}>{access?"ออกรหัสใหม่":"ออกรหัสเสนอครั้งเดียว"}</button>
        <button className={secondary} disabled={busy} onClick={()=>void perform(async()=>{
          await assessmentRequest("revoke",ref);setAccess("");setExpires("");setNote("ยกเลิกรหัสที่ค้างไว้แล้ว");
        })}>ยกเลิกรหัสค้าง</button>
      </div>
      {access&&<div className="space-y-2 rounded-xl bg-violet-50 p-3">
        <label className="block text-sm font-semibold">รหัสเสนอครั้งเดียวที่ออกให้
          <input readOnly className={field+" font-mono"} value={access} onFocus={e=>e.target.select()}/>
        </label>
        <button className={secondary} onClick={()=>void perform(async()=>{
          try{await navigator.clipboard.writeText(access);setNote("คัดลอกรหัสแล้ว");}
          catch{setNote("แตะช่องรหัสแล้วคัดลอกด้วยเมนูของเครื่อง");}
        })}>คัดลอกรหัส</button>
        <p className="text-xs text-slate-700">หมดอายุ {new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"}).format(new Date(expires))} น. · แสดงรหัสในหน้าต่างนี้เท่านั้น</p>
      </div>}
    </section>}
  </div>;
}

export type PhotoReviewTransport={
  gallery:()=>Promise<PortraitGallery>;
  portrait:(photoId:string)=>string;
  pending:(index:number)=>string;
  decide:(data:{decision:"APPROVE"|"REJECT";keepPhotoIds?:string[];coverPhotoId?:string})=>Promise<unknown>;
};
export function ReviewCard({entry:p,onDecided,photoTransport}:{entry:Proposal;onDecided:(decision:"APPROVE"|"REJECT")=>void;photoTransport?:PhotoReviewTransport}){
  const [show,setShow]=useState(false);
  const [showOfficial,setShowOfficial]=useState(false);
  const [gallery,setGallery]=useState<PortraitGallery|null>(null);
  const [keep,setKeep]=useState<string[]>([]);
  const [cover,setCover]=useState("");
  const [ready,setReady]=useState<Record<string,boolean>>({});
  const proposedIds=Array.from({length:p.photoCount??1},(_,i)=>i===0?p.requestId:`${p.requestId}-${i+1}`);
  const selectedNew=proposedIds.filter(id=>keep.includes(id));
  const needsSpace=!!gallery&&gallery.ids.length+proposedIds.length>MAX_WORKER_PHOTOS;
  const removedCount=gallery?.ids.filter(id=>!keep.includes(id)).length??0;
  const canApprovePhoto=!!gallery&&show&&keep.length<=MAX_WORKER_PHOTOS&&selectedNew.length>0&&selectedNew.every(id=>ready[id]);
  async function openGallery(proposed:boolean) {
    setBusy(true);setError("");
    try {
      if(!gallery){
        const old=await (photoTransport?photoTransport.gallery():assessmentRequest<PortraitGallery>("gallery?"+new URLSearchParams({kind:p.kind,workerId:p.workerId})));
        setGallery(old);
        const all=[...old.ids,...proposedIds];
        setKeep(all.length<=MAX_WORKER_PHOTOS?all:old.ids);
        setCover(old.coverId||proposedIds[0]);
      }
      if(proposed)setShow(true); else setShowOfficial(true);
    }catch(e){setError(report(e));}
    finally{setBusy(false);}
  }
  function choose(id:string) {
    if(keep.includes(id)){setKeep(keep.filter(item=>item!==id));if(cover===id)setCover("");}
    else if(keep.length<MAX_WORKER_PHOTOS)setKeep([...keep,id]);
  }
  const [scores,setScores]=useState<ScorePatch>(p.skills??{});
  const [note,setNote]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function decide(decision:"APPROVE"|"REJECT") {
    setBusy(true);setError("");
    try{if(photoTransport)await photoTransport.decide({decision,...(decision==="APPROVE"?{keepPhotoIds:keep,...(cover?{coverPhotoId:cover}:{})}:{})});
      else await assessmentRequest("decide",{id:p.id,requestId:p.requestId,decision,note,
      ...(decision==="APPROVE"?(p.type==="SKILLS"?{skills:scores}:{keepPhotoIds:keep,...(cover?{coverPhotoId:cover}:{})}):{})});onDecided(decision);}
    catch(e){setError(report(e));}
    finally{setBusy(false);}
  }
  return <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
      <div className="min-w-0">
        <h4 className="break-words text-base font-bold text-slate-950">{p.workerName}</h4>
        <p className="mt-1 break-words text-xs text-slate-700">{p.workerCode} · {kindText[p.kind]} · ส่งจาก{p.source==="ADMIN"?"ผู้ดูแล":"หน้าประเมิน"}</p>
        <p className="mt-1 break-words text-sm text-slate-800"><span className="font-semibold">บริษัทที่สังกัด:</span>{" "}
          {p.companyName||"ไม่พบข้อมูลสังกัดในไซต์นี้"}</p>
        {p.unverified&&<p className="mt-1 break-words text-xs font-medium text-amber-900">{p.proposerEmployeeCode?`รหัสพนักงานผู้เสนอ: ${p.proposerEmployeeCode} (ผู้เสนอกรอกเอง ยังไม่ยืนยันตัวตน)`:"ยังไม่ยืนยันตัวตนผู้เสนอ"}{p.submittingActorId?" · ส่งจากบัญชีที่เข้าสู่ระบบ":""} กรุณาตรวจข้อมูลก่อนรับรอง</p>}
      </div>
      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950">{p.type==="PHOTO"?"รูปใหม่รอตรวจ":"คะแนนรอตรวจ"}</span>
    </header>
    <div className="space-y-4 p-3 sm:p-4">
      {p.type==="SKILLS"?<>
        <ul className="space-y-2">{Object.entries(p.skills??{}).map(([id,level])=><li key={id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 px-3 py-2.5">
          <h5 className="text-sm font-semibold text-slate-900">{skillLabel(id)}</h5>
          <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 px-2 py-2 text-sm text-slate-800"><p className="text-xs font-medium text-slate-600">ก่อนเสนอ</p><p>{skillStatusLabel(p.beforeSkills?.[id])}</p></div>
            <div className="rounded-lg bg-violet-50 px-2 py-2 text-sm text-violet-950"><p className="text-xs font-medium text-violet-800">คะแนนที่เสนอ</p><p>{skillStatusLabel(level)}</p></div>
            <label className="col-span-2 block text-xs font-semibold text-slate-800 sm:col-span-1">คะแนนที่จะรับรอง
              <select aria-label={skillLabel(id)} className={field} disabled={busy} value={scores[id]} onChange={e=>setScores(s=>({...s,[id]:Number(e.target.value) as 0|1|2}))}>
                {[0,1,2].map(v=><option key={v} value={v}>{skillStatusLabel(v as 0|1|2)}</option>)}
              </select>
            </label>
          </div>
        </li>)}</ul>
        {p.note&&<p className="break-words rounded-lg bg-slate-50 p-2 text-sm">หมายเหตุผู้เสนอ: {p.note}</p>}
      </>:<div className="space-y-3">
        {gallery&&<div className="rounded-xl bg-violet-50 p-3 text-sm text-violet-950" aria-live="polite">
          <p className="font-semibold">เลือกเก็บ {keep.length}/{MAX_WORKER_PHOTOS} รูป · รูปใหม่ {selectedNew.length} รูป</p>
          {needsSpace&&<p className="mt-1">ถ้าคลังเต็ม ให้เปิดรูปปัจจุบัน เอาเครื่องหมายออกจากรูปที่จะไม่เก็บ แล้วเลือกรูปใหม่ รูปเดิมที่ไม่เลือกจะถูกนำออกเมื่ออนุมัติ</p>}
          {removedCount>0&&<p className="mt-1 font-semibold text-rose-800">จะนำรูปเดิมออกจากคลัง {removedCount} รูป</p>}
          {show&&<label className="mt-2 block text-xs font-semibold">รูปหลักที่แสดงในทะเบียน
            <select value={cover} onChange={e=>setCover(e.target.value)} disabled={busy} className={field}>
              <option value="">ให้ระบบเลือกรูปจากชุดที่จะเก็บ</option>
              {[...gallery.ids,...proposedIds].filter(id=>keep.includes(id)).map(id=><option key={id} value={id}>
                {proposedIds.includes(id)?`รูปใหม่ ${proposedIds.indexOf(id)+1}`:`รูปในคลัง ${gallery.ids.indexOf(id)+1}`}
              </option>)}
            </select>
          </label>}
        </div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <PhotoPanel title="รูปปัจจุบัน" description="รูปที่คลังเก็บอยู่แล้ว เปิดดูหากต้องการเปรียบเทียบหรือเปลี่ยนรูปหลัก">
            {p.portraitVersion?(showOfficial&&gallery?<div className={"grid gap-2 "+(gallery.ids.length>1?"grid-cols-2":"")}>{gallery.ids.map((id,i)=><div key={id} className="min-w-0 space-y-1 rounded-lg border border-slate-200 p-2">
              <ImagePreview src={photoTransport?photoTransport.portrait(id):apiImage("portrait",{kind:p.kind,workerId:p.workerId,photoId:id})} label={id===gallery.coverId?"รูปปัจจุบันเพื่อเปรียบเทียบ":`รูปในคลัง ${i+1}`} lazy={i>1} compact={gallery.ids.length>1} />
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" aria-label={`เก็บรูปในคลัง ${i+1}`} checked={keep.includes(id)} disabled={busy||!needsSpace||(!keep.includes(id)&&keep.length>=MAX_WORKER_PHOTOS)} onChange={()=>choose(id)}/>
                เก็บรูปในคลัง {i+1}{id===gallery.coverId?" (รูปหลักเดิม)":""}
              </label>
            </div>)}</div>:<div className={photoFrame}><button className={secondary} type="button" disabled={busy} onClick={()=>void openGallery(false)}>เปิดรูปปัจจุบันเพื่อเทียบ</button></div>):
              <div className={photoFrame}><p className="text-sm text-slate-600">ยังไม่มีรูปที่อนุมัติ</p></div>}
          </PhotoPanel>
          <PhotoPanel featured title="รูปที่เสนอใหม่" description="เปิดดูรูปที่เสนอ และเลือกภาพใหม่ที่จะเก็บ">
            {show?<div className={"grid gap-2 "+(proposedIds.length>1?"grid-cols-2":"")}>{proposedIds.map((id,i)=><div key={id} className="min-w-0 space-y-1 rounded-lg border border-violet-200 p-2">
              <ImagePreview src={photoTransport?photoTransport.pending(i):apiImage("pending-photo",{id:p.id,requestId:p.requestId,index:String(i)})} label={proposedIds.length===1?"รูปใหม่ที่อยู่ระหว่างตรวจ":`รูปใหม่ที่อยู่ระหว่างตรวจ ${i+1}`}
                onReady={()=>setReady(previous=>previous[id]?previous:{...previous,[id]:true})} compact={proposedIds.length>1}/>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" aria-label={`เก็บรูปใหม่ ${i+1}`} checked={keep.includes(id)} disabled={busy||(!keep.includes(id)&&keep.length>=MAX_WORKER_PHOTOS)} onChange={()=>choose(id)}/>
                เก็บรูปใหม่ {i+1}
              </label>
            </div>)}</div>:<div className={photoFrame}><button className={secondary} type="button" disabled={busy} onClick={()=>void openGallery(true)}>เปิดรูปที่เสนอ</button></div>}
          </PhotoPanel>
        </div>
      </div>}
      {!photoTransport&&<label className="block text-sm font-medium">หมายเหตุผู้ดูแล (ไม่บังคับ)
        <input value={note} onChange={e=>setNote(e.target.value)} maxLength={300} className={field} />
      </label>}
      {error&&<p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-950" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <button className={secondary+" order-2 sm:order-1"} disabled={busy} onClick={()=>void decide("REJECT")}>{p.type==="PHOTO"?"ไม่รับรูป":"ไม่รับข้อเสนอคะแนน"}</button>
        <button className={primary+" order-1 sm:order-2"} disabled={busy||(p.type==="PHOTO"&&!canApprovePhoto)} onClick={()=>void decide("APPROVE")}>{p.type==="PHOTO"?(proposedIds.length===1?"อนุมัติรูปนี้":"อนุมัติชุดรูปที่เลือก"):"อนุมัติคะแนนที่เลือก"}</button>
      </div>
    </div>
  </article>;
}

export function AssessmentQueue({projectId,onChanged}:{projectId:string;onChanged:(kind:WorkerKind)=>void}){
  const [type,setType]=useState<ProposalType>("SKILLS");
  const [items,setItems]=useState<Proposal[]|null>(null);
  const [error,setError]=useState("");
  const [tick,setTick]=useState(0);
  const [notice,setNotice]=useState("");
  const [capped,setCapped]=useState(false);
  useEffect(()=>{
    let current=true;setItems(null);setError("");
    void assessmentRequest<Proposal[]>("queue?"+new URLSearchParams({projectId,type}))
      .then(result=>{if(current){setItems(result);setCapped(result.length===PROPOSAL_PAGE_SIZE);}})
      .catch(e=>{if(current)setError(report(e));});
    return()=>{current=false;};
  },[projectId,type,tick]);
  return <div className="space-y-4">
    <div aria-label="ประเภทข้อเสนอ" role="group" className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1">
      {(Object.keys(typeText) as ProposalType[]).map(k=><button key={k} aria-pressed={type===k}
        className={button+" gap-2 px-2 "+(type===k?"bg-white text-violet-950 shadow-sm ring-1 ring-violet-600":"text-slate-700 hover:bg-white/70")}
        onClick={()=>{if(k!==type){setItems(null);setNotice("");setType(k);}}}><Symbol type={k==="PHOTO"?"photo":"scores"}/>{typeText[k]}</button>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="text-sm font-semibold text-slate-950">{items?items.length+" รายการรอตรวจ":"ข้อเสนอที่รอตรวจ"}</p>
        <p className="text-xs text-slate-600">การตัดสินใจแต่ละคิวไม่เปลี่ยนข้อมูลของอีกคิว</p>
      </div>
      <button className={secondary} onClick={()=>{setNotice("");setTick(n=>n+1);}}>รีเฟรชคิว</button>
    </div>
    {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-950">{notice}</p>}
    {error?<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm">{error}</p>:
      items===null?<p role="status" className="rounded-xl bg-slate-50 p-3 text-sm">กำลังโหลดคิว…</p>:
      items.length===0?<p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-700">ยังไม่มีข้อเสนอรอตรวจในคิวนี้</p>:
        items.map(p=><ReviewCard key={p.requestId} entry={p} onDecided={decision=>{
          setNotice("บันทึกผลตรวจแล้ว");setItems(v=>v?.filter(row=>row.requestId!==p.requestId)??null);
          if(decision==="APPROVE")onChanged(p.kind);
        }}/>)}
    {items&&capped&&<p className="text-xs text-slate-600">แสดงครั้งละไม่เกิน {PROPOSAL_PAGE_SIZE} รายการ หลังตรวจแล้วกดรีเฟรชเพื่อเปิดรายการถัดไป</p>}
  </div>;
}
