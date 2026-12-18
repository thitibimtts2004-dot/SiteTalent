"use client";
import { useEffect, useState } from "react";
import AppDialog from "@/components/AppDialog";
import { assessmentRequest } from "@/lib/assessment/client";
import type { PortraitGallery } from "@/lib/assessment/contracts";
import type { LmsCompanyWorker } from "@/lib/lms-company-roster";
import { ReviewCard, WorkerAssessmentTools } from "./assessment-panels";

type Details={gallery:PortraitGallery & {version:string};pending:{requestId:string;photoCount:number}|null};
const message=(e:unknown)=>e instanceof Error?e.message:"ดำเนินการไม่ได้";
export const companyPhotoImage=(action:string,w:LmsCompanyWorker,params:Record<string,string>={})=>
  "/api/assessment/company-"+action+"?"+new URLSearchParams({projectId:w.projectId,workerId:w.id,...params});

export default function CompanyPhotoDialog({worker:w,companyName,close,updated}:{worker:LmsCompanyWorker;companyName:string;close:()=>void;updated:(version:string,pending:boolean)=>void}) {
  const [details,setDetails]=useState<Details|null>(null);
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
  const pending=details?.pending;
  return <AppDialog wide close={close} closeDisabled={busy} title="จัดการรูปแรงงาน">
    <div className="space-y-4">
      <p className="text-sm text-slate-700">{w.name} · {w.code} · {companyName}</p>
      {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-900">{error} <button type="button" className="underline" onClick={()=>setRefresh(n=>n+1)}>โหลดใหม่</button></p>}
      {notice&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
      {!details&&!error&&<p role="status">กำลังโหลดคลังรูป…</p>}
      {details&&<WorkerAssessmentTools key={details.gallery.version} codeOnly pending={!!pending} onBusyChange={setBusy}
        worker={{id:w.id,kind:"COMPANY",status:w.active?"ACTIVE":"ARCHIVED",hasPortrait:!!details.gallery.version,pendingTransferId:null}}
        photoTransport={{
          gallery:async()=>details.gallery,
          portrait:photoId=>companyPhotoImage("photo",w,{photoId}),
          upload:async files=>{
            const body=new FormData();
            body.set("projectId",ref.projectId);body.set("workerId",ref.workerId);
            for(const file of files) body.append("photo",file);
            const result=await assessmentRequest<{requestId:string}>("company-upload",body);
            setDetails({...details,pending:{requestId:result.requestId,photoCount:files.length}});
            updated(details.gallery.version,true);
          },
        }}/>}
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
