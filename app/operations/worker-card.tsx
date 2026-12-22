"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SKILLS } from "@/lib/skills";
import { skillStatusLabel } from "@/lib/skillStatus";
import { workerCardSkills } from "@/lib/workforce/card-skills";
import type { Worker } from "@/lib/workforce/types";
import type { WorkerAction } from "./worker-action-menu";

export const DEFAULT_WORKER_COMPANY="บริษัท ที.ที.เอส. เอ็นจิเนียริ่ง (2004) จำกัด";

function PortraitIcon(){
  return <svg aria-hidden="true" viewBox="0 0 64 64" className="size-11" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="32" cy="23" r="9"/><path strokeLinecap="round" d="M15 51c1-10 7.5-15 17-15s16 5 17 15"/>
  </svg>;
}

function Portrait({worker,onOpen,portraitSrc}:{worker:Worker;onOpen?:()=>void;portraitSrc?:string}){
  const tile=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false),[failed,setFailed]=useState(false);
  const approved=Boolean(onOpen&&worker.hasPortrait);
  useEffect(()=>{
    const node=tile.current;
    if(!approved||!node||visible)return;
    if(typeof IntersectionObserver==="undefined"){setVisible(true);return;}
    const observer=new IntersectionObserver(([entry])=>{
      if(entry?.isIntersecting&&entry.intersectionRatio>=0.15){setVisible(true);observer.disconnect();}
    },{threshold:0.15});
    observer.observe(node);
    return ()=>observer.disconnect();
  },[approved,visible]);
  const src=portraitSrc??("/api/assessment/portrait?"+new URLSearchParams({kind:worker.kind,workerId:worker.id,
    ...(worker.portraitVersion?{v:worker.portraitVersion}:{})}));
  const content=approved&&visible&&!failed
    // Secured no-store image endpoint, not Next's shared image optimizer.
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={src} loading="lazy" decoding="async" width={84} height={100} alt="รูปแรงงานที่อนุมัติแล้ว"
        className="h-full w-full object-cover" onError={()=>setFailed(true)}/>
    : <><PortraitIcon/><span className="sr-only">ยังไม่มีรูปที่แสดงได้</span></>;
  return <div ref={tile} className="h-28 w-[5.15rem] shrink-0 sm:h-[7.5rem] sm:w-[5.5rem]">
    {onOpen?<button type="button" className="grid h-full w-full place-items-center overflow-hidden rounded-md border border-violet-200 bg-violet-50 text-violet-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700"
      aria-label={"เปิดจัดการรูปแรงงาน "+worker.name} onClick={onOpen}>{content}</button>
      :<div className="grid h-full w-full place-items-center rounded-md border border-violet-200 bg-violet-50 text-violet-600">{content}</div>}
  </div>;
}

