"use client";
import { useState, type FormEvent } from "react";
import AppDialog from "@/components/AppDialog";
import { assessmentRequest } from "@/lib/assessment/client";
import type { ManagedWorkerChoice, ManagedWorkerSearch } from "@/lib/assessment/contracts";

const field="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-base";
const button="min-h-11 rounded-lg border border-violet-300 px-3 py-2 text-sm font-semibold text-violet-900 disabled:opacity-50";
export default function SearchWorkers({projects,close,select}:{projects:{id:string;name:string}[];close:()=>void;select:(w:ManagedWorkerChoice)=>void}) {
  const [projectId,setProject]=useState(projects[0]?.id??"");
  const [query,setQuery]=useState("");
  const [employer,setEmployer]=useState("");
  const [employers,setEmployers]=useState<string[]>([]);
  const [result,setResult]=useState<ManagedWorkerSearch|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function search(e:FormEvent) {
    e.preventDefault(); if (busy) return;
    setError("");setBusy(true);setResult(null);
    try {const found=await assessmentRequest<ManagedWorkerSearch>("search-workers",{projectId,query,employer});setResult(found);setEmployers(found.employers);}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <AppDialog title="ค้นหาแรงงานที่ถูกประเมิน" close={close} wide closeDisabled={busy}>
    <form onSubmit={search} className="space-y-3">
      <p className="text-sm text-slate-600">ค้นได้เฉพาะทะเบียนโครงการที่คุณดูแล ผลค้นหาแสดงไม่เกิน 30 คน</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium">โครงการก่อสร้าง<select className={field} disabled={busy} required value={projectId} onChange={e=>{setProject(e.target.value);setResult(null);setEmployer("");setEmployers([]);}}>
          {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="text-sm font-medium">บริษัท / ผู้รับเหมา<input className={field} list="assessment-employers" maxLength={140} disabled={busy} value={employer} onChange={e=>{setEmployer(e.target.value);setResult(null);}} placeholder="ทั้งหมด"/></label>
        <datalist id="assessment-employers">{employers.map(n=><option key={n} value={n}/>)}</datalist>
        <label className="text-sm font-medium">ชื่อหรือรหัสแรงงาน<input className={field} maxLength={72} disabled={busy} value={query} onChange={e=>{setQuery(e.target.value);setResult(null);}}/></label>
      </div>
      <button className={button} disabled={busy||!projectId}>{busy?"กำลังค้นหา…":"ค้นหา"}</button>
    </form>
    {error&&<p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
    {result&&<div className="mt-4 space-y-2">
      {result.truncated&&<p role="status" className="text-xs text-amber-800">แสดงผลบางส่วน ลองระบุบริษัทหรือกรอกรหัสแรงงานเต็มหากไม่พบ</p>}
      {!result.workers.length&&<p role="status" className="text-sm text-slate-600">ไม่พบแรงงานจากรายการที่ค้นได้</p>}
      {result.workers.map(w=><button type="button" key={w.kind+w.workerId} onClick={()=>select(w)} className={button+" w-full text-left break-words"}>
        เลือก {w.workerName} · {w.workerCode} · {w.companyName??"ไม่ระบุบริษัท"} · {w.position||"ไม่ระบุตำแหน่ง"} · {w.kind==="COMPANY"?"แรงงานบริษัท":"แรงงานผู้รับเหมา"}
      </button>)}
    </div>}
  </AppDialog>;
}
