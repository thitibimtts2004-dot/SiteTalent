"use client";
import { useCallback, useEffect, useState } from "react";
import { createWorkforceReadCache } from "@/lib/workforce-read-cache";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";

import WorkerCard from "./worker-card";
import WorkerActionMenu from "./worker-action-menu";
import CompanySkillInbox from "./company-skill-inbox";
import CompanySkillQueue from "./company-skill-queue";
import CompanySkillDialog from "./company-skill-dialog";
import CompanyPhotoDialog, { companyPhotoImage } from "./company-photo-dialog";
import { useCompanyRosterPilot } from "./use-company-roster-pilot";

export default function CompanyLmsRoster({ projectId, revision, projects, intakeUrl, companyName, photoTools, skillTools=false, inboxTools=false, skillWriteProjects=[], skillReadProjects=[], transferProjects = {}, cacheAccount, cache: suppliedCache }:{
  projectId:string;revision:number;projects:readonly {id:string;name:string}[];intakeUrl:string;companyName:string;photoTools:boolean;skillTools?:boolean;inboxTools?:boolean;skillWriteProjects?:readonly string[];skillReadProjects?:readonly string[];transferProjects?:Readonly<Record<string,string>>;cacheAccount?:string;cache?:ReturnType<typeof createWorkforceReadCache<LmsCompanyWorker[]>>;
}) {
  const [localCache]=useState(()=>createWorkforceReadCache<LmsCompanyWorker[]>());
  const cache=suppliedCache??localCache;
  const pilot=useCompanyRosterPilot(cacheAccount,projectId,revision);
  const [legacyRows,setRows]=useState<LmsCompanyWorker[]|null>(()=>pilot.enabled?null:cache.peek(projectId)??null);
  const [legacyError,setError]=useState("");
  const rows=pilot.enabled?pilot.rows:legacyRows;
  const error=pilot.enabled?pilot.error:legacyError;
  const [search,setSearch]=useState("");
  const [inactive,setInactive]=useState(false);
  const [opened,setOpened]=useState<LmsCompanyWorker|null>(null);
  const [skill,setSkill]=useState<{worker:Pick<LmsCompanyWorker,"id"|"projectId"|"name"|"code"|"active">;mode:"assessment"|"history";fromQueue?:boolean}|null>(null);
  const [queue,setQueue]=useState(false);
  const [inbox,setInbox]=useState(false);
  const openedId=opened?.id;
  const updateVersion=useCallback((portraitVersion:string,pending:boolean)=>{
    const patch=(current:LmsCompanyWorker[])=>{
      const i=current.findIndex(w=>w.id===openedId);
      if(i<0)return current;
      const worker=current[i];
      if((worker.portraitVersion??"")===portraitVersion&&!!worker.photoPending===pending)return current;
      const rows=current.slice();
      rows[i]={...worker,portraitVersion,photoPending:pending?true:undefined};
      return rows;
    };
    if(pilot.enabled){pilot.setPortraits(patch);return;}
    cache.update(projectId,patch);
    // An already cached aggregate and an already cached exact view can coexist.
    // Update only the same canonical worker in either view.
    if (opened?.projectId) for(const key of new Set(["*",opened.projectId])) if(key!==projectId) cache.update(key,patch);
    setRows(current=>current?patch(current):null);
  },[cache,projectId,openedId,opened?.projectId,pilot.enabled,pilot.setPortraits]);
  useEffect(()=>{
    if(!projectId||pilot.enabled)return;
    let mounted=true;
    const cached=cache.peek(projectId);
    setRows(cached??null);setError("");
    void cache.read(projectId,async signal=>{
      const res=await fetch("/api/company-roster?"+new URLSearchParams({projectId}),{cache:"no-store",signal});
      const data=await res.json().catch(()=>null);
      if(res.status===401||res.status===403) {
        // End this read with its auth message before draining other scopes.
        cache.invalidateWhere(key=>key!==projectId);
      }
      if(!res.ok||!Array.isArray(data))throw Error(data?.error || "อ่านทะเบียนจาก LMS ไม่ได้");
      return data as LmsCompanyWorker[];
    }).then(value=>{if(mounted)setRows(value);}).catch(e=>{
      if(mounted&&e?.name!=="AbortError"){setRows(null);setOpened(null);setSkill(null);setQueue(false);setInbox(false);setError(e instanceof Error?e.message:"อ่านทะเบียนจาก LMS ไม่ได้");}
    });
    return ()=>{mounted=false;};
  },[cache,projectId,revision,pilot.enabled]);
  useEffect(()=>{if(pilot.enabled&&pilot.rows===null){setOpened(null);setSkill(null);setQueue(false);setInbox(false);}},[pilot.enabled,pilot.rows]);
  useEffect(()=>{
    const discard=()=>{cache.clear();setRows(null);setOpened(null);setSkill(null);setQueue(false);setInbox(false);};
    window.addEventListener("pagehide",discard);
    return ()=>window.removeEventListener("pagehide",discard);
  },[cache]);
  const [pendingOnly,setPendingOnly]=useState(false);
  const names=new Map(projects.map(p=>[p.id,p.name]));
  const q=search.trim().toLocaleLowerCase("th");
  const visible=(rows??[]).filter(w=>(inactive||w.active)&&(!pendingOnly||w.photoPending)&&(!q||[w.code,w.name,w.position,names.get(w.projectId)??""].some(x=>x.toLocaleLowerCase("th").includes(q))));
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-semibold">ทะเบียนแรงงานบริษัท</h2><p className="text-sm text-slate-600">ข้อมูลจากทะเบียนแรงงานรายวันของ LMS โดยตรง</p></div>
      <div className="flex flex-wrap gap-2">
        {inboxTools&&skillWriteProjects.includes(projectId)&&<button type="button" onClick={()=>setInbox(true)} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold">ข้อเสนอจากผู้ไม่เข้าสู่ระบบ</button>}
        {skillTools&&skillWriteProjects.includes(projectId)&&<button type="button" onClick={()=>setQueue(true)} className="min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold">ตรวจผลประเมินรออนุมัติ</button>}
        <a className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2 text-sm font-semibold" href={intakeUrl} target="_blank" rel="noopener noreferrer">จัดการรายชื่อใน LMS</a>
      </div>
    </div>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid flex-1 gap-1 text-sm font-medium">ค้นหาในทะเบียน<input className="min-h-11 rounded-lg border border-slate-300 px-3" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ชื่อ รหัส ตำแหน่ง หรือโครงการ"/></label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={inactive} onChange={e=>setInactive(e.target.checked)}/> รวมรายชื่อไม่ใช้งาน</label>
      {photoTools&&<label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={pendingOnly} onChange={e=>setPendingOnly(e.target.checked)}/> เฉพาะรูปที่รอตรวจ</label>}
    </div>
    {pilot.enabled&&pilot.trustControl&&<label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" checked={pilot.trusted} onChange={event=>pilot.setTrusted(event.target.checked)}/>
      เครื่องส่วนตัว: อนุญาตให้ใช้แคชทะเบียนอายุไม่เกิน 24 ชั่วโมง
    </label>}
    {error?<p role="alert" className="text-sm text-rose-800">{error}</p>:rows===null?<p role="status" className="text-sm">กำลังอ่านทะเบียนจาก LMS…</p>:<>
      <p role="status" className="text-sm text-slate-700">{visible.length? "แสดง "+visible.length.toLocaleString("th-TH")+" รายชื่อ" : "ไม่พบรายชื่อตามโครงการหรือตัวกรองที่เลือก"}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visible.map(w=><WorkerCard key={w.id} companyName={companyName}
        projectName={names.get(w.projectId)??w.projectId} skillsUnavailable
        skillsHint={skillTools&&w.active&&skillReadProjects.includes(w.projectId)?"ดูผลประเมินจากเมนู":undefined}
        worker={{...w,kind:"COMPANY",contractor:"",status:w.active?"ACTIVE":"ARCHIVED",hasPortrait:!!w.portraitVersion,
          pendingTransferId:null,skills:{},revision:0,createdAt:"",updatedAt:""}}
        renderMenu={actions=><WorkerActionMenu name={`${w.code} · ${w.name}`} dialogOpen={Boolean(opened||skill)} actions={actions}/>}
        actions={[
          ...(skillTools&&w.active&&skillReadProjects.includes(w.projectId)?[{label:skillWriteProjects.includes(w.projectId)?"ดูและประเมินทักษะ":"ดูผลประเมินทักษะ",run:()=>setSkill({worker:w,mode:"assessment"})}]:[]),
          ...(skillTools&&w.active&&skillReadProjects.includes(w.projectId)?[{label:"ประวัติ",run:()=>setSkill({worker:w,mode:"history"})}]:[]),
          ...(photoTools?[{label:"จัดการรูปแรงงาน",run:()=>setOpened(w)}]:[]),
          {label:"เปิดทะเบียนแรงงานใน LMS",href:intakeUrl,newTab:true},
          ...(w.active&&Object.prototype.hasOwnProperty.call(transferProjects,w.projectId)?[
            {label:"เปิดหน้าโอนย้ายใน SiteTalent",href:"/company-transfers?"+new URLSearchParams({project:transferProjects[w.projectId]})},
          ]:[]),
        ]}
        photoPending={w.photoPending} onPortrait={photoTools?()=>setOpened(w):undefined}
        portraitSrc={companyPhotoImage("cover",w,{v:w.portraitVersion??""})}/>)}</div>
    </>}
    {inbox&&<CompanySkillInbox projectId={projectId} close={()=>setInbox(false)}/>}
    {queue&&<CompanySkillQueue projectId={projectId} close={()=>setQueue(false)} open={w=>{
      setQueue(false);setSkill({worker:{id:w.workerId,projectId:w.projectId,name:w.name,code:w.code,active:true},mode:"assessment",fromQueue:true});
    }}/>}
    {skill&&(skill.fromQueue||rows?.some(w=>w.id===skill.worker.id&&w.projectId===skill.worker.projectId))&&<CompanySkillDialog worker={skill.worker} mode={skill.mode} close={()=>{
      if(skill.fromQueue)setQueue(true);setSkill(null);
    }}/>}
    {opened&&(!pilot.enabled||pilot.rows?.some(w=>w.id===opened.id))&&<CompanyPhotoDialog worker={opened} companyName={companyName} close={()=>setOpened(null)} updated={updateVersion}/>}
  </section>;
}
