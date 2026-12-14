"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { assessmentRequest } from "@/lib/assessment/client";
import { MAX_PORTRAIT_UPLOAD, PORTRAIT_ACCEPT, PROPOSAL_PAGE_SIZE, type Proposal, type ProposalType, type ScorePatch } from "@/lib/assessment/contracts";
import { skillLabel } from "@/lib/skills";
import { skillStatusLabel } from "@/lib/skillStatus";
import type { Worker } from "@/lib/workforce/types";

const button="inline-flex min-h-11 items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-violet-700 focus-visible:ring-offset-2 disabled:opacity-50";
const primary=button+" bg-violet-700 text-white hover:bg-violet-800";
const secondary=button+" border border-slate-300 bg-white text-slate-800";
const field="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 p-2 text-base";
const kindText={COMPANY:"แรงงานบริษัท",CONTRACTOR:"แรงงานผู้รับเหมา"};
const typeText={SKILLS:"คิวคะแนนทักษะ",PHOTO:"คิวรูปแรงงาน"};
function report(e: unknown){return e instanceof Error?e.message:"ดำเนินการไม่ได้";}
const apiImage=(type:string,query:Record<string,string>)=>"/api/assessment/"+type+"?"+new URLSearchParams(query);
function ImagePreview({src,label,onReady}:{src:string;label:string;onReady?:()=>void}){
  const [missing,setMissing]=useState(false);
  // Use the scoped, no-store endpoint directly, never a public CDN/image optimizer URL.
  /* eslint-disable-next-line @next/next/no-img-element */
  return missing?<p role="status" className="text-sm text-slate-700">เปิดรูปไม่ได้ กรุณาตรวจสิทธิ์หรือรีเฟรช</p>:<img src={src} onError={()=>setMissing(true)} onLoad={onReady} alt={label} className="h-36 max-w-full rounded-lg border border-slate-200 bg-slate-100 object-contain" />;
}

