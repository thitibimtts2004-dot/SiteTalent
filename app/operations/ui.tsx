"use client";

import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createWorkforceReadCache, workforceReadAction } from "@/lib/workforce-read-cache";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";
import CompanyLmsRoster from "./company-lms-roster";
import AppDialog from "@/components/AppDialog";
import AddWorkersMenu from "./add-workers-menu";
import WorkerPortraitPicker from "./worker-portrait-picker";
import GroupTransfer, { type GroupTransferInput } from "./group-transfer";
import WorkerActionMenu from "./worker-action-menu";
import WorkerCard, { DEFAULT_WORKER_COMPANY } from "./worker-card";
import ArchiveManagement from "./archive-management";
import { assessmentRequest } from "@/lib/assessment/client";
import { WorkerAssessmentTools, AssessmentQueue } from "./assessment-panels";
import { SKILLS } from "@/lib/skills";
import { SKILL_STATUS_LABELS, skillStatusLabel } from "@/lib/skillStatus";
import type { AllProjectsPage } from "@/lib/workforce/all-projects";
import type { AuditEvent, ImportPreview, Skills, Transfer, Worker, WorkerKind } from "@/lib/workforce/types";

type Project = { id: string; name: string };
type Tab = WorkerKind | "TRANSFERS";
type ImportMode = "WORKBOOK" | "LEGACY";
type Preview = ImportPreview & { part?: number; parts?: number; total?: number; sourceVersion?: string };
type Dialog = { mode: "ADD" | "EDIT" | "ARCHIVE" | "ARCHIVE_MANAGEMENT" | "TRANSFER" | "SKILL" | "HISTORY" | "ASSESS_TOOLS" | "QUEUE"; worker?: Worker };
const NO_TRANSFER_PROJECTS:readonly {id:string;lmsId:string}[]=[];
const ALL_PROJECTS = "*"; // Not a valid database project ID.
type ReadValue=Worker[]|Transfer[]|AllProjectsPage<Worker|Transfer>;
const workforceTabs: readonly WorkerKind[] = ["COMPANY", "CONTRACTOR"];
const kindName: Record<WorkerKind,string> = { COMPANY: "แรงงานบริษัท", CONTRACTOR: "แรงงานผู้รับเหมา" };
const transferName: Record<Transfer["status"],string> = {
  PENDING_RECEIPT: "รอปลายทางรับ", ACCEPTED: "รับเข้าแล้ว", REJECTED: "ปลายทางไม่รับ", CANCELLED: "ยกเลิกแล้ว",
};
const field = "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 sm:text-sm";
const baseButton = "inline-flex min-h-11 items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600 disabled:opacity-50";
const primary = baseButton + " bg-purple-700 text-white hover:bg-purple-800";
const secondary = baseButton + " border border-slate-300 bg-white text-slate-800 hover:bg-slate-50";
const danger = baseButton + " border border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100";
const thDate = (at?: string) => at ? new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok",
}).format(new Date(at)) : "—";

class WorkforceApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function request<T>(action: string, opt?: RequestInit): Promise<T> {
  const res = await fetch("/api/workforce/" + action, { cache: "no-store", ...opt });
  const body = await res.json().catch(() => null) as (T & { error?:string; details?:string[] }) | null;
  if (!res.ok || body === null) throw new WorkforceApiError(res.status, [body?.error || "ดำเนินการไม่ได้", ...(body?.details ?? []).slice(0,8)].join("\n"));
  return body;
}
const json = (body: unknown): RequestInit => ({ method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body) });
const rosterActions=(projectId:string,kinds:readonly WorkerKind[]) =>
  [...new Set(kinds)].flatMap(panel=>[false,true].map(archived=>workforceReadAction({projectId,panel,archived})));
const transferActions=(source:string,destination:string) =>
  [source,destination].map(projectId=>workforceReadAction({projectId,panel:"TRANSFERS"}));
function required(form: HTMLFormElement) { return Object.fromEntries(new FormData(form)) as Record<string,string>; }

