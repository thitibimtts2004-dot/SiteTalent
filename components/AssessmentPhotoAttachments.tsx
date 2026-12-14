"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_PORTRAIT_BATCH_BYTES, MAX_PROPOSAL_PHOTOS, PORTRAIT_ACCEPT } from "@/lib/assessment/contracts";

export function PersonaIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="h-7 w-7">
    <circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2.5a5 5 0 0 1 5-5h5a5 5 0 0 1 5 5V21"/>
  </svg>;
}

function LocalPreview({file,index,alt}:{file:File;index:number;alt?:string}) {
  const [src,setSrc]=useState("");
  useEffect(()=>{const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url);},[file]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img src={src} alt={alt??`ตัวอย่างไฟล์แนบรูปที่ ${index+1}`} className="h-24 w-full rounded-lg bg-slate-50 object-contain"/> : null;
}

export default function AssessmentPhotoAttachments({files,change,disabled,buttonClass,label,onError,firstPreviewAlt}:{
  files:File[]; change:(files:File[])=>void; disabled:boolean; buttonClass:string; label:string; onError:(message:string)=>void; firstPreviewAlt?:string;
}) {
  const picker=useRef<HTMLInputElement>(null);
  const [notice,setNotice]=useState("");
  return <div className="space-y-2">
    <input ref={picker} type="file" multiple accept={PORTRAIT_ACCEPT} hidden onChange={e=>{
      const chosen=Array.from(e.currentTarget.files??[]);
      e.currentTarget.value="";
      if(!chosen.length)return;
      const next=[...files,...chosen];
      if(next.length>MAX_PROPOSAL_PHOTOS){setNotice("แนบได้ไม่เกิน 3 รูปต่อครั้ง");return;}
      if(next.reduce((sum,file)=>sum+file.size,0)>MAX_PORTRAIT_BATCH_BYTES){setNotice("รูปที่แนบรวมกันต้องไม่เกิน 6 MB");return;}
      if(chosen.some(file=>!PORTRAIT_ACCEPT.split(",").includes(file.type))){setNotice("เลือกรูป JPG, PNG หรือ WebP เท่านั้น");return;}
      setNotice("");onError("");change(next);
    }}/>
    {files.length>0&&<ul className="grid grid-cols-2 gap-2">{files.map((file,i)=><li key={`${i}-${file.name}-${file.lastModified}`} className="min-w-0 rounded-xl border border-violet-200 bg-white p-2">
      <LocalPreview file={file} index={i} alt={i===0?firstPreviewAlt:undefined}/><p className="mt-1 truncate text-xs text-slate-700" title={file.name}>{i+1}. {file.name}</p>
      <button type="button" disabled={disabled} onClick={()=>{change(files.filter((_,index)=>index!==i));setNotice("");onError("");}}
        className="min-h-11 rounded-lg px-2 text-xs font-semibold text-rose-800 underline focus-visible:ring-2 focus-visible:ring-violet-700">เอารูปที่ {i+1} ออก</button>
    </li>)}</ul>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClass} disabled={disabled||files.length>=MAX_PROPOSAL_PHOTOS} onClick={()=>picker.current?.click()}>{label}</button>
      <span className="text-xs text-slate-600">{files.length}/{MAX_PROPOSAL_PHOTOS} รูป</span>
    </div>
    {notice&&<p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs font-medium text-rose-950">{notice}</p>}
    <p className="text-xs text-slate-600">JPG, PNG หรือ WebP รวมไม่เกิน 6 MB</p>
  </div>;
}