function SkillsSummary({worker}:{worker:Worker}){
  const id=useId(),trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null), suppressFocus=useRef(false);
  const [open,setOpen]=useState(false),[pinned,setPinned]=useState(false);
  const eligible=workerCardSkills(worker.skills);
  const cancelTimer=()=>{if(timer.current){clearTimeout(timer.current);timer.current=null;}};
  const close=()=>{cancelTimer();setOpen(false);setPinned(false);};
  const keyboardClose=()=>{
    suppressFocus.current=true;
    trigger.current?.focus();suppressFocus.current=false;
    close();
  };
  const keep=(target:EventTarget|null)=>target instanceof Node&&
    (trigger.current?.contains(target)||panel.current?.contains(target));
  const schedule=()=>{cancelTimer();if(!pinned)timer.current=setTimeout(()=>{
    if(!keep(document.activeElement))setOpen(false);
  },140);};
  useEffect(()=>()=>{if(timer.current)clearTimeout(timer.current);},[]);
  useLayoutEffect(()=>{
    const anchor=trigger.current,pop=panel.current,viewport=window.visualViewport;
    if(!open||!anchor||!pop)return;
    const dialog=anchor.closest("dialog");
    const position=()=>{
      const a=anchor.getBoundingClientRect(),d=dialog?.getBoundingClientRect(),gap=6;
      const vl=(viewport?.offsetLeft??0)+8,vt=(viewport?.offsetTop??0)+8;
      const vr=vl+(viewport?.width??innerWidth)-16,vb=vt+(viewport?.height??innerHeight)-16;
      const left=Math.max(vl,d?.left??vl),top=Math.max(vt,d?.top??vt);
      const right=Math.min(vr,d?.right??vr),bottom=Math.min(vb,d?.bottom??vb);
      if(a.bottom<=top||a.top>=bottom){setPinned(false);setOpen(false);return;}
      const below=Math.max(0,bottom-a.bottom-gap),above=Math.max(0,a.top-top-gap);
      const useAbove=below<Math.min(176,pop.scrollHeight)&&above>below;
      const width=Math.min(318,right-left);
      pop.style.width=width+"px";
      pop.style.maxHeight=Math.min(176,useAbove?above:below)+"px";
      pop.style.left=Math.max(left,Math.min(a.left,right-width))+"px";
      pop.style.top=(useAbove?a.top-gap-pop.getBoundingClientRect().height:a.bottom+gap)+"px";
    };
    const outside=(e:PointerEvent)=>{if(!keep(e.target)){setPinned(false);setOpen(false);}};
    position();
    window.addEventListener("resize",position);
    window.addEventListener("scroll",position,true);
    viewport?.addEventListener("resize",position);
    viewport?.addEventListener("scroll",position);
    document.addEventListener("pointerdown",outside,true);
    return ()=>{
      window.removeEventListener("resize",position);window.removeEventListener("scroll",position,true);
      viewport?.removeEventListener("resize",position);viewport?.removeEventListener("scroll",position);
      document.removeEventListener("pointerdown",outside,true);
    };
  },[open]);
  const portal=open?(trigger.current?.closest("dialog")??document.body):null;
  return <div className="min-w-0 flex-1">
    <button ref={trigger} type="button" aria-controls={open?id:undefined} aria-expanded={open} aria-describedby={id+"-hint"}
      onFocus={()=>{if(!suppressFocus.current){cancelTimer();setOpen(true);}}}
      onBlur={e=>{if(!keep(e.relatedTarget))close();}}
      onPointerEnter={e=>{if(e.pointerType==="mouse"){cancelTimer();setOpen(true);}}}
      onPointerLeave={e=>{if(e.pointerType==="mouse")schedule();}}
      onClick={()=>{cancelTimer();setOpen(!pinned);setPinned(!pinned);}}
      onKeyDown={e=>{if(e.key==="Escape"&&open){e.preventDefault();e.stopPropagation();keyboardClose();}
        else if(e.key==="ArrowDown"&&open){e.preventDefault();panel.current?.focus();}}}
      className="min-h-11 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-left text-sm font-semibold text-violet-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700">
      ทักษะ {eligible.length}/{SKILLS.length} <span aria-hidden="true">{open?"▴":"▾"}</span>
    </button>
    <span id={id+"-hint"} className="sr-only">กดลูกศรลงเพื่อเลื่อนรายการทักษะ กด Escape เพื่อปิด</span>
    {portal&&createPortal(<div ref={panel} id={id} role="region" aria-label="สรุปทักษะที่ทำได้" tabIndex={0}
      onPointerEnter={cancelTimer} onPointerLeave={e=>{if(e.pointerType==="mouse")schedule();}}
      onBlur={e=>{if(!keep(e.relatedTarget))close();}}
      onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();keyboardClose();}}}
      className="fixed z-[140] max-h-44 w-72 overflow-y-auto overscroll-contain rounded-xl border border-violet-200 bg-white p-2 text-sm shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700">
      {eligible.length?<ol className="space-y-1">{eligible.map(skill=>
        <li className="flex flex-wrap justify-between gap-1 rounded-lg bg-slate-50 px-2 py-1" key={skill.id}>
          <span>{skill.label}</span><span className={(skill.score===2?"text-emerald-900":"text-amber-900")+" font-medium"}>{skillStatusLabel(skill.score)}</span>
        </li>)}</ol>:<p className="text-slate-600">ยังไม่มีทักษะระดับ 1 หรือ 2</p>}
    </div>,portal)}
  </div>;
}
const tag="text-[0.72rem] font-medium text-slate-600";
function Datum({label,children}:{label:string;children:ReactNode}){
  return <div className="min-w-0"><dt className={tag}>{label}</dt><dd className="break-words text-sm text-slate-900">{children}</dd></div>;
}

