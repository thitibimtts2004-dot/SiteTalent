"use client";
import { useEffect, useState, type FormEvent } from "react";
import AppDialog from "@/components/AppDialog";
import AssessmentPhotoAttachments from "@/components/AssessmentPhotoAttachments";
import { assessmentRequest } from "@/lib/assessment/client";
import type { PortraitGallery } from "@/lib/assessment/contracts";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";
import { ReviewCard } from "./assessment-panels";

type Details={gallery:PortraitGallery & {version:string};pending:{requestId:string;photoCount:number}|null};
const primary="min-h-11 rounded-xl bg-violet-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const secondary="min-h-11 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";
const message=(e:unknown)=>e instanceof Error?e.message:"ดำเนินการไม่ได้";
export const companyPhotoImage=(action:string,w:LmsCompanyWorker,params:Record<string,string>={})=>
  "/api/assessment/company-"+action+"?"+new URLSearchParams({projectId:w.projectId,workerId:w.id,...params});

export default function CompanyPhotoDialog({worker:w,companyName,close,updated}:{worker:LmsCompanyWorker;companyName:string;close:()=>void;updated:(version:string,pending:boolean)=>void}) {
  const [details,setDetails]=useState<Details|null>(null);
  const [files,setFiles]=useState<File[]>([]);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [refresh,setRefresh]=useState(0);
  const ref={projectId:w.projectId,workerId:w.id};
  useEffect(()=>{
    const ctl=new AbortController();
    setError("");
    void assessmentRequest<Details>("company-details?"+new URLSearchParams({projectId:w.projectId,workerId:w.id}),undefined,ctl.signal)
      .then(next=>{if(!ctl.signal.aborted){setDetails(next);updated(next.gallery.version,!!next.pending);}})
      .catch(e=>{if(!ctl.signal.aborted)setError(message(e));});
    return ()=>ctl.abort();
  },[w.projectId,w.id,refresh,updated]);
  async function upload(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(busy||!files.length||!details||details.pending)return;
    setBusy(true);setError("");setNotice("");
    try {
      const body=new FormData();
      body.set("projectId",ref.projectId);body.set("workerId",ref.workerId);
      for(const file of files) body.append("photo",file);
      const result=await assessmentRequest<{requestId:string}>("company-upload",body);
      setDetails({...details,pending:{requestId:result.requestId,photoCount:files.length}});
      updated(details.gallery.version,true);
      setFiles([]);setNotice("ส่งรูปเข้าคิวแล้ว รูปหลักจะไม่เปลี่ยนจนกว่าจะอนุมัติ");
    } catch(e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const pending=details?.pending;
  return <AppDialog wide close={close} closeDisabled={busy} title={"รูปแรงงานบริษัท: "+w.name}>
    <div className="space-y-4">
      <p className="text-sm text-slate-700">{w.code} · {companyName}</p>
      {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error} <button type="button" className="underline" onClick={()=>setRefresh(n=>n+1)}>โหลดใหม่</button></p>}
      {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {!details&&!error&&<p role="status">กำลังโหลดคลังรูป…</p>}
      {details&&<div className="grid gap-3 sm:grid-cols-2">
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50 p-3">
          <h3 className="font-semibold">รูปที่อนุมัติแล้ว ({details.gallery.ids.length}/10)</h3>
          {!details.gallery.ids.length?<p className="mt-3 text-sm text-slate-600">ยังไม่มีรูปที่อนุมัติ</p>:
            <div className="mt-2 grid grid-cols-2 gap-2">{details.gallery.ids.map((id,i)=><figure key={id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="h-24 w-full rounded-lg bg-white object-contain" loading={i>1?"lazy":"eager"} src={companyPhotoImage("photo",w,{photoId:id})} alt={id===details.gallery.coverId?"รูปหลัก":`รูปในคลัง ${i+1}`}/>
              <figcaption className="text-xs">{id===details.gallery.coverId?"รูปหลัก":`รูปในคลัง ${i+1}`}</figcaption>
            </figure>)}</div>}
        </section>
        {w.active&&<section className="min-w-0 space-y-2 rounded-2xl border border-violet-200 bg-violet-50/50 p-3">
          <h3 className="font-semibold">แนบรูปจากหน้าผู้ดูแล</h3>
          <p className="text-sm text-slate-600">{pending?"ตรวจรูปชุดที่รออยู่ด้านล่างก่อนส่งชุดใหม่":"เลือกได้ไม่เกิน 3 รูป กดส่งเข้าคิวตรวจก่อนอนุมัติ"}</p>
          {!pending&&<form onSubmit={upload} className="space-y-2">
            <AssessmentPhotoAttachments files={files} change={setFiles} disabled={busy} buttonClass={secondary}
              firstPreviewAlt="ตัวอย่างไฟล์แนบจากเครื่อง" label={files.length?"แนบรูปเพิ่ม":"เลือกรูปจากเครื่อง"} onError={setError}/>
            <button className={primary} disabled={busy||!files.length}>ส่งรูปเข้าคิวตรวจ</button>
          </form>}
        </section>}
      </div>}
      {details&&pending&&<ReviewCard key={pending.requestId} entry={{
        id:w.id, requestId:pending.requestId, workerId:w.id, workerCode:w.code, workerName:w.name, companyName,
        kind:"COMPANY", type:"PHOTO", status:"PENDING", source:"ADMIN", projectId:w.projectId, generation:0,
        createdAt:"", note:"", photoCount:pending.photoCount, portraitVersion:details.gallery.version,
      }} photoTransport={{
        gallery:async()=>details.gallery,
        portrait:photoId=>companyPhotoImage("photo",w,{photoId}),
        pending:index=>companyPhotoImage("pending-photo",w,{requestId:pending.requestId,index:String(index)}),
        decide:async data=>{
          setBusy(true);
          try {return await assessmentRequest("company-decide",{...ref,...data,requestId:pending.requestId});}
          finally {setBusy(false);}
        },
      }} onDecided={decision=>{setDetails(null);setRefresh(n=>n+1);setNotice(decision==="APPROVE"?"อนุมัติและบันทึกรูปแล้ว":"ไม่รับรูปชุดที่เสนอ");}}/>}
    </div>
  </AppDialog>;
}