export function WorkerAssessmentTools({worker:w}:{worker:Worker}){
  const [access,setAccess]=useState("");
  const [expires,setExpires]=useState("");
  const [note,setNote]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [showImage,setShowImage]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const ref={kind:w.kind,workerId:w.id}, canChange=w.status==="ACTIVE"&&!w.pendingTransferId;
  useEffect(()=>{
    const clear=()=>{setAccess("");setExpires("");setShowImage(false);setFile(null);};
    window.addEventListener("pagehide",clear);
    return ()=>window.removeEventListener("pagehide",clear);
  },[]);
  async function perform(work:()=>Promise<void>){
    setBusy(true);setError("");setNote("");
    try{await work();}catch(e){setError(report(e));}finally{setBusy(false);}
  }
  async function upload(e:FormEvent<HTMLFormElement>){
    e.preventDefault(); if(!file) return;
    await perform(async()=>{
      const body=new FormData();body.set("kind",w.kind);body.set("workerId",w.id);body.set("photo",file);
      await assessmentRequest("admin-photo",body);
      setFile(null);if(picker.current)picker.current.value="";
      setNote("ส่งรูปเข้าคิวแล้ว รูปเดิมจะไม่เปลี่ยนจนกว่าจะอนุมัติที่คิวรูปแรงงาน");
    });
  }
  return <div className="space-y-4">
    {error&&<p role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-950">{error}</p>}
    {note&&<p role="status" className="rounded bg-emerald-50 p-2 text-sm text-emerald-950">{note}</p>}
    <section className="space-y-2 rounded-xl border p-3">
      <h3 className="font-semibold">รูปที่อนุมัติแล้ว</h3>
      {w.hasPortrait?(showImage?<ImagePreview src={apiImage("portrait",ref)} label="รูปปัจจุบันของแรงงาน"/>:
        <button className={secondary} onClick={()=>setShowImage(true)}>เปิดรูปปัจจุบัน</button>):
        <p className="text-sm text-slate-600">ยังไม่มีรูปที่อนุมัติ</p>}
    </section>
    {canChange&&<>
      <section className="space-y-2 rounded-xl border p-3">
        <h3 className="font-semibold">ให้ผู้ประเมินส่งข้อเสนอโดยไม่ต้องมีบัญชี</h3>
        <p className="text-sm text-slate-600">ส่งรหัสแรงงานกับรหัสเสนอให้ผู้ประเมินโดยตรง รหัสหมดอายุใน 24 ชั่วโมงหรือเมื่อส่งสำเร็จครั้งแรก การออกรหัสใหม่จะยกเลิกรหัสเดิม</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} onClick={()=>void perform(async()=>{
            const grant=await assessmentRequest<{accessCode:string;expires:string}>("issue",ref);
            setAccess(grant.accessCode);setExpires(grant.expires);
          })}>{access?"ออกรหัสใหม่":"ออกรหัสเสนอครั้งเดียว"}</button>
          <button className={secondary} disabled={busy} onClick={()=>void perform(async()=>{
            await assessmentRequest("revoke",ref);setAccess("");setExpires("");setNote("ยกเลิกรหัสที่ค้างไว้แล้ว");
          })}>ยกเลิกรหัสค้าง</button>
        </div>
        {access&&<div className="space-y-2 rounded bg-violet-50 p-2">
          <label className="block text-sm font-semibold">รหัสเสนอครั้งเดียวที่ออกให้
            <input readOnly className={field+" font-mono"} value={access} onFocus={e=>e.target.select()}/>
          </label>
          <button className={secondary} onClick={()=>void perform(async()=>{
            try{await navigator.clipboard.writeText(access);setNote("คัดลอกรหัสแล้ว");}
            catch{setNote("แตะช่องรหัสแล้วคัดลอกด้วยเมนูของเครื่อง");}
          })}>คัดลอกรหัส</button>
          <p className="text-xs text-slate-700">หมดอายุ {new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"}).format(new Date(expires))} น. · เปิดดูได้ครั้งเดียวในหน้าต่างนี้</p>
        </div>}
      </section>
      <form onSubmit={upload} className="space-y-2 rounded-xl border p-3">
        <h3 className="font-semibold">แนบรูปจากหน้าผู้ดูแล</h3>
        <p className="text-sm text-slate-600">เลือก JPG, PNG หรือ WebP ไม่เกิน 6 MB ไม่แนบบัตรหรือเอกสารส่วนตัว</p>
        <input ref={picker} hidden type="file" accept={PORTRAIT_ACCEPT} onChange={e=>{
          const f=e.target.files?.[0]??null;
          if(f&&f.size>MAX_PORTRAIT_UPLOAD){setError("รูปต้องมีขนาดไม่เกิน 6 MB");setFile(null);e.target.value="";}
          else {setFile(f);setError("");}
        }}/>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} type="button" disabled={busy} onClick={()=>picker.current?.click()}>{file?"เปลี่ยนรูป":"เลือกรูปจากเครื่อง"}</button>
          <button className={primary} disabled={busy||!file}>ส่งรูปเข้าคิวตรวจ</button>
        </div>
        {file&&<p className="break-all text-sm">{file.name}</p>}
      </form>
    </>}
  </div>;
}

