"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_TRANSFER_GROUP_SIZE, type Worker } from "@/lib/workforce/types";

type Project = { id:string; name:string };
export type GroupTransferInput = {
  sourceProjectId:string;
  destinationProjectId:string;
  reason:string;
  workers:Array<{kind:Worker["kind"];workerId:string;expectedRevision:number}>;
};

const employeeKey=(w:Worker)=>`${w.kind}:${w.id}`;
const normalize=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase("th");
const company=(w:Worker)=>w.kind==="COMPANY"?"บริษัท (แรงงานภายใน)":w.contractor;
const chunkSize=40;
const control="block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600 sm:text-sm";
const buttons="inline-flex min-h-11 items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600 disabled:opacity-50";
const back=buttons+" border border-slate-300 bg-white text-slate-900";
const next=buttons+" bg-purple-700 text-white hover:bg-purple-800";

export default function GroupTransfer({source,projects,workers,loading,loadError,busy,reload,onSubmit}: {
  source:Project; projects:Project[]; workers:Worker[]; loading:boolean;loadError:string;busy:boolean;
  reload:()=>void; onSubmit:(input:GroupTransferInput)=>void;
}) {
  const [step,setStep]=useState<1|2|3>(1);
  const [query,setQuery]=useState("");
  const [employer,setEmployer]=useState("");
  const [page,setPage]=useState(0);
  const [picked,setPicked]=useState<Set<string>>(()=>new Set());
  const [destination,setDestination]=useState("");
  const [reason,setReason]=useState("");
  const stepHeading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(step!==1)stepHeading.current?.focus();},[step]);

  const eligible=useMemo(()=>workers.filter(w=>w.projectId===source.id&&w.status==="ACTIVE"&&!w.pendingTransferId),[workers,source.id]);
  const selected=useMemo(()=>eligible.filter(w=>picked.has(employeeKey(w))),[eligible,picked]);
  const employers=useMemo(()=>[...new Set(eligible.map(company))].filter(Boolean).sort((a,b)=>a.localeCompare(b,"th")),[eligible]);
  const filtered=useMemo(()=>{
    const q=normalize(query);
    return eligible.filter(w=>(!employer||company(w)===employer)&&(!q||normalize(w.code).includes(q)||normalize(w.name).includes(q)));
  },[eligible,query,employer]);
  const visibleSelected=filtered.filter(w=>picked.has(employeeKey(w))).length;
  const lastPage=Math.max(0,Math.ceil(filtered.length/chunkSize)-1);
  const currentPage=Math.min(page,lastPage);
  const target=projects.find(p=>p.id===destination&&p.id!==source.id);
  const validSize=selected.length>=2&&selected.length<=MAX_TRANSFER_GROUP_SIZE&&selected.length===picked.size;
  const editSelection=(w:Worker)=>setPicked(old=>{
    const id=employeeKey(w), copy=new Set(old);
    if(copy.has(id))copy.delete(id); else if(copy.size<MAX_TRANSFER_GROUP_SIZE)copy.add(id);
    return copy;
  });

  return <div className="space-y-4">
    <p className="text-sm text-slate-700">ต้นทาง: <strong>{source.name}</strong> · ขั้นที่ {step} จาก 3</p>
    {step===1?<>
      <h3 ref={stepHeading} tabIndex={-1} className="font-semibold">1. เลือกรายชื่อแรงงาน</h3>
      {loading?<p role="status">กำลังโหลดรายชื่อในโครงการ…</p>:loadError?<div role="alert" className="space-y-2 text-sm text-rose-800"><p>{loadError}</p><button type="button" className={back} onClick={reload}>ลองโหลดรายชื่อใหม่</button></div>:<>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">ค้นหาชื่อหรือรหัส<input autoFocus className={control} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="พิมพ์ชื่อหรือรหัสแรงงาน"/></label>
          <label className="space-y-1 text-sm font-medium">บริษัทที่สังกัด<select className={control} value={employer} onChange={e=>{setEmployer(e.target.value);setPage(0);}}><option value="">ทุกบริษัท</option>{employers.map(item=><option key={item}>{item}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-purple-50 px-3 py-2 text-sm text-purple-950">
          <p role="status" aria-live="polite"><strong>เลือกแล้ว {selected.length} คน</strong>{selected.length>visibleSelected?` · อยู่นอกตัวกรอง ${selected.length-visibleSelected} คน`:""}</p>
          {picked.size>0&&<button type="button" className="min-h-9 font-medium underline" onClick={()=>setPicked(new Set())}>ล้างรายการที่เลือก</button>}
        </div>
        <p className="text-xs text-slate-600">เลือก 2–{MAX_TRANSFER_GROUP_SIZE} คนต่อใบงาน เปลี่ยนตัวกรองได้โดยไม่ล้างรายชื่อที่เลือก คนที่เก็บถาวรหรือกำลังโอนจะไม่แสดง</p>
        {filtered.length===0?<p className="rounded border p-3 text-sm">ไม่พบรายชื่อตามเงื่อนไข</p>:
          <div className="max-h-[40dvh] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="sticky top-0 bg-slate-100 text-slate-800"><tr><th scope="col" className="w-11 px-2 py-2 text-center">เลือก</th><th scope="col" className="p-2">ชื่อและรหัส</th><th scope="col" className="w-[36%] p-2">บริษัทที่สังกัด</th></tr></thead>
              <tbody>{filtered.slice(currentPage*chunkSize,(currentPage+1)*chunkSize).map(w=>{
                const key=employeeKey(w), checked=picked.has(key);
                return <tr key={key} className="border-t border-slate-200">
                  <td className="text-center"><label className="flex min-h-11 items-center justify-center"><input type="checkbox" aria-label={`เลือก ${w.name} (${w.code})`} className="h-5 w-5 accent-purple-700" checked={checked} disabled={!checked&&picked.size>=MAX_TRANSFER_GROUP_SIZE} onChange={()=>editSelection(w)}/></label></td>
                  <td className="break-words p-2"><span className="font-medium">{w.name}</span><span className="block text-xs text-slate-600">{w.code}</span></td>
                  <td className="break-words p-2">{company(w)||"—"}</td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
        {lastPage>0&&<nav aria-label="หน้ารายชื่อ" className="flex flex-wrap items-center justify-between gap-2 text-sm"><button className={back} type="button" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>ก่อนหน้า</button><span>หน้า {currentPage+1}/{lastPage+1} · {filtered.length} รายชื่อ</span><button className={back} type="button" disabled={currentPage===lastPage} onClick={()=>setPage(currentPage+1)}>ถัดไป</button></nav>}
      </>}
      <div className="flex justify-end"><button type="button" className={next} disabled={loading||Boolean(loadError)||!validSize} onClick={()=>setStep(2)}>เลือกโครงการปลายทาง</button></div>
    </>:step===2?<>
      <h3 ref={stepHeading} tabIndex={-1} className="font-semibold">2. เลือกโครงการปลายทาง</h3>
      <p className="text-sm">เลือกแล้ว {selected.length} คน</p>
      <label className="block space-y-1 text-sm font-medium">โครงการปลายทาง<select className={control} value={destination} onChange={e=>setDestination(e.target.value)}><option value="">เลือกโครงการ</option>{projects.filter(p=>p.id!==source.id).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="block space-y-1 text-sm font-medium">เหตุผลการโอน<textarea className={control} rows={2} value={reason} maxLength={300} onChange={e=>setReason(e.target.value)}/></label>
      <div className="flex flex-wrap justify-between gap-2"><button type="button" className={back} onClick={()=>setStep(1)}>กลับไปเลือกรายชื่อ</button><button type="button" className={next} disabled={!target||!reason.trim()||!validSize} onClick={()=>setStep(3)}>ตรวจสรุปก่อนส่ง</button></div>
    </>:<>
      <h3 ref={stepHeading} tabIndex={-1} className="font-semibold">3. ตรวจและยืนยันใบงาน</h3>
      <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-950">
        <p className="text-base font-semibold">โอนย้ายแบบกลุ่ม {selected.length} คน</p>
        <p><strong>{source.name} → {target?.name}</strong></p>
        <p className="break-words">เหตุผล: {reason}</p>
        <ul className="max-h-44 list-inside list-disc space-y-1 overflow-auto">{selected.map(w=><li key={employeeKey(w)}>{w.code} · {w.name} · {company(w)}</li>)}</ul>
      </div>
      <p className="text-sm text-slate-700">ทั้งกลุ่มยังอยู่ในโครงการต้นทางและขึ้น «ระหว่างเคลื่อนย้าย» จนกว่าปลายทางจะกดรับ หากไม่รับ ทุกคนจะอยู่ต้นทางตามเดิม</p>
      <div className="flex flex-wrap justify-between gap-2"><button type="button" className={back} disabled={busy} onClick={()=>setStep(2)}>กลับไปแก้ปลายทาง</button><button type="button" className={next} disabled={busy||!validSize||!target} onClick={()=>{
        if(!target||!validSize||busy)return;
        onSubmit({sourceProjectId:source.id,destinationProjectId:target.id,reason:reason.trim(),workers:selected.map(w=>({kind:w.kind,workerId:w.id,expectedRevision:w.revision}))});
      }}>ตกลง ส่งใบงานโอนแบบกลุ่ม</button></div>
    </>}
  </div>;
}
