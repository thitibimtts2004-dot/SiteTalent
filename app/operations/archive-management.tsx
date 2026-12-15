"use client";

import { useEffect, useRef, useState } from "react";
import type { AllProjectsPage } from "@/lib/workforce/all-projects";
import type { Worker } from "@/lib/workforce/types";
import WorkerCard from "./worker-card";

const secondary="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700 disabled:opacity-50";
const primary="min-h-11 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50";

export default function ArchiveManagement({load,restore,projectName,companyName,scopeLabel,onPortrait}:{
  load:(cursor:string|null,signal:AbortSignal)=>Promise<AllProjectsPage<Worker>>;
  restore:(worker:Worker)=>Promise<void>;
  projectName:(id:string)=>string;companyName:string;scopeLabel:string;onPortrait?:(worker:Worker)=>void;
}){
  const [trail,setTrail]=useState<(string|null)[]>([null]),[tick,setTick]=useState(0);
  const [page,setPage]=useState<AllProjectsPage<Worker>|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [target,setTarget]=useState<Worker|null>(null),[sending,setSending]=useState(false);
  const cancel=useRef<HTMLButtonElement>(null),restoreTrigger=useRef<HTMLElement|null>(null);
  const cursor=trail.at(-1)??null;
  useEffect(()=>{
    const ctl=new AbortController();
    setPage(null);setError("");
    void load(cursor,ctl.signal).then(data=>{if(!ctl.signal.aborted)setPage(data);})
      .catch(e=>{if(!ctl.signal.aborted)setError(e instanceof Error?e.message:"โหลดรายการเก็บถาวรไม่สำเร็จ");});
    return ()=>ctl.abort();
  },[load,cursor,tick]);
  useEffect(()=>{if(target)cancel.current?.focus();},[target]);
  const clearTarget=()=>{setTarget(null);setError("");requestAnimationFrame(()=>restoreTrigger.current?.focus());};
  const reset=()=>{setTarget(null);setPage(null);setError("");setTrail([null]);setTick(v=>v+1);};
  const submit=async()=>{
    if(!target||sending)return;
    setSending(true);setError("");
    try {
      await restore(target);
      setNotice("คืนกลับทะเบียนแล้ว: "+target.name);
      reset();
    } catch(e) {setError(e instanceof Error?e.message:"คืนกลับทะเบียนไม่สำเร็จ");}
    finally{setSending(false);}
  };
  return <div className="space-y-3">
    <p className="text-sm font-semibold text-slate-900">{scopeLabel}</p>
    <p className="text-sm text-slate-700">แสดงเฉพาะรายชื่อเก็บถาวร การคืนกลับจะเปิดใช้งานที่โครงการเดิมโดยไม่สร้างรหัสใหม่</p>
    {notice&&<p role="status" className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-950">{notice}</p>}
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-950">{error}</p>}
    {target?<section className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3" aria-label="ยืนยันคืนกลับทะเบียน">
      <h3 className="font-semibold text-emerald-950">ยืนยันคืนกลับทะเบียน</h3>
      <p className="break-words text-sm">{target.code} · {target.name} · {projectName(target.projectId)}</p>
      <p className="text-sm">รหัสเดิม ทักษะ รูปที่อนุมัติแล้ว และประวัติยังอยู่ครบ</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={sending} onClick={()=>void submit()}>ยืนยันคืนกลับ</button>
        <button type="button" ref={cancel} className={secondary} disabled={sending} onClick={clearTarget}>ไม่คืนกลับ</button>
        {error&&<button type="button" className={secondary} disabled={sending} onClick={reset}>โหลดรายการใหม่</button>}
      </div>
    </section>:null}
    <div hidden={Boolean(target)} className="space-y-3">
      {page===null&&!error&&<p role="status" className="text-sm text-slate-700">กำลังโหลดรายการเก็บถาวร…</p>}
      {page?.items.length===0&&<p className="rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-700">ไม่พบรายชื่อเก็บถาวรในหน้านี้</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {page?.items.map(worker=><WorkerCard key={`${worker.kind}:${worker.id}`} worker={worker}
          projectName={projectName(worker.projectId)} companyName={companyName} onPortrait={onPortrait?()=>onPortrait(worker):undefined}
          onRestore={()=>{restoreTrigger.current=document.activeElement as HTMLElement|null;setNotice("");setError("");setTarget(worker);}}/>)}
      </div>
      {(page?.next||trail.length>1)&&<nav aria-label="หน้ารายชื่อเก็บถาวร" className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondary} disabled={!page||trail.length<2} onClick={()=>setTrail(v=>v.slice(0,-1))}>หน้าก่อนหน้า</button>
        <span className="text-sm" aria-live="polite">หน้า {trail.length}</span>
        <button type="button" className={secondary} disabled={!page?.next} onClick={()=>{if(page?.next)setTrail(v=>[...v,page.next]);}}>หน้าถัดไป</button>
      </nav>}
      {error&&<button type="button" className={secondary} onClick={reset}>โหลดรายการใหม่</button>}
    </div>
  </div>;
}
