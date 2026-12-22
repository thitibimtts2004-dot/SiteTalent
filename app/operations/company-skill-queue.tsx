"use client";

import { useEffect, useState } from "react";
import AppDialog from "@/components/AppDialog";
import { assessmentRequest } from "@/lib/assessment/client";
import type { CompanyAssessmentSearch } from "@/lib/assessment/company-contract";
const button="min-h-11 rounded-xl border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700";

export default function CompanySkillQueue({projectId,close,open}:{projectId:string;close:()=>void;open:(worker:CompanyAssessmentSearch["workers"][number])=>void}) {
  const [data,setData]=useState<CompanyAssessmentSearch|null>(null),[error,setError]=useState(""),[version,refresh]=useState(0);
  useEffect(()=>{
    const abort=new AbortController(), discard=()=>{abort.abort();setData(null);};
    setError("");setData(null);
    assessmentRequest<CompanyAssessmentSearch>("company-skill",{action:"queue",projectId},abort.signal)
      .then(data=>{if(!abort.signal.aborted)setData(data);})
      .catch(e=>{if(!abort.signal.aborted)setError((e as Error).message);});
    window.addEventListener("pagehide",discard);
    return()=>{abort.abort();window.removeEventListener("pagehide",discard);};
  },[projectId,version]);
  return <AppDialog title="ข้อเสนอประเมินแรงงานบริษัท" close={close} wide>
    <div className="space-y-3">
      {error?<p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-900">{error}</p>:!data?<p role="status">กำลังโหลดข้อเสนอรอตรวจ…</p>:
        !data.workers.length?<p role="status">ไม่มีข้อเสนอรอตรวจ</p>:<ul className="space-y-2">{data.workers.map(w=><li key={w.workerId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
          <div className="min-w-0 break-words"><p className="font-semibold">{w.name}</p><p className="text-sm">รหัส {w.code}{w.position?" · "+w.position:""}</p></div>
          <button type="button" className={button} aria-label={"ตรวจข้อเสนอ "+w.name+" รหัส "+w.code} onClick={()=>open(w)}>ตรวจข้อเสนอ</button>
        </li>)}</ul>}
      {data?.truncated&&<p className="text-sm text-slate-700">แสดงรายการชุดแรก เมื่อตรวจแล้วให้โหลดใหม่เพื่อดูรายการถัดไป</p>}
      <button type="button" className={button} disabled={!data&&!error} onClick={()=>refresh(x=>x+1)}>โหลดคิวใหม่</button>
    </div>
  </AppDialog>;
}
