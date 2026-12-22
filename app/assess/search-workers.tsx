"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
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
type Option = {key:string; label:string; detail?:string; choose:()=>void};

function LookupField({label,value,change,options,placeholder,maxLength,browseLabel,disabled=false}:{
  label:string; value:string; change:(s:string)=>void; options:Option[]; placeholder:string;
  maxLength:number; browseLabel:string; disabled?:boolean;
}) {
  const id=useId();
  const input=useRef<HTMLInputElement>(null);
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(-1);
  const visible=open&&options.length>0;
  const activeId=visible&&options[active] ? id+"-"+active : undefined;
  function hide(){setOpen(false);setActive(-1);}
  function browse(){input.current?.focus();setOpen(true);setActive(-1);}
  function choose(option:Option){hide();option.choose();}
  function key(e:KeyboardEvent<HTMLInputElement>){
    if(e.nativeEvent.isComposing)return;
    if(e.key==="Escape"&&visible){e.preventDefault();e.stopPropagation();hide();return;}
    if(e.key==="ArrowDown"||e.key==="ArrowUp"){
      e.preventDefault();setOpen(true);
      setActive(i=>options.length===0?-1:e.key==="ArrowDown"?(i+1)%options.length:i<=0?options.length-1:i-1);
    }
    if(e.key==="Enter"&&visible&&options[active]){e.preventDefault();choose(options[active]);}
  }
  useEffect(()=>{
    if(activeId)document.getElementById(activeId)?.scrollIntoView({block:"nearest"});
  },[activeId]);
  return <div className="min-w-0">
    <label htmlFor={id} className="block text-sm font-medium">{label}</label>
    <div className="relative mt-1 flex min-w-0 gap-2">
      <input id={id} ref={input} role="combobox" aria-autocomplete="list"
        aria-expanded={visible} aria-controls={visible?id+"-list":undefined} aria-activedescendant={activeId}
        className={field+" !mt-0 flex-1"} autoComplete="off" disabled={disabled}
        value={value} placeholder={placeholder} maxLength={maxLength}
        onChange={e=>{change(e.target.value);setActive(-1);setOpen(true);}}
        onDoubleClick={browse} onKeyDown={key} onBlur={hide}/>
      <button type="button" className={button+" shrink-0"} aria-label={browseLabel}
        disabled={disabled} onClick={browse}>ดูรายชื่อ</button>
      {visible&&<ul id={id+"-list"} role="listbox" aria-label={label}
        className="absolute inset-x-0 top-full z-10 mt-1 max-h-48 overflow-auto overscroll-contain rounded-lg border border-violet-200 bg-white p-1 shadow-lg">
        {options.map((option,i)=><li key={option.key} id={id+"-"+i} role="option" aria-selected={i===active}
          onMouseDown={e=>e.preventDefault()} onClick={()=>choose(option)}
          className={"cursor-pointer break-words rounded-md px-3 py-2 text-sm "+(i===active?"bg-violet-100":"hover:bg-violet-50")}>
          <span className="block font-medium">{option.label}</span>
          {option.detail&&<span className="block text-xs text-slate-600">{option.detail}</span>}
        </li>)}
      </ul>}
    </div>
  </div>;
}

const fold=(s:string)=>s.normalize("NFKC").trim().toLocaleLowerCase("th");

