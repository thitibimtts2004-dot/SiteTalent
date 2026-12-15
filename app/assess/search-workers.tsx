"use client";
import { useState, type FormEvent } from "react";
import AppDialog from "@/components/AppDialog";
import { PersonaIcon } from "@/components/AssessmentPhotoAttachments";
import { assessmentRequest } from "@/lib/assessment/client";
import type { ManagedWorkerChoice, ManagedWorkerSearch } from "@/lib/assessment/contracts";
import type { WorkerKind } from "@/lib/workforce/types";

const field="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base";
const button="min-h-11 rounded-lg border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700 disabled:opacity-50";

function SearchCard({worker:w,select}:{worker:ManagedWorkerChoice;select:(w:ManagedWorkerChoice)=>void}) {
  const [photoFailed,setPhotoFailed]=useState(false);
  return <article className="min-w-0 space-y-3 rounded-2xl border border-violet-100 border-t-4 border-t-violet-500 bg-white p-3 shadow-sm">
    <div className="flex gap-3">
      <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-violet-50 text-violet-700">
        {w.hasPortrait&&!photoFailed?
          // eslint-disable-next-line @next/next/no-img-element
          <img src={"/api/assessment/portrait?"+new URLSearchParams({kind:w.kind,workerId:w.workerId})}
            alt="รูปแรงงานที่อนุมัติแล้ว" loading="lazy" onError={()=>setPhotoFailed(true)} className="h-full w-full object-cover"/>:
          <span role="img" aria-label="ไอคอนแรงงาน"><PersonaIcon/></span>}
      </div>
      <div className="min-w-0 break-words">
        <span className="text-xs text-slate-600">{w.kind==="COMPANY"?"แรงงานบริษัท":"แรงงานผู้รับเหมา"}</span>
        <h3 className="font-bold">{w.workerName}</h3>
        <p className="text-sm">รหัส {w.workerCode}</p>
      </div>
    </div>
    <dl className="grid grid-cols-2 gap-x-2 gap-y-2 break-words border-t border-violet-100 pt-2 text-sm">
      <div className="min-w-0"><dt className="text-xs text-slate-600">ตำแหน่ง</dt><dd>{w.position||"ไม่ระบุ"}</dd></div>
      <div className="min-w-0"><dt className="text-xs text-slate-600">บริษัทที่สังกัด</dt><dd>{w.companyName??"ไม่ระบุ"}</dd></div>
      <div className="col-span-2 min-w-0"><dt className="text-xs text-slate-600">โครงการ</dt><dd>{w.projectName}</dd></div>
    </dl>
    <button type="button" aria-label={`เลือก ${w.workerName} รหัส ${w.workerCode}`} onClick={()=>select(w)}
      className={button+" w-full bg-violet-50 hover:bg-violet-100"}>เลือกคนนี้</button>
  </article>;
}
export default function SearchWorkers({projects,close,select}:{projects:{id:string;name:string}[];close:()=>void;select:(w:ManagedWorkerChoice)=>void}) {
  const [projectId,setProject]=useState(projects[0]?.id??"");
  const [kind,setKind]=useState<WorkerKind|"">("");
  const [query,setQuery]=useState("");
  const [employer,setEmployer]=useState("");
  const [employers,setEmployers]=useState<string[]>([]);
  const [result,setResult]=useState<ManagedWorkerSearch|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  function clearResult() {setResult(null);setError("");}
  function resetEmployer() {clearResult();setEmployer("");setEmployers([]);}
  async function search(e:FormEvent) {
    e.preventDefault(); if (busy||!projectId) return;
    clearResult();setBusy(true);
    try {const found=await assessmentRequest<ManagedWorkerSearch>("search-workers",{projectId,query,employer,...(kind?{kind}:{})});setResult(found);setEmployers(found.employers);}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <AppDialog title="ค้นหาแรงงานที่ถูกประเมิน" close={close} wide closeDisabled={busy}>
    <form onSubmit={search} className="space-y-3">
      <p className="text-sm text-slate-600">เลือกโครงการและประเภท หรือพิมพ์ชื่อบางส่วนได้ ไม่ต้องจำรหัสแรงงาน</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">โครงการก่อสร้าง<select className={field} disabled={busy} required value={projectId} onChange={e=>{setProject(e.target.value);resetEmployer();}}>
          {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="text-sm font-medium">ประเภทแรงงาน<select className={field} disabled={busy} value={kind} onChange={e=>{setKind(e.target.value as WorkerKind|"");resetEmployer();}}>
          <option value="">ทั้งหมด</option><option value="COMPANY">แรงงานบริษัท</option><option value="CONTRACTOR">แรงงานผู้รับเหมา</option>
        </select></label>
        <label className="text-sm font-medium">บริษัท / ผู้รับเหมา<input className={field} list="assessment-employers" maxLength={140} disabled={busy} value={employer} onChange={e=>{setEmployer(e.target.value);clearResult();}} placeholder="ทุกบริษัท"/></label>
        <datalist id="assessment-employers">{employers.map(n=><option key={n} value={n}/>)}</datalist>
        <label className="text-sm font-medium">ชื่อหรือรหัสแรงงาน<input className={field} maxLength={72} disabled={busy} value={query} onChange={e=>{setQuery(e.target.value);clearResult();}} placeholder="พิมพ์ชื่อบางส่วนได้"/></label>
      </div>
      <button className={button+" bg-violet-700 text-white hover:bg-violet-800"} disabled={busy||!projectId}>{busy?"กำลังค้นหา…":"ค้นหา"}</button>
    </form>
    {busy&&<p role="status" className="mt-3 text-sm">กำลังโหลดรายชื่อ…</p>}
    {error&&<p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
    {result&&<div className="mt-4 space-y-2">
      <p role="status" className="text-sm text-slate-600">{!result.workers.length?"ไม่พบแรงงานจากเงื่อนไขนี้":
        result.truncated?`แสดง ${result.workers.length} รายการแรก ลองกรองประเภท บริษัท หรือชื่อให้แคบลง`:`พบ ${result.workers.length} รายการ`}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {result.workers.map(w=><SearchCard key={w.kind+w.workerId} worker={w} select={select}/>)}
      </div>
    </div>}
  </AppDialog>;
}