function Field({ label, children }: { label:string; children:ReactNode }) {
  return <label className="block text-sm font-medium text-slate-800">{label}{children}</label>;
}
export default function Operations({ projects, managed, defaultProjectId, allowAllProjects=false, assessmentTools, codeOnlyAssessment, companyIntakeUrl, companyRosterFromLms=false, companySkillTools=false, companyInboxTools=false, companySkillWriteProjects=[], companySkillReadProjects=[], companyTransferProjects=NO_TRANSFER_PROJECTS, companyCacheAccount, companyCacheProjects=[], companyName=DEFAULT_WORKER_COMPANY }: { projects:Project[]; managed:Array<Project & {hasLegacy:boolean}>; defaultProjectId?:string; allowAllProjects?:boolean; assessmentTools:boolean; codeOnlyAssessment:boolean; companyIntakeUrl?:string; companyRosterFromLms?:boolean; companySkillTools?:boolean; companyInboxTools?:boolean; companySkillWriteProjects?:string[]; companySkillReadProjects?:string[]; companyTransferProjects?:readonly {id:string;lmsId:string}[]; companyCacheAccount?:string; companyCacheProjects?:string[]; companyName?:string }) {
  const [projectId,setProjectId]=useState(defaultProjectId ?? managed[0]?.id ?? "");
  const [tab,setTab]=useState<Tab>("COMPANY");
  const [archived,setArchived]=useState(false);
  const [search,setSearch]=useState("");
  const freshAction=useRef<string|null>(null);
  const [readCache]=useState(() => createWorkforceReadCache<ReadValue>());
  const [companyCache]=useState(() => createWorkforceReadCache<LmsCompanyWorker[]>());
  const [companyRevision,setCompanyRevision]=useState(0);
  useEffect(()=>{
    if(!companyTransferProjects.length||typeof BroadcastChannel==="undefined")return;
    const channel=new BroadcastChannel("sitetalent-company-transfer-v1");
    channel.onmessage=({data})=>{
      if(!data||data.kind!=="company-transfer-accepted"||typeof data.source!=="string"||typeof data.destination!=="string")return;
      const affected=companyTransferProjects.filter(p=>p.lmsId===data.source||p.lmsId===data.destination).map(p=>p.id);
      if(!affected.length)return;
      companyCache.invalidate([...affected,ALL_PROJECTS]);
      if(projectId===ALL_PROJECTS||affected.includes(projectId))setCompanyRevision(n=>n+1);
    };
    return ()=>channel.close();
  },[companyCache,companyTransferProjects,projectId]);
  const [snapshot,setSnapshot]=useState<{action:string;value:ReadValue}|null>(null);
  const [pageTrail,setPageTrail]=useState<string[]>([""]);
  const [dialog,setDialog]=useState<Dialog|null>(null);
  const [addPortrait,setAddPortrait]=useState<File|null>(null);
  const [takingPortrait,setTakingPortrait]=useState(false);
  const [skills,setSkills]=useState<Skills>({});
  const [history,setHistory]=useState<AuditEvent[]>([]);
  const [historyLoaded,setHistoryLoaded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [pendingRead,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [revision,setRevision]=useState(0);
  const [importMode,setImportMode]=useState<ImportMode|null>(null);
  const [file,setFile]=useState<File|null>(null);
  const workbookInput=useRef<HTMLInputElement>(null);
  const [full,setFull]=useState(false);
  const [scope,setScope]=useState("");
  const [part,setPart]=useState(1);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [reason,setReason]=useState("");
  const [decision,setDecision]=useState<{order:Transfer;value:"ACCEPT"|"REJECT"|"CANCEL"}|null>(null);
  const [groupOpen,setGroupOpen]=useState(false);
  const [groupRoster,setGroupRoster]=useState<Worker[]|null>(null);
  const [groupLoadError,setGroupLoadError]=useState("");
  const [groupRevision,setGroupRevision]=useState(0);
  const category:WorkerKind=tab==="TRANSFERS"?"COMPANY":tab;
  const nativeCompanyIntake = category==="COMPANY" ? companyIntakeUrl : undefined;
  const companyTransferSourceIds = useMemo(() => Object.fromEntries(companyTransferProjects.flatMap(p=>[[p.id,p.lmsId],[p.lmsId,p.lmsId]])),[companyTransferProjects]);
  const project=managed.find(p=>p.id===projectId);
  const allProjects=allowAllProjects&&projectId===ALL_PROJECTS;
  const name=(id:string)=>projects.find(p=>p.id===id)?.name ?? id;
  const pageCursor=pageTrail.at(-1)??"";
  const allParams=new URLSearchParams({scope:"all"});
  if(tab!=="TRANSFERS"){allParams.set("kind",tab);if(archived)allParams.set("archive","yes");}
  if(pageCursor)allParams.set("cursor",pageCursor);
  const useLmsCompanyRoster=tab==="COMPANY"&&companyRosterFromLms;
  const loadAction=useLmsCompanyRoster?"":allProjects ? (tab==="TRANSFERS"?"transfers?":"roster?")+allParams : projectId ? workforceReadAction(tab==="TRANSFERS"
    ? { projectId, panel: tab }
    : { projectId, panel: tab, archived }) : "";
  const value=snapshot?.action===loadAction ? snapshot.value : undefined;
  const allPage=allProjects&&value&&!Array.isArray(value)?value:undefined;
  const activeSiteIds=new Set(allPage?.activeProjectIds??managed.map(p=>p.id));
  const records=Array.isArray(value)?value:allPage?.items;
  // A new scope is pending even during the render before its effect begins.
  const loading=pendingRead || (!!loadAction && value===undefined && !error);
  const workers=useMemo(() => tab==="TRANSFERS" ? [] : (records as Worker[] | undefined) ?? [], [tab,records]);
  const orders=tab==="TRANSFERS" ? (records as Transfer[] | undefined) ?? [] : [];
  const refresh=()=>{
    if(useLmsCompanyRoster){companyCache.invalidate([projectId]);setCompanyRevision(n=>n+1);return;}
    freshAction.current=allProjects?null:loadAction;
    readCache.clear(); setSnapshot(null); setLoading(Boolean(loadAction));
    if(allProjects)setPageTrail([""]);
    setRevision(n=>n+1);
  };
  const refreshChanged=(actions:string[])=>{
    readCache.invalidate(actions);
    // Aggregate pages combine several slice revisions; invalidate all locally
    // cached aggregate pages rather than serving stale cursor results.
    readCache.invalidateWhere(key=>key.includes("?scope=all"));
    if(allProjects||actions.includes(loadAction)){
      setSnapshot(null);setLoading(true);setRevision(n=>n+1);
    }
    if(groupOpen&&rosterActions(projectId,workforceTabs).some(action=>actions.includes(action)))setGroupRevision(n=>n+1);
  };
  const resetPreview=()=>{setPreview(null);setSelected([]);setReason("");};
  const closeImport=()=>{setImportMode(null);setFile(null);setPart(1);setFull(false);setScope("");resetPreview();};
  const openImport=(mode:ImportMode)=>{closeImport();setImportMode(mode);setError("");};
  const api=useCallback(async <T,>(action:string,opt?:RequestInit):Promise<T> => {
    try{return await request<T>(action,opt);}
    catch(error){
      if(error instanceof WorkforceApiError && (error.status===401 || error.status===403)){
        companyCache.clear();readCache.clear();setSnapshot(null);setHistory([]);setPreview(null);
        setDialog(null);setAddPortrait(null);setDecision(null);setGroupOpen(false);setGroupRoster(null);setSkills({});setImportMode(null);setFile(null);setLoading(false);
      }
      throw error;
    }
  },[readCache,companyCache]);
  const loadArchive=useCallback((cursor:string|null,signal:AbortSignal)=>{
    const params=new URLSearchParams({kind:category,...(allProjects?{scope:"all"}:{projectId})});
    if(cursor)params.set("cursor",cursor);
    return api<AllProjectsPage<Worker>>("archive-roster?"+params,{signal});
  },[api,allProjects,projectId,category]);
  const restoreFromArchive=async(w:Worker)=>{
    setBusy(true);
    try {
      await api("worker-restore",json({kind:w.kind,workerId:w.id,projectId:w.projectId,expectedRevision:w.revision}));
      refreshChanged(rosterActions(w.projectId,[w.kind]));
    } finally {setBusy(false);}
  };
  useEffect(() => {
    const discard=()=>{companyCache.clear();readCache.clear();setSnapshot(null);setHistory([]);setPreview(null);setDialog(null);setAddPortrait(null);setDecision(null);setGroupOpen(false);setGroupRoster(null);setSkills({});setImportMode(null);setFile(null);};
    // A normal sign-out/full navigation discards private data; do not reuse a
    // history-restored page after a browser back/forward-cache transition.
    const onRestore=(event:PageTransitionEvent)=>{if(event.persisted)window.location.reload();};
    window.addEventListener("pagehide",discard);
    window.addEventListener("pageshow",onRestore);
    return ()=>{
      companyCache.clear();readCache.clear();
      window.removeEventListener("pagehide",discard);
      window.removeEventListener("pageshow",onRestore);
    };
  },[readCache,companyCache]);
  useEffect(() => {
    if (!loadAction) {setLoading(false);return;}
    const fresh=freshAction.current===loadAction;
    freshAction.current=null;
    let current=true;
    setError("");
    const cached=readCache.peek(loadAction);
    if(cached!==undefined){setSnapshot({action:loadAction,value:cached});setLoading(false);return;}
    setLoading(true);setSnapshot(null);
    void readCache.read(loadAction,signal=>api<ReadValue>(fresh?loadAction+"&fresh=yes":loadAction,{signal}))
      .then(value=>{if(current)setSnapshot({action:loadAction,value});})
      .catch(e=>{if(current&&e?.name!=="AbortError")setError(e instanceof Error?e.message:"ดำเนินการไม่ได้");})
      .finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[loadAction,revision,api,readCache]);

  useEffect(()=>{
    if(!groupOpen||!projectId||allProjects)return;
    let current=true;
    setGroupRoster(null);setGroupLoadError("");
    void Promise.all(workforceTabs.map(kind=>{
      const key=workforceReadAction({projectId,panel:kind,archived:false});
      return readCache.read(key,signal=>api<Worker[]>(key,{signal}));
    })).then(rows=>{if(current)setGroupRoster(rows.flat() as Worker[]);})
      .catch(e=>{if(current)setGroupLoadError(e instanceof Error&&e.name!=="AbortError"?e.message:"ยังโหลดรายชื่อไม่สำเร็จ");});
    return ()=>{current=false;};
  },[groupOpen,groupRevision,projectId,allProjects,api,readCache]);

  const shown=useMemo(()=>{
    const q=search.trim().toLocaleLowerCase("th");
    const projectNames=new Map(projects.map(p=>[p.id,p.name]));
    return q ? workers.filter(w=>[w.code,w.name,w.position,w.contractor,...(allProjects?[projectNames.get(w.projectId)??w.projectId]:[])]
      .some(v=>v.toLocaleLowerCase("th").includes(q))) : workers;
  },[search,workers,allProjects,projects]);
  const incoming=orders.filter(o=>o.destinationProjectId===projectId);
  const outgoing=orders.filter(o=>o.sourceProjectId===projectId);
  const run=async (work:()=>Promise<void>)=>{
    if (busy) return;
    setBusy(true);setError("");setNotice("");
    try{await work();}catch(e){setError(e instanceof Error?e.message:"ดำเนินการไม่ได้");}
    finally{setBusy(false);}
  };
  const selectPage=(next:Tab,id=projectId)=>{
    if(next===tab && id===projectId)return;
    setNotice("");setError("");setLoading(true);
    setTab(next);setProjectId(id);setPageTrail([""]);setSearch("");setDialog(null);setAddPortrait(null);setDecision(null);setGroupOpen(false);setGroupRoster(null);closeImport();
  };
  const open=(mode:Dialog["mode"],worker?:Worker)=>{
    if(allProjects&&(mode==="ADD"||mode==="QUEUE"))return;
    setError("");setAddPortrait(null);setDialog({mode,worker});
    if(mode==="SKILL") setSkills({...worker?.skills});
    if(mode==="HISTORY" && worker){
      setHistory([]);setHistoryLoaded(false);
      void run(async()=>{setHistory(await api<AuditEvent[]>("history?"+new URLSearchParams({kind:worker.kind,workerId:worker.id})));setHistoryLoaded(true);});
    }
  };
  const submitWorker=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();if(!dialog||(dialog.mode==="ADD"&&takingPortrait))return;
    const values=required(e.currentTarget), w=dialog.worker;
    if(!w&&!project)return;
    const common=w?{kind:w.kind,workerId:w.id,expectedRevision:w.revision}:{kind:category,projectId};
    const route={ADD:"worker-create",EDIT:"worker-edit",ARCHIVE:"worker-archive",ARCHIVE_MANAGEMENT:"",TRANSFER:"transfer-create",SKILL:"assessment",HISTORY:"",ASSESS_TOOLS:"",QUEUE:""}[dialog.mode];
    if(!route)return;
    void run(async()=>{
      const portrait=dialog.mode==="ADD"&&assessmentTools?addPortrait:null;
      if(portrait){
        const body=new FormData();
        for(const [k,v] of Object.entries({...values,kind:category,projectId}))body.set(k,v);
        body.set("photo",portrait);
        await assessmentRequest("create-worker-photo",body);
      }else await api(route,json({...values,...common,...(dialog.mode==="SKILL"?{skills}:{})}));
      setDialog(null);setAddPortrait(null);
      const source=w?.projectId??projectId;
      refreshChanged([...rosterActions(source,[w?.kind??category]),
        ...(dialog.mode==="TRANSFER"?transferActions(source,values.destinationProjectId):[])]);
      setNotice(portrait?"เพิ่มแรงงานแล้ว · รูปอยู่ในคิวรออนุมัติ":
        dialog.mode==="TRANSFER"?"สร้างใบงานแล้ว แรงงานยังอยู่ต้นทางจนกว่าปลายทางจะกดรับ":
        dialog.mode==="ARCHIVE"?"เก็บเข้าประวัติแล้ว ไม่ได้ลบข้อมูล":"บันทึกแล้ว");
    });
  };
  const workbookBody=()=>{
    const form=new FormData();
    if (file)form.set("file",file);
    form.set("projectId",projectId);form.set("kind",category);
    if(full) form.set("fullRoster","yes");
    if(scope.trim() && category==="CONTRACTOR") form.set("contractorScope",scope.trim());
    return form;
  };
  const previewImport=()=>void run(async()=>{
    resetPreview();
    const result=importMode==="LEGACY" ? await api<Preview>("legacy-preview",json({projectId,part})) :
      await api<Preview>("import-preview",{method:"POST",body:workbookBody()});
    setPreview(result);
  });
  const confirmImport=()=>void run(async()=>{
    if(!preview?.canApply)return;
    let result:{added:number;unchanged:number;archived:number};
    if(importMode==="LEGACY")result=await api("legacy-apply",json({projectId,part,fingerprint:preview.fingerprint,sourceVersion:preview.sourceVersion}));
    else{
      const body=workbookBody();
      body.set("fingerprint",preview.fingerprint);
      if(selected.length){selected.forEach(id=>body.append("archiveIds",id));body.set("archiveReason",reason);}
      result=await api("import-apply",{method:"POST",body});
    }
    const next=importMode==="LEGACY" && preview.parts && part<preview.parts ? part+1 : null;
    resetPreview();
    if(result.added||result.archived)refreshChanged(rosterActions(projectId,[category]));
    if(next) setPart(next); else closeImport();
    setNotice(`เพิ่ม ${result.added} · คงเดิม ${result.unchanged} · เก็บเข้าประวัติ ${result.archived}${next ? " · ตรวจชุดถัดไปก่อนยืนยัน" : ""}`);
  });
  const submitGroup=(input:GroupTransferInput)=>void run(async()=>{
    await api<Transfer>("transfer-group-create",json(input));
    setGroupOpen(false);setGroupRoster(null);
    refreshChanged([...rosterActions(input.sourceProjectId,input.workers.map(w=>w.kind)),
      ...transferActions(input.sourceProjectId,input.destinationProjectId)]);
    setNotice(`ส่งใบงานโอนแบบกลุ่ม ${input.workers.length} คนแล้ว ทั้งหมดยังอยู่ต้นทางจนกว่าปลายทางจะกดรับ`);
  });

  const navigationId=useId();
  const lastRosterTab=useRef<WorkerKind>("COMPANY");
  const rosterButtons=useRef<Partial<Record<WorkerKind,HTMLButtonElement | null>>>({});
  const [focusKind,setFocusKind]=useState<WorkerKind>("COMPANY");
  const openRoster=(next:WorkerKind)=>{
    lastRosterTab.current=next;
    setFocusKind(next);
    if(tab!==next) selectPage(next);
  };
  const moveTabFocus=(e:KeyboardEvent<HTMLButtonElement>,current:WorkerKind)=>{
    let next:WorkerKind;
    if(e.key==="Home") next="COMPANY";
    else if(e.key==="End") next="CONTRACTOR";
    else if(e.key==="ArrowLeft"||e.key==="ArrowRight") next=current==="COMPANY"?"CONTRACTOR":"COMPANY";
    else return;
    e.preventDefault();
    rosterButtons.current[next]?.focus();
  };
  const tabId=(kind:WorkerKind)=>`${navigationId}-tab-${kind}`;
  const panelId=(kind:WorkerKind)=>`${navigationId}-panel-${kind}`;
  const showOrders=(items:Transfer[],direction:"incoming"|"outgoing"|"all")=>(
    <div className="space-y-3">
      <h3 className="font-semibold">{direction==="all"?"ใบงานทุกโครงการ":direction==="incoming"?"งานเข้าที่ต้องรับ":"ใบงานที่ส่งออก"}</h3>
      {items.length===0&&<p className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">{direction==="all"?"ไม่พบใบงานในหน้านี้":"ยังไม่มีใบงาน"}</p>}
      {items.map(o=> <article key={o.id} className={`space-y-2 rounded-xl border p-4 ${o.members?"border-teal-300 border-l-4 bg-teal-50":"border-slate-200 bg-white"}`}>
        <div className="flex flex-wrap justify-between gap-2">
          <h4 className="break-words font-semibold">{o.members?`โอนย้ายแบบกลุ่ม · ${o.members.length} คน`:<>{o.workerName} <span className="text-sm text-slate-600">· {o.workerCode}</span></>}</h4>
          <span className={`rounded-full px-2 py-1 text-xs font-semibold ${o.members?"bg-teal-100 text-teal-900":"bg-purple-50 text-purple-800"}`}>{transferName[o.status]}</span>
        </div>
        <p className="text-sm">{!o.members&&`${kindName[o.kind]} · `}{name(o.sourceProjectId)} → {name(o.destinationProjectId)}</p>
        {o.members&&<details className="text-sm"><summary className="cursor-pointer font-medium text-teal-950">ดูรายชื่อในใบงาน ({o.members.length})</summary><ul className="mt-2 max-h-48 list-inside list-disc space-y-1 overflow-auto">{o.members.map(m=><li key={`${m.kind}:${m.workerId}`} className="break-words">{m.workerCode} · {m.workerName} · {kindName[m.kind]}</li>)}</ul></details>}
        <p className="break-words text-sm text-slate-700">เหตุผล: {o.reason}</p>
        <p className="text-xs text-slate-600">ใบงาน {o.id.slice(0,8)} · {thDate(o.createdAt)}{o.decidedAt?` · ดำเนินการ ${thDate(o.decidedAt)}`:""}</p>
        {o.decisionReason&&<p className="break-words text-sm text-slate-700">{o.decisionReason}</p>}
        {o.status==="PENDING_RECEIPT"&&<div className="flex flex-wrap gap-2">
          {(direction==="incoming"||(direction==="all"&&activeSiteIds.has(o.destinationProjectId)))&&<>
            {direction==="all"&&<span className="w-full text-xs font-medium text-slate-600">ดำเนินการที่ปลายทาง: {name(o.destinationProjectId)}</span>}
            <button className={primary} onClick={()=>setDecision({order:o,value:"ACCEPT"})}>รับเข้าโครงการ</button>
            <button className={secondary} onClick={()=>setDecision({order:o,value:"REJECT"})}>ไม่รับ</button>
          </>}
          {(direction==="outgoing"||(direction==="all"&&activeSiteIds.has(o.sourceProjectId)))&&<>
            {direction==="all"&&<span className="w-full text-xs font-medium text-slate-600">ดำเนินการที่ต้นทาง: {name(o.sourceProjectId)}</span>}
            <button className={secondary} onClick={()=>setDecision({order:o,value:"CANCEL"})}>ยกเลิกใบงาน</button>
          </>}
        </div>}
      </article>)}
    </div>
  );
  if(managed.length===0)return <p className="rounded-xl border bg-white p-5 text-slate-700">บัญชีนี้ยังไม่มีโครงการที่เปิดใช้งาน กรุณาให้ผู้ดูแลส่วนกลางกำหนดสิทธิ์ก่อน</p>;
  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4" aria-label="ขอบเขตงาน">
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <Field label="โครงการก่อสร้าง"><select className={field} value={projectId} onChange={e=>selectPage(tab,e.target.value)} disabled={busy}>
            {!projectId&&<option value="" disabled>เลือกโครงการ</option>}
            {allowAllProjects&&<option value={ALL_PROJECTS}>ทุกโครงการ</option>}
            {managed.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select></Field>
          <button type="button" className={secondary} onClick={refresh} disabled={busy||loading}
            aria-describedby={`${navigationId}-refresh-help`}>รีเฟรชข้อมูล</button>
          <p id={`${navigationId}-refresh-help`} className="text-xs text-slate-600 sm:col-span-2">
            หากมีคนอื่นเพิ่งแก้ไขข้อมูลหรือรับโอน กดรีเฟรชเพื่อดูข้อมูลล่าสุด
          </p>
          {allProjects&&<p className="rounded-lg bg-violet-50 p-2 text-sm text-violet-900 sm:col-span-2">
            มุมมองรวมแสดงเฉพาะโครงการที่เปิดใช้งาน หากต้องการเพิ่มรายคน นำเข้า Excel โอนแบบกลุ่ม หรือตรวจข้อเสนอ ให้เลือกโครงการเดียวก่อน
          </p>}
        </div>
        <div className={`grid grid-cols-1 gap-2 border-t border-slate-200 pt-4 ${assessmentTools?"sm:grid-cols-3":"sm:grid-cols-2"}`} role="group" aria-label="พื้นที่ทำงาน">
          <button type="button" disabled={busy} id={`${navigationId}-roster-switch`} aria-pressed={tab!=="TRANSFERS"}
            aria-controls={`${navigationId}-roster-area`} className={tab!=="TRANSFERS"?primary:secondary}
            onClick={()=>{if(tab==="TRANSFERS")openRoster(lastRosterTab.current);}}>ทะเบียนแรงงาน</button>
          <button type="button" disabled={busy} id={`${navigationId}-transfer-switch`} aria-pressed={tab==="TRANSFERS"}
            aria-controls={`${navigationId}-transfer-area`} className={tab==="TRANSFERS"?primary:secondary}
            onClick={()=>{if(tab!=="TRANSFERS")selectPage("TRANSFERS");}}>ใบงานรับโอน</button>
          {assessmentTools&&<button type="button" disabled={busy||allProjects} className={secondary} onClick={()=>open("QUEUE")}>ตรวจข้อเสนอประเมิน</button>}
        </div>
      </section>
      {notice&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {error&&!dialog&&!decision&&!groupOpen&&!importMode&&<p role="alert" className="whitespace-pre-line rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
      {loading&&<p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700">กำลังโหลดข้อมูล…</p>}
      <section id={`${navigationId}-transfer-area`} aria-labelledby={`${navigationId}-transfer-switch`} hidden={tab!=="TRANSFERS"}>
        {tab==="TRANSFERS"&&allProjects&&!loading&&showOrders(orders,"all")}
        {tab==="TRANSFERS"&&!allProjects&&<div className="grid gap-4 md:grid-cols-2">
          {showOrders(incoming,"incoming")}{showOrders(outgoing,"outgoing")}
        </div>}
      </section>
      <section id={`${navigationId}-roster-area`} aria-labelledby={`${navigationId}-roster-switch`} hidden={tab==="TRANSFERS"} className="space-y-4">
        <div role="tablist" aria-label="ประเภททะเบียนแรงงาน"
          className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:max-w-xl">
          {workforceTabs.map(kind=><button key={kind} type="button" role="tab" id={tabId(kind)} aria-controls={panelId(kind)}
            aria-selected={tab===kind} tabIndex={focusKind===kind?0:-1} disabled={busy}
            ref={node=>{rosterButtons.current[kind]=node;}}
            onFocus={()=>setFocusKind(kind)} onKeyDown={e=>moveTabFocus(e,kind)} onClick={()=>openRoster(kind)}
            className={baseButton+" w-full px-2 "+(tab===kind
              ?"bg-white text-purple-800 shadow-sm ring-1 ring-purple-600"
              :"text-slate-700 hover:bg-white/70")}>
            {kindName[kind]}
          </button>)}
        </div>
        {workforceTabs.map(kind=><div key={kind} role="tabpanel" id={panelId(kind)} aria-labelledby={tabId(kind)}
          hidden={tab!==kind} tabIndex={0} className="space-y-4 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600">
        {tab===kind&&(useLmsCompanyRoster?<CompanyLmsRoster cacheAccount={companyCacheProjects.includes(projectId)?companyCacheAccount:undefined} companyName={companyName} photoTools={assessmentTools} skillTools={companySkillTools} inboxTools={companyInboxTools} skillWriteProjects={companySkillWriteProjects} skillReadProjects={companySkillReadProjects} transferProjects={companyTransferSourceIds} key={projectId} projectId={projectId} revision={companyRevision} cache={companyCache} projects={projects} intakeUrl={companyIntakeUrl??"https://labor-management-system-33b06.web.app/dc-management"}/>:<>
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-lg font-semibold">ทะเบียน{kindName[category]}</h2>
          <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
            {nativeCompanyIntake
              ? <a className={primary} href={nativeCompanyIntake} target="_blank" rel="noopener noreferrer">เพิ่มรายชื่อ / เทมเพลตใน LMS (เปิดแท็บใหม่)</a>
              : <AddWorkersMenu disabled={allProjects} onSingle={()=>open("ADD")} onExcel={()=>openImport("WORKBOOK")}
                onLegacy={category==="CONTRACTOR"&&project?.hasLegacy?()=>openImport("LEGACY"):undefined}/>}
            <button type="button" className={secondary} disabled={busy||allProjects||projects.every(p=>p.id===projectId)} onClick={()=>{setError("");setGroupLoadError("");setGroupRoster(null);setGroupOpen(true);}}>โอนย้ายแบบกลุ่ม</button>
          </div>
          {nativeCompanyIntake&&<p className="mt-3 text-sm text-slate-600">ในหน้า จัดการแรงงานรายวัน (DC) ของ LMS ให้เลือก สร้างแรงงานรายวันใหม่, ดาวน์โหลดเทมเพลต หรือ นำเข้าจากไฟล์ รายการที่เพิ่มใน LMS อาจยังไม่แสดงในทะเบียนหน้านี้</p>}
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="min-w-0 flex-1"><Field label="ค้นหาในทะเบียน"><input className={field} value={search} onChange={e=>setSearch(e.target.value)} placeholder="ชื่อ รหัส ตำแหน่ง หรือผู้รับเหมา"/></Field></div>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={e=>{setArchived(e.target.checked);setPageTrail([""]);}}/> รวมรายชื่อเก็บถาวร</label>
            <button type="button" disabled={busy} className={secondary} onClick={()=>open("ARCHIVE_MANAGEMENT")}>จัดการรายชื่อเก็บถาวร</button>
            {allProjects&&<p className="w-full text-xs text-slate-600">ค้นหาภายในหน้านี้ด้วยชื่อ รหัส ตำแหน่ง ผู้รับเหมา หรือชื่อโครงการ</p>}
          </div>
        </section>
        {importMode&&<AppDialog wide closeDisabled={busy}
          title={importMode==="LEGACY"?"ตรวจข้อมูลเดิมของผู้รับเหมา":"นำเข้ารายชื่อจาก Excel"}
          close={()=>{closeImport();setError("");}}>
          <div className="space-y-4">
          <p className="text-sm text-slate-600">{kindName[category]} · {name(projectId)}</p>
          {error&&<p role="alert" className="whitespace-pre-line rounded-lg bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
          {importMode==="WORKBOOK"?<>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/50 p-3">
                <h4 className="text-sm font-semibold text-slate-900">1. เตรียมไฟล์{kindName[category]}</h4>
                <p className="text-sm text-slate-700">ใช้เทมเพลตให้ตรงกับทะเบียนที่เลือก</p>
                <a className={primary+" w-full sm:w-auto"} href={`/api/workforce/template?kind=${category}`}>
                  ดาวน์โหลดเทมเพลต Excel
                </a>
              </div>
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <h4 className="text-sm font-semibold text-slate-900">2. เลือกไฟล์ที่กรอกแล้ว</h4>
                <p id={`${navigationId}-file-help`} className="text-sm text-slate-700">ไฟล์ .xlsx ไม่เกิน 1 MiB (1,048,576 ไบต์) และสูงสุด 150 รายชื่อ</p>
                <input ref={workbookInput} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={e=>{setFile(e.target.files?.[0]??null);setError("");resetPreview();}} />
                <button type="button" className={secondary+" w-full sm:w-auto"} disabled={busy}
                  aria-describedby={`${navigationId}-file-help ${navigationId}-file-name`}
                  onClick={()=>workbookInput.current?.click()}>
                  {file?"เปลี่ยนไฟล์":"เลือกไฟล์ Excel"}
                </button>
                <p id={`${navigationId}-file-name`} role="status" className="break-all text-sm text-slate-700">
                  {file?`${file.name} · ${Math.ceil(file.size/1024).toLocaleString("th-TH")} KiB`:"ยังไม่ได้เลือกไฟล์"}
                </p>
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={full} onChange={e=>{setFull(e.target.checked);resetPreview();}}/>
              <span>ไฟล์นี้เป็นรายชื่อครบทั้งขอบเขตที่เลือก ให้แสดงรายชื่อที่หายไปเพื่อยืนยัน<br/><span className="text-slate-600">ไม่เลือก = เพิ่มอย่างเดียว ไม่มีการนำรายชื่อเดิมออก</span></span>
            </label>
            {category==="CONTRACTOR"&&<Field label="ขอบเขตบริษัทผู้รับเหมา (เว้นว่าง = ทุกบริษัทในโครงการ)"><input className={field} value={scope} onChange={e=>{setScope(e.target.value);resetPreview();}}/></Field>}
          </>:<>
            <p className="text-sm text-slate-700">อ่านเฉพาะไซต์ที่ผูกไว้ เพิ่มรายชื่อใหม่พร้อมทักษะเดิม ไม่เขียนทับคนเดิมหรือเก็บใครออกจากทะเบียน คะแนน 0 ที่บันทึกไว้จะคงเดิม ระบบไม่สามารถบอกย้อนหลังได้ว่า 0 ใดเคยเป็นช่องว่าง</p>
            <Field label="ชุดข้อมูล"><input className={field} type="number" min="1" value={part} onChange={e=>{setPart(Number(e.target.value));resetPreview();}}/></Field>
          </>}
          <button className={secondary} onClick={previewImport} disabled={busy||(importMode==="WORKBOOK"&&!file)}>ตรวจตัวอย่าง</button>
          {preview&&<div className="space-y-3 rounded-lg border border-purple-100 bg-purple-50/60 p-3">
            <p className="font-semibold">เพิ่ม {preview.additions.length} · คงเดิม {preview.unchanged.length} · ไม่พบในไฟล์ {preview.missing.length}</p>
            {preview.parts&&<p className="text-sm">ชุด {preview.part} จาก {preview.parts} · ต้นทางทั้งหมด {preview.total} รายชื่อ</p>}
            {preview.issues.length>0&&<div role="alert" className="rounded bg-rose-50 p-2 text-sm text-rose-900">
              <p className="font-semibold">ยังยืนยันไม่ได้ กรุณาแก้รายการต่อไปนี้</p>
              <ul className="mt-1 list-inside list-disc">{preview.issues.map((i,n)=><li key={n}>รายการ {i.row} {i.code&&`(${i.code})`}: {i.message}</li>)}</ul>
            </div>}
            {preview.additions.length>0&&<details open className="text-sm"><summary className="cursor-pointer font-semibold">รายชื่อที่จะเพิ่ม</summary>
              <ul className="max-h-40 overflow-auto">{preview.additions.map(w=><li key={w.code}>{w.code} · {w.name}{w.contractor?` · ${w.contractor}`:""}</li>)}</ul>
            </details>}
            {preview.missing.length>0&&<fieldset className="space-y-2">
              <legend className="text-sm font-semibold">ไม่พบในไฟล์ล่าสุด (คงอยู่ถ้าไม่เลือก)</legend>
              <div className="max-h-52 space-y-1 overflow-auto">{preview.missing.map(w=><label key={w.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" checked={selected.includes(w.id)} onChange={e=>setSelected(s=>e.target.checked?[...s,w.id]:s.filter(id=>id!==w.id))}/>{w.code} · {w.name}{w.contractor?` · ${w.contractor}`:""}
              </label>)}</div>
              {selected.length>0&&<Field label="เหตุผลที่เก็บรายชื่อที่เลือกเข้าประวัติ"><input className={field} value={reason} onChange={e=>setReason(e.target.value)} maxLength={400}/></Field>}
            </fieldset>}
            <button className={primary} disabled={busy||!preview.canApply||(selected.length>0&&!reason.trim())} onClick={confirmImport}>
              ยืนยัน{selected.length?`และเก็บเข้าประวัติ ${selected.length} คน`:"บันทึกเฉพาะรายการใหม่"}
            </button>
          </div>}
          </div>
        </AppDialog>}
        <section aria-label="รายชื่อแรงงาน">
          <p role="status" className="mb-2 text-sm text-slate-600">{shown.length} รายชื่อ{allProjects?"ในหน้านี้":""}</p>
          {!loading&&shown.length===0&&<p className="rounded-xl border bg-white p-4 text-slate-700">ไม่พบรายชื่อตามเงื่อนไข</p>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map(w=>{
              const active=w.status==="ACTIVE", pending=Boolean(w.pendingTransferId);
              return <WorkerCard key={w.id} worker={w} projectName={name(w.projectId)} companyName={companyName}
                  onPortrait={assessmentTools?()=>open("ASSESS_TOOLS",w):undefined}
                  renderMenu={actions=><WorkerActionMenu name={`${w.code} · ${w.name}`} dialogOpen={Boolean(dialog)} actions={actions}/>}
                  actions={[
                    { label:active&&!pending?"ดูและประเมินทักษะ":"ดูทักษะ", run:()=>open("SKILL",w) },
                    { label:"ประวัติ", run:()=>open("HISTORY",w) },
                    ...(assessmentTools ? [{ label:codeOnlyAssessment?"รูปแรงงาน":w.hasPortrait?"ดูรูปและรหัสเสนอ":"รูปและรหัสเสนอ", run:()=>open("ASSESS_TOOLS",w) }] : []),
                    ...(active&&!pending ? [
                      { label:"แก้ไข", run:()=>open("EDIT",w) },
                      { label:"โอนย้าย", run:()=>open("TRANSFER",w) },
                      { label:"เก็บถาวร", run:()=>open("ARCHIVE",w), danger:true },
                    ] : []),
                  ]}/>;
            })}
          </div>
        </section>
        </>)}
        </div>)}
      </section>
      {allProjects&&(pageTrail.length>1||allPage?.next)&&<nav aria-label="หน้ารายการทุกโครงการ" className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondary} disabled={busy||loading||pageTrail.length<2} onClick={()=>setPageTrail(p=>p.slice(0,-1))}>หน้าก่อนหน้า</button>
        <span aria-live="polite" className="px-2 text-sm text-slate-700">หน้า {pageTrail.length}</span>
        <button type="button" className={secondary} disabled={busy||loading||!allPage?.next} onClick={()=>{if(allPage?.next)setPageTrail(p=>[...p,allPage.next!]);}}>หน้าถัดไป</button>
      </nav>}
      {groupOpen&&project&&<AppDialog closeDisabled={busy} wide title="โอนย้ายแบบกลุ่ม" close={()=>{if(!busy){setGroupOpen(false);setGroupRoster(null);setError("");}}}>
        {error&&<p role="alert" className="mb-3 whitespace-pre-line rounded bg-rose-50 p-2 text-sm text-rose-900">{error}</p>}
        <GroupTransfer source={project} projects={projects} workers={groupRoster??[]} loading={groupRoster===null&&!groupLoadError} loadError={groupLoadError} busy={busy} reload={()=>setGroupRevision(n=>n+1)} onSubmit={submitGroup}/>
      </AppDialog>}
      {dialog&&<AppDialog closeDisabled={busy} wide={dialog.mode==="QUEUE"||dialog.mode==="ASSESS_TOOLS"||dialog.mode==="ARCHIVE_MANAGEMENT"} close={()=>{if(!busy){setDialog(null);setAddPortrait(null);setError("");}}} title={({
        ADD:"เพิ่มแรงงานรายคน",EDIT:"แก้ไขรายชื่อ",ARCHIVE:"ยืนยันเก็บเข้าประวัติ",ARCHIVE_MANAGEMENT:"จัดการรายชื่อเก็บถาวร",TRANSFER:"สร้างใบงานโอนย้าย",
        SKILL:"ทักษะปัจจุบันและการประเมิน",HISTORY:"ประวัติรายการ",
        ASSESS_TOOLS:codeOnlyAssessment?"จัดการรูปแรงงาน":"รูปและรหัสเสนอประเมิน",QUEUE:"ตรวจข้อเสนอประเมิน · "+name(projectId),
      })[dialog.mode]}>
        {error&&<p role="alert" className="mb-3 whitespace-pre-line rounded bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
        {dialog.worker&&<p className="mb-3 break-words font-semibold">{dialog.worker.code} · {dialog.worker.name}</p>}
        {dialog.mode==="ARCHIVE_MANAGEMENT"?<ArchiveManagement load={loadArchive} restore={restoreFromArchive} projectName={name} companyName={companyName}
          scopeLabel={kindName[category]+" · "+(allProjects?"ทุกโครงการ":name(projectId))}
          onPortrait={assessmentTools?w=>open("ASSESS_TOOLS",w):undefined}/>:dialog.mode==="ASSESS_TOOLS"&&dialog.worker?<WorkerAssessmentTools worker={dialog.worker} codeOnly={codeOnlyAssessment}/>:dialog.mode==="QUEUE"?<AssessmentQueue key={projectId} projectId={projectId} onChanged={kind=>refreshChanged(rosterActions(projectId,[kind]))}/>:dialog.mode==="HISTORY"?<div className="space-y-2">
          {!historyLoaded?<p>กำลังโหลดประวัติ…</p>:history.length===0?<p>ยังไม่มีประวัติ</p>:
            history.map(h=><article className="rounded border border-slate-200 p-2 text-sm" key={h.id}>
              <p className="font-medium">{({CREATE:"เพิ่มทะเบียน",EDIT:"แก้ไข",ARCHIVE:"เก็บถาวร",RESTORE:"คืนกลับทะเบียน",ASSESS:"ประเมินทักษะ",PHOTO_APPROVE:"อนุมัติรูปแรงงาน",PROPOSAL_REJECT:"ไม่รับข้อเสนอประเมิน",TRANSFER_REQUEST:"ขอโอน",TRANSFER_ACCEPT:"ส่งออกจากไซต์",TRANSFER_RECEIVE:"รับเข้าไซต์",TRANSFER_REJECT:"ไม่รับโอน",TRANSFER_CANCEL:"ยกเลิกโอน"})[h.action]}</p>
              <p className="text-slate-600">{thDate(h.at)} · {h.actorName} · {name(h.projectId)}</p>
              {typeof h.details.reason==="string"&&<p>เหตุผล: {h.details.reason}</p>}
              {h.action==="ASSESS"&&typeof h.details.after==="object"&&h.details.after!==null&&<details>
                <summary className="cursor-pointer text-purple-800">ดูระดับในรอบนี้</summary>
                <ul className="pl-2">{SKILLS.map(s=><li key={s.id}>{s.label}: {skillStatusLabel((h.details.after as Skills)[s.id])}</li>)}</ul>
              </details>}
            </article>)}
        </div>:<form className="space-y-3" onSubmit={submitWorker}>
          {(dialog.mode==="ADD"||dialog.mode==="EDIT")&&<>
            <Field label="รหัสแรงงาน"><input name="code" className={field} required maxLength={64} defaultValue={dialog.worker?.code} disabled={dialog.mode==="EDIT"}/></Field>
            <Field label="ชื่อ–นามสกุล"><input name="name" className={field} required maxLength={120} defaultValue={dialog.worker?.name}/></Field>
            <Field label="ตำแหน่ง"><input name="position" className={field} required maxLength={120} defaultValue={dialog.worker?.position}/></Field>
            {(dialog.worker?.kind??category)==="CONTRACTOR"&&<Field label="บริษัทผู้รับเหมา"><input name="contractor" className={field} required maxLength={140} defaultValue={dialog.worker?.contractor}/></Field>}
            <p className="text-sm text-slate-700">{kindName[dialog.worker?.kind??category]} · {name(dialog.worker?.projectId??projectId)}</p>
            {dialog.mode==="ADD"&&assessmentTools&&<WorkerPortraitPicker value={addPortrait} onChange={photo=>{setAddPortrait(photo);setError("");}} onTaking={setTakingPortrait} disabled={busy}/>}
          </>}
          {dialog.mode==="ARCHIVE"&&<p className="text-sm text-slate-700">จะออกจากรายชื่อที่ใช้งาน แต่ระเบียนและประวัติทักษะยังอยู่ในระบบ</p>}
          {dialog.mode==="TRANSFER"&&<>
            <p className="text-sm font-medium text-slate-800">โครงการต้นทาง: {name(dialog.worker?.projectId??projectId)}</p>
            <Field label="โครงการปลายทาง"><select name="destinationProjectId" className={field} required defaultValue="">
              <option value="" disabled>เลือกโครงการปลายทาง</option>
              {projects.filter(p=>p.id!==(dialog.worker?.projectId??projectId)).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select></Field>
            <p className="text-sm text-slate-700">แรงงานยังอยู่ที่ {name(dialog.worker?.projectId??projectId)} จนกว่าโครงการปลายทางจะกดรับใบงาน</p>
          </>}
          {(dialog.mode==="ARCHIVE"||dialog.mode==="TRANSFER")&&<Field label="เหตุผล"><textarea name="reason" className={field} required maxLength={400}/></Field>}
          {dialog.mode==="SKILL"&&<>
            <p className="text-sm text-slate-700">“รอประเมิน” คือยังไม่มีคะแนน ส่วน “0 · ทำไม่ได้” คือประเมินแล้ว</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {SKILLS.map(s=><Field key={s.id} label={s.label}>
                <span className="block text-xs text-slate-600">ปัจจุบัน: {skillStatusLabel(dialog.worker?.skills[s.id])}</span>
                <select aria-label={s.label} className={field} disabled={dialog.worker?.status!=="ACTIVE"||Boolean(dialog.worker?.pendingTransferId)}
                  value={String(skills[s.id]??"-")} onChange={e=>setSkills(v=>({...v,[s.id]:e.target.value==="-"?null:Number(e.target.value) as 0|1|2}))}>
                  {Object.entries(SKILL_STATUS_LABELS).map(([v,label])=><option key={v} value={v}>{label}</option>)}
                </select>
              </Field>)}
            </div>
            {dialog.worker?.status==="ACTIVE"&&!dialog.worker.pendingTransferId&&<Field label="หมายเหตุการประเมิน"><textarea name="note" className={field} maxLength={400}/></Field>}
          </>}
          {(dialog.mode!=="SKILL"||(dialog.worker?.status==="ACTIVE"&&!dialog.worker.pendingTransferId))&&
            <button type="submit" className={dialog.mode==="ARCHIVE"?danger:primary} disabled={busy||(dialog.mode==="ADD"&&takingPortrait)}>{
              dialog.mode==="ARCHIVE"?"ยืนยันเก็บถาวร":dialog.mode==="TRANSFER"?"ยืนยันสร้างใบงาน":dialog.mode==="SKILL"?"บันทึกผลประเมิน":"บันทึก"
            }</button>}
        </form>}
      </AppDialog>}
      {decision&&<AppDialog closeDisabled={busy} close={()=>{if(!busy){setDecision(null);setError("");}}} title={
        decision.value==="ACCEPT"?"ยืนยันรับเข้าโครงการ":decision.value==="REJECT"?"ยืนยันไม่รับใบงาน":"ยืนยันยกเลิกใบงาน"}>
        {error&&<p role="alert" className="mb-3 rounded bg-rose-50 p-2 text-sm text-rose-900">{error}</p>}
        <form className="space-y-3" onSubmit={e=>{
          e.preventDefault();const form=required(e.currentTarget);
          void run(async()=>{await api("transfer-decide",json({transferId:decision.order.id,decision:decision.value,reason:form.reason}));
            const {sourceProjectId:source,destinationProjectId:destination}=decision.order;
            const kinds=(decision.order.members??[decision.order]).map(w=>w.kind);
            refreshChanged([...transferActions(source,destination),...rosterActions(source,kinds),
              ...(decision.value==="ACCEPT"?rosterActions(destination,kinds):[])]);
            setNotice(decision.value==="ACCEPT"?"รับแรงงานเข้าโครงการแล้ว":"บันทึกผลใบงานแล้ว แรงงานยังอยู่ต้นทาง");setDecision(null);});
        }}>
          {decision.order.members?<><p className="font-semibold">{decision.value==="ACCEPT"?"รับ" : decision.value==="REJECT"?"ไม่รับ":"ยกเลิกโอน"}ทั้งกลุ่ม {decision.order.members.length} คน</p>
            <ul className="max-h-40 list-inside list-disc overflow-auto text-sm">{decision.order.members.map(m=><li key={`${m.kind}:${m.workerId}`} className="break-words">{m.workerCode} · {m.workerName}</li>)}</ul></>:<p>{decision.order.workerCode} · {decision.order.workerName}</p>}
          <p className="text-sm">{name(decision.order.sourceProjectId)} → {name(decision.order.destinationProjectId)}</p>
          <Field label={decision.value==="ACCEPT"?"หมายเหตุ (ถ้ามี)":"เหตุผล"}><textarea className={field} required={decision.value!=="ACCEPT"} name="reason" maxLength={400}/></Field>
          <button type="submit" className={primary} disabled={busy}>ยืนยัน</button>
        </form>
      </AppDialog>}
    </div>
  );
}