export default function SearchWorkers({projects,close,select,initialQuery="",defaultProjectId}:{
  projects:{id:string;name:string}[]; close:()=>void; select:(w:ManagedWorkerChoice)=>void; initialQuery?:string; defaultProjectId?:string;
}) {
  const [projectId,setProject]=useState(defaultProjectId??projects[0]?.id??"");
  const [kind,setKind]=useState<WorkerKind|"">("");
  const [filters,setFilters]=useState({query:initialQuery,employer:"",exactEmployer:false});
  const [employers,setEmployers]=useState<string[]>([]);
  const [result,setResult]=useState<ManagedWorkerSearch|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(Boolean(projectId));
  const [refresh,setRefresh]=useState(0);
  const requestVersion=useRef(0);
  const {query,employer,exactEmployer}=filters;

  function invalidate(resetEmployers=false){
    requestVersion.current++;
    setResult(null);setError("");setBusy(true);
    if(resetEmployers)setEmployers([]);
  }
  useEffect(()=>{
    if(!projectId)return;
    const request=new AbortController();
    const version=++requestVersion.current;
    const timer=window.setTimeout(async ()=>{
      try {
        const found=await assessmentRequest<ManagedWorkerSearch>("search-workers",{
          projectId,query:query.trim(),employer:employer.trim(),...(exactEmployer?{exactEmployer:true}:{}),...(kind?{kind}:{})
        },request.signal);
        if(!request.signal.aborted&&requestVersion.current===version){
          setResult(found);setEmployers(found.employers);
        }
      } catch (e) {
        if(!request.signal.aborted&&requestVersion.current===version)setError((e as Error).message);
      } finally {
        if(!request.signal.aborted&&requestVersion.current===version)setBusy(false);
      }
    },query.trim()||employer.trim()?250:0);
    return()=>{window.clearTimeout(timer);request.abort();};
  },[projectId,kind,query,employer,exactEmployer,refresh]);
  function resetEmployer(){
    invalidate(true);
    setFilters(old=>({...old,employer:"",exactEmployer:false}));
  }
  function setEmployer(value:string,exact=false){
    if(value===employer&&exact===exactEmployer)return;
    invalidate();setFilters(old=>({...old,employer:value,exactEmployer:exact}));
  }
  const employerNeedle=fold(employer);
  const employerOptions=employers.filter(name=>fold(name).includes(employerNeedle))
    .map(name=>({key:name,label:name,choose:()=>setEmployer(name,true)}));
  const workerOptions=(result?.workers??[]).slice(0,8).map(w=>({
    key:w.kind+":"+w.workerId,label:w.workerName,
    detail:[w.workerCode,w.companyName,w.position,w.projectName].filter(Boolean).join(" · "),
    choose:()=>select(w),
  }));
  return <AppDialog title="ค้นหาแรงงานที่ถูกประเมิน" close={close} wide>
    <form onSubmit={e=>{e.preventDefault();if(projectId&&!busy){invalidate();setRefresh(x=>x+1);}}} className="space-y-3">
      <p className="text-sm text-slate-600">พิมพ์เพื่อดูคำแนะนำ หรือดับเบิลคลิกช่องค้นหาเพื่อเปิดรายชื่อ</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">โครงการก่อสร้าง<select className={field} required value={projectId} onChange={e=>{setProject(e.target.value);resetEmployer();}}>
          {!projectId&&<option value="" disabled>เลือกโครงการ</option>}
          {projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label className="text-sm font-medium">ประเภทแรงงาน<select className={field} value={kind} onChange={e=>{setKind(e.target.value as WorkerKind|"");resetEmployer();}}>
          <option value="">ทั้งหมด</option><option value="COMPANY">แรงงานบริษัท</option><option value="CONTRACTOR">แรงงานผู้รับเหมา</option>
        </select></label>
        <LookupField label="บริษัท / ผู้รับเหมา" value={employer} change={setEmployer} options={employerOptions}
          placeholder="ทุกบริษัท" maxLength={140} browseLabel="ดูรายชื่อบริษัท / ผู้รับเหมา" disabled={!projectId}/>
        <LookupField label="ชื่อหรือรหัสแรงงาน" value={query} change={value=>{if(value!==query){invalidate();setFilters(old=>({...old,query:value}));}}}
          options={workerOptions} placeholder="พิมพ์ชื่อบางส่วนได้" maxLength={72} browseLabel="ดูรายชื่อแรงงาน" disabled={!projectId}/>
      </div>
      {error&&<button className={button} disabled={busy||!projectId}>ลองค้นหาอีกครั้ง</button>}
    </form>
    {busy&&<p role="status" className="mt-3 text-sm">กำลังโหลดรายชื่อ…</p>}
    {error&&<p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
    {result&&<div className="mt-4 space-y-2">
      {result.companyUnavailable&&<p role="status" className="text-sm text-amber-800">โครงการนี้ยังเปิดทะเบียนแรงงานบริษัทจาก LMS ไม่ได้ เลยแสดงเฉพาะผู้รับเหมา</p>}
      <p role="status" className="text-sm text-slate-600">{!result.workers.length?"ไม่พบแรงงานจากเงื่อนไขนี้":
        result.truncated?`แสดง ${result.workers.length} รายการแรก ลองกรองประเภท บริษัท หรือชื่อให้แคบลง`:`พบ ${result.workers.length} รายการ`}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {result.workers.map(w=><SearchCard key={w.kind+":"+w.workerId} worker={w} select={select}/>)}
      </div>
    </div>}
  </AppDialog>;
}
