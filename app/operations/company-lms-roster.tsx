"use client";
import { useCallback, useEffect, useState } from "react";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";

import WorkerCard from "./worker-card";
import CompanyPhotoDialog, { companyPhotoImage } from "./company-photo-dialog";

export default function CompanyLmsRoster({ projectId, revision, projects, intakeUrl, companyName, photoTools }:{
  projectId:string;revision:number;projects:readonly {id:string;name:string}[];intakeUrl:string;companyName:string;photoTools:boolean;
}) {
  const [rows,setRows]=useState<LmsCompanyWorker[]|null>(null);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const [inactive,setInactive]=useState(false);
  const [opened,setOpened]=useState<LmsCompanyWorker|null>(null);
  const openedId=opened?.id;
  const updateVersion=useCallback((portraitVersion:string,pending:boolean)=>{
    setRows(current=>current?.map(w=>w.id===openedId?{...w,portraitVersion,photoPending:pending?true:undefined}:w)??null);
  },[openedId]);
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
  const [pendingOnly,setPendingOnly]=useState(false);
  const names=new Map(projects.map(p=>[p.id,p.name]));
  const q=search.trim().toLocaleLowerCase("th");
  const visible=(rows??[]).filter(w=>(inactive||w.active)&&(!pendingOnly||w.photoPending)&&(!q||[w.code,w.name,w.position,names.get(w.projectId)??""].some(x=>x.toLocaleLowerCase("th").includes(q))));
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-semibold">ทะเบียนแรงงานบริษัท</h2><p className="text-sm text-slate-600">ข้อมูลจากทะเบียนแรงงานรายวันของ LMS โดยตรง</p></div>
      <a className="rounded-lg border px-3 py-2 text-sm font-semibold" href={intakeUrl} target="_blank" rel="noopener noreferrer">จัดการรายชื่อใน LMS</a>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid flex-1 gap-1 text-sm font-medium">ค้นหาในทะเบียน<input className="min-h-11 rounded-lg border border-slate-300 px-3" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ชื่อ รหัส ตำแหน่ง หรือโครงการ"/></label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={inactive} onChange={e=>setInactive(e.target.checked)}/> รวมรายชื่อไม่ใช้งาน</label>
      {photoTools&&<label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={pendingOnly} onChange={e=>setPendingOnly(e.target.checked)}/> เฉพาะรูปที่รอตรวจ</label>}
    </div>
    {error?<p role="alert" className="text-sm text-rose-800">{error}</p>:rows===null?<p role="status" className="text-sm">กำลังอ่านทะเบียนจาก LMS…</p>:<>
      <p role="status" className="text-sm text-slate-700">{visible.length? "แสดง "+visible.length.toLocaleString("th-TH")+" รายชื่อ" : "ไม่พบรายชื่อตามโครงการหรือตัวกรองที่เลือก"}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visible.map(w=><WorkerCard key={w.id} companyName={companyName}
        projectName={names.get(w.projectId)??w.projectId} skillsUnavailable
        worker={{...w,kind:"COMPANY",contractor:"",status:w.active?"ACTIVE":"ARCHIVED",hasPortrait:!!w.portraitVersion,
          pendingTransferId:null,skills:{},revision:0,createdAt:"",updatedAt:""}}
        photoPending={w.photoPending} onPortrait={photoTools?()=>setOpened(w):undefined}
        portraitSrc={companyPhotoImage("cover",w,{v:w.portraitVersion??""})}/>)}</div>
    </>}
    {opened&&<CompanyPhotoDialog worker={opened} companyName={companyName} close={()=>setOpened(null)} updated={updateVersion}/>}
  </section>;
}