export default function WorkerCard({worker,projectName,companyName=DEFAULT_WORKER_COMPANY,onPortrait,actions,renderMenu,onRestore,busy=false,portraitSrc,skillsUnavailable=false,skillsHint,photoPending=false}:{
  worker:Worker;projectName:string;companyName?:string;onPortrait?:()=>void;portraitSrc?:string;skillsUnavailable?:boolean;skillsHint?:string;photoPending?:boolean;
  actions?:WorkerAction[];renderMenu?:(actions:WorkerAction[])=>ReactNode;onRestore?:()=>void;busy?:boolean;
}){
  const active=worker.status==="ACTIVE",pending=Boolean(worker.pendingTransferId);
  const status=!active?(skillsUnavailable?"ไม่ใช้งาน":"เก็บถาวร"):pending?"ระหว่างเคลื่อนย้าย":"ใช้งาน";
  const affiliation=worker.kind==="COMPANY"?companyName:worker.contractor?.trim()||"ยังไม่ได้ระบุ";
  return <article className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-violet-200 bg-white shadow-sm" aria-label={worker.name}>
    <header className="flex min-h-12 items-center justify-between gap-2 bg-violet-950 px-3 py-2 text-white sm:px-4">
      <div className="min-w-0">
        <p className="break-words text-xs font-semibold leading-tight">{affiliation}</p>
        <p className="mt-0.5 text-[0.65rem] font-medium tracking-wide text-violet-200">บัตรประจำตัว · {worker.kind==="COMPANY"?"แรงงานบริษัท":"แรงงานผู้รับเหมา"}</p>
      </div>
      <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${!active?"bg-slate-100 text-slate-800":pending?"bg-amber-100 text-amber-900":"bg-emerald-100 text-emerald-900"}`}>{status}</span>
    </header>
    <div className="flex flex-1 items-start gap-3 bg-gradient-to-br from-white to-violet-50/60 px-3 py-3 sm:px-4">
      <Portrait key={JSON.stringify([worker.kind,worker.id,worker.portraitVersion])} worker={worker} onOpen={onPortrait} portraitSrc={portraitSrc}/>
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-lg font-bold leading-tight text-slate-950">{worker.name}</h3>
        <dl className="mt-1.5 space-y-1">
          <Datum label="รหัสแรงงาน"><span className="font-mono font-semibold tracking-wider">{worker.code}</span></Datum>
          <Datum label="ตำแหน่ง">{worker.position||"ยังไม่ได้ระบุ"}</Datum>
          <Datum label="โครงการ">{projectName}</Datum>
          {!active&&worker.archiveReason&&<Datum label="เหตุผลที่เก็บถาวร">{worker.archiveReason}</Datum>}
        </dl>
      </div>
    </div>
    <footer className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-violet-100 bg-white px-3 py-2 sm:px-4">
      {skillsUnavailable?<span className="text-xs text-slate-600">{skillsHint??"ยังไม่เชื่อมข้อมูลทักษะ"}</span>:<SkillsSummary worker={worker}/>}
      {photoPending&&onPortrait&&<button type="button" onClick={onPortrait} className="min-h-11 rounded-xl bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900">รูปใหม่รอตรวจ</button>}
      {actions&&renderMenu&&renderMenu(actions)}
      {onRestore&&<button type="button" disabled={busy} onClick={onRestore}
        className="min-h-11 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50">คืนกลับทะเบียน</button>}
    </footer>
  </article>;
}
