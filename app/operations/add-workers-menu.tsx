"use client";

import { useEffect, useRef } from "react";

export default function AddWorkersMenu({ onSingle, onExcel, onLegacy, disabled }:{
  onSingle:()=>void; onExcel:()=>void; onLegacy?:()=>void; disabled?:boolean;
}) {
  const details=useRef<HTMLDetailsElement>(null);
  const toggle=useRef<HTMLElement>(null);
  useEffect(()=>{
    const outside=(event:PointerEvent)=>{
      if (details.current?.open && event.target instanceof Node && !details.current.contains(event.target)) details.current.open=false;
    };
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[]);
  const style="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg bg-purple-700 px-4 py-2 text-left text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700 sm:w-auto";
  const item="block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-800 hover:bg-purple-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-700";
  if(disabled)return <button type="button" disabled className={style+" opacity-50"}>เพิ่มรายชื่อ</button>;
  const choose=(action:()=>void)=>{
    if(details.current)details.current.open=false;
    toggle.current?.focus();
    action();
  };
  return <details ref={details} className="relative" onKeyDown={e=>{
    if(e.key==="Escape"&&details.current?.open){
      e.preventDefault();e.stopPropagation();
      details.current.open=false;toggle.current?.focus();
    }
  }} onBlur={e=>{
    if (details.current?.open && e.relatedTarget instanceof Node && !details.current.contains(e.relatedTarget)) details.current.open=false;
  }}>
    <summary ref={toggle} className={style+" cursor-pointer list-none hover:bg-purple-800 [&::-webkit-details-marker]:hidden"}>
      เพิ่มรายชื่อ
      <svg viewBox="0 0 24 24" fill="none" className="size-4" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </summary>
    <div className="absolute inset-x-0 top-[calc(100%+0.25rem)] z-10 min-w-48 rounded-xl border border-slate-200 bg-white p-1 shadow-lg sm:right-auto sm:w-72" role="group" aria-label="วิธีเพิ่มรายชื่อ">
      <button type="button" className={item} onClick={()=>choose(onSingle)}>เพิ่มทีละรายชื่อ</button>
      <button type="button" className={item} onClick={()=>choose(onExcel)}>นำเข้าจาก Excel</button>
      {onLegacy && <button type="button" className={item} onClick={()=>choose(onLegacy)}>ตรวจรายชื่อและทักษะจากระบบเดิม</button>}
    </div>
  </details>;
}