function ReviewCard({entry:p,onDecided}:{entry:Proposal;onDecided:()=>void}){
  const [show,setShow]=useState(false);
  const [imageReady,setImageReady]=useState(false);
  const [scores,setScores]=useState<ScorePatch>(p.skills??{});
  const [note,setNote]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function decide(decision:"APPROVE"|"REJECT") {
    setBusy(true);setError("");
    try{await assessmentRequest("decide",{id:p.id,requestId:p.requestId,decision,note,
      ...(p.type==="SKILLS"&&decision==="APPROVE"?{skills:scores}:{})});onDecided();}
    catch(e){setError(report(e));}
    finally{setBusy(false);}
  }
  return <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
    <div>
      <h4 className="break-words font-semibold">{p.workerName} · {p.workerCode}</h4>
      <p className="text-xs text-slate-600">{kindText[p.kind]} · ส่งจาก{p.source==="ADMIN"?"ผู้ดูแล":"หน้าประเมินไม่ล็อกอิน"}</p>
    </div>
    {p.type==="SKILLS"?<>
      <ul className="space-y-2">{Object.entries(p.skills??{}).map(([id,level])=><li key={id} className="rounded border border-slate-200 p-2 text-sm">
        <label className="block font-medium">{skillLabel(id)}
          <span className="block text-xs font-normal text-slate-600">ก่อนเสนอ: {skillStatusLabel(p.beforeSkills?.[id])} · เสนอ: {skillStatusLabel(level)}</span>
          <select className={field} value={scores[id]} onChange={e=>setScores(s=>({...s,[id]:Number(e.target.value) as 0|1|2}))}>
            {[0,1,2].map(v=><option key={v} value={v}>{skillStatusLabel(v as 0|1|2)}</option>)}
          </select>
        </label>
      </li>)}</ul>
      {p.note&&<p className="break-words text-sm">หมายเหตุผู้เสนอ: {p.note}</p>}
    </>:show?<ImagePreview src={apiImage("pending-photo",{id:p.id,requestId:p.requestId})} label="รูปใหม่ที่อยู่ระหว่างตรวจ" onReady={()=>setImageReady(true)}/>:
      <button className={secondary} onClick={()=>setShow(true)}>เปิดรูปที่เสนอ</button>}
    <label className="block text-sm font-medium">หมายเหตุผู้ดูแล (ไม่บังคับ)
      <input value={note} onChange={e=>setNote(e.target.value)} maxLength={300} className={field} />
    </label>
    {error&&<p className="rounded bg-rose-50 p-2 text-sm text-rose-950" role="alert">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button className={primary} disabled={busy||(p.type==="PHOTO"&&!imageReady)} onClick={()=>void decide("APPROVE")}>{p.type==="PHOTO"?"อนุมัติรูปนี้":"อนุมัติคะแนนที่เลือก"}</button>
      <button className={secondary} disabled={busy} onClick={()=>void decide("REJECT")}>{p.type==="PHOTO"?"ไม่รับรูป":"ไม่รับข้อเสนอคะแนน"}</button>
    </div>
  </article>;
}

export function AssessmentQueue({projectId,onChanged}:{projectId:string;onChanged:()=>void}){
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
    <div aria-label="ประเภทข้อเสนอ" role="group" className="grid grid-cols-2 gap-2">
      {(Object.keys(typeText) as ProposalType[]).map(k=><button key={k} aria-pressed={type===k} className={type===k?primary:secondary}
        onClick={()=>{if(k!==type){setItems(null);setNotice("");setType(k);}}}>{typeText[k]}</button>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-700">การตัดสินใจแต่ละคิวไม่เปลี่ยนข้อมูลของอีกคิว</p>
      <button className={secondary} onClick={()=>{setNotice("");setTick(n=>n+1);}}>รีเฟรชคิว</button>
    </div>
    {notice&&<p role="status" className="rounded bg-emerald-50 p-2 text-sm">{notice}</p>}
    {error?<p role="alert" className="rounded bg-rose-50 p-2 text-sm">{error}</p>:
      items===null?<p role="status">กำลังโหลดคิว…</p>:items.length===0?<p>ยังไม่มีข้อเสนอรอตรวจในคิวนี้</p>:
        items.map(p=><ReviewCard key={p.requestId} entry={p} onDecided={()=>{
          setNotice("บันทึกผลตรวจแล้ว");setItems(v=>v?.filter(row=>row.requestId!==p.requestId)??null);onChanged();
        }}/>)}
    {items&&capped&&<p className="text-xs text-slate-600">แสดงครั้งละไม่เกิน {PROPOSAL_PAGE_SIZE} รายการ หลังตรวจแล้วกดรีเฟรชเพื่อเปิดรายการถัดไป</p>}
  </div>;
}
