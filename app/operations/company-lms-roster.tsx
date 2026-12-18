"use client";
import { useEffect, useState } from "react";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";

export default function CompanyLmsRoster({ projectId, revision, projects, intakeUrl }:{
  projectId:string;revision:number;projects:readonly {id:string;name:string}[];intakeUrl:string;
}) {
  const [rows,setRows]=useState<LmsCompanyWorker[]|null>(null);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const [inactive,setInactive]=useState(false);
  useEffect(()=>{
    if(!projectId)return;
    const abort=new AbortController();
    setRows(null);setError("");
    fetch("/api/company-roster?"+new URLSearchParams({projectId}),{cache:"no-store",signal:abort.signal})
      .then(async res=>{
        const data=await res.json();
        if(!res.ok||!Array.isArray(data))throw Error(data?.error || "อ่านทะเบียนจาก LMS ไม่ได้");
        if(!abort.signal.aborted)setRows(data);
      }).catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:"อ่านทะเบียนจาก LMS ไม่ได้");});
    return ()=>abort.abort();
  },[projectId,revision]);
  const names=new Map(projects.map(p=>[p.id,p.name]));
  const q=search.trim().toLocaleLowerCase("th");
  const visible=(rows??[]).filter(w=>(inactive||w.active)&&(!q||[w.code,w.name,w.position,names.get(w.projectId)??""].some(x=>x.toLocaleLowerCase("th").includes(q))));
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-semibold">ทะเบียนแรงงานบริษัท</h2><p className="text-sm text-slate-600">ข้อมูลจากทะเบียนแรงงานรายวันของ LMS โดยตรง</p></div>
      <a className="rounded-lg border px-3 py-2 text-sm font-semibold" href={intakeUrl} target="_blank" rel="noopener noreferrer">จัดการรายชื่อใน LMS</a>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid flex-1 gap-1 text-sm font-medium">ค้นหาในทะเบียน<input className="min-h-11 rounded-lg border border-slate-300 px-3" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ชื่อ รหัส ตำแหน่ง หรือโครงการ"/></label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={inactive} onChange={e=>setInactive(e.target.checked)}/> รวมรายชื่อไม่ใช้งาน</label>
    </div>
    {error?<p role="alert" className="text-sm text-rose-800">{error}</p>:rows===null?<p role="status" className="text-sm">กำลังอ่านทะเบียนจาก LMS…</p>:<>
      <p role="status" className="text-sm text-slate-700">{visible.length? "แสดง "+visible.length.toLocaleString("th-TH")+" รายชื่อ" : "ไม่พบรายชื่อตามโครงการหรือตัวกรองที่เลือก"}</p>
      <ul className="grid gap-2 md:grid-cols-2">{visible.map(w=><li key={w.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
        <p className="break-words font-semibold">{w.name}</p><p className="text-sm">{w.code} · {w.position||"ไม่ระบุตำแหน่ง"}</p>
        <p className="text-xs text-slate-600">{names.get(w.projectId)??w.projectId} · {w.active?"ใช้งาน":"ไม่ใช้งาน"}</p>
      </li>)}</ul>
    </>}
  </section>;
}
