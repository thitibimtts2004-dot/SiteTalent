"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_PORTRAIT_UPLOAD, PORTRAIT_ACCEPT } from "@/lib/assessment/contracts";

const button="inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus-visible:ring-2 focus-visible:ring-violet-700 focus-visible:ring-offset-2 disabled:opacity-50";

export default function WorkerPortraitPicker({value,onChange,onTaking,disabled}:{
  value:File|null;onChange:(file:File|null)=>void;onTaking:(active:boolean)=>void;disabled:boolean;
}) {
  const input=useRef<HTMLInputElement>(null);
  const video=useRef<HTMLVideoElement>(null);
  const stream=useRef<MediaStream|null>(null);
  const generation=useRef(0);
  const [camera,setCamera]=useState<"off"|"opening"|"ready"|"capturing">("off");
  const [preview,setPreview]=useState("");
  const [error,setError]=useState("");

  const release=useCallback(()=>{
    generation.current++;
    const live=stream.current;stream.current=null;
    live?.getTracks().forEach(track=>track.stop());
    if(video.current)video.current.srcObject=null;
  },[]);
  const close=useCallback(()=>{release();setCamera("off");onTaking(false);},[onTaking,release]);
  useEffect(()=>{
    const hidden=()=>{if(document.visibilityState==="hidden")close();};
    window.addEventListener("pagehide",close);
    document.addEventListener("visibilitychange",hidden);
    return()=>{
      window.removeEventListener("pagehide",close);
      document.removeEventListener("visibilitychange",hidden);
      release();onTaking(false);
    };
  },[release,close,onTaking]);
  useEffect(()=>{if(disabled)close();},[disabled,close]);
  useEffect(()=>{
    if(!value){setPreview("");return;}
    const url=URL.createObjectURL(value);
    setPreview(url);
    return()=>URL.revokeObjectURL(url);
  },[value]);

  async function openCamera() {
    close();setError("");
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
      setError("เบราว์เซอร์นี้เปิดกล้องไม่ได้ กรุณากดแนบรูปจากเครื่อง");return;
    }
    const ticket=generation.current;setCamera("opening");onTaking(true);
    try{
      const live=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:960}},audio:false,
      });
      if(ticket!==generation.current||!video.current){live.getTracks().forEach(t=>t.stop());return;}
      stream.current=live;
      const node=video.current;
      for(const track of live.getVideoTracks())track.addEventListener("ended",()=>{
        if(ticket===generation.current){close();setError("กล้องหยุดทำงาน กรุณาเปิดใหม่หรือแนบรูปจากเครื่อง");}
      },{once:true});
      node.srcObject=live;
      // Inline muted playback for mobile Safari. The LoadedData handler enables capture only after an actual frame.
      await node.play();
    }catch(e){
      if(ticket!==generation.current)return;
      close();
      setError(e instanceof DOMException&&e.name==="NotAllowedError"?
        "ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณาอนุญาตในเบราว์เซอร์ หรือกดแนบรูปจากเครื่อง":
        "เปิดกล้องไม่ได้ กรุณาลองใหม่หรือกดแนบรูปจากเครื่อง");
    }
  }

  function takePhoto() {
    const node=video.current;
    if(!node||!stream.current||!node.videoWidth||!node.videoHeight)return;
    const scale=Math.min(1,1280/Math.max(node.videoWidth,node.videoHeight)), canvas=document.createElement("canvas");
    canvas.width=Math.max(1,Math.round(node.videoWidth*scale));canvas.height=Math.max(1,Math.round(node.videoHeight*scale));
    const context=canvas.getContext("2d");
    if(!context){close();setError("บันทึกภาพจากกล้องไม่ได้ กรุณาแนบรูปจากเครื่อง");return;}
    context.drawImage(node,0,0,canvas.width,canvas.height);
    release();setCamera("capturing");
    const ticket=generation.current;
    canvas.toBlob(blob=>{
      if(ticket!==generation.current)return;
      setCamera("off");onTaking(false);
      if(!blob){setError("บันทึกภาพจากกล้องไม่ได้ กรุณาแนบรูปจากเครื่อง");return;}
      setError("");onChange(new File([blob],"camera-portrait.jpg",{type:"image/jpeg"}));
    },"image/jpeg",0.85);
  }

  return <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3">
    <legend className="px-1 text-sm font-semibold text-slate-900">รูปแรงงาน (ไม่บังคับ)</legend>
    <p className="text-xs leading-relaxed text-slate-700">ใช้รูปบุคคลที่ได้รับอนุญาต ไม่ใช้รูปบัตรหรือเอกสารส่วนตัว รูปจะรออนุมัติก่อนแสดงในทะเบียน</p>
    <div className="flex flex-wrap gap-2">
      {camera==="off"?<button type="button" className={button} disabled={disabled} onClick={()=>void openCamera()}>{value?"ถ่ายรูปใหม่":"ถ่ายรูป"}</button>:
        <button type="button" className={button} onClick={close}>ปิดกล้อง</button>}
      <button type="button" className={button} disabled={disabled} onClick={()=>{close();setError("");input.current?.click();}}>{value?"แนบรูปใหม่":"แนบรูปจากเครื่อง"}</button>
      {value&&<button type="button" className={button} disabled={disabled} onClick={()=>{close();setError("");onChange(null);}}>เอารูปออก</button>}
    </div>
    <input ref={input} hidden type="file" accept={PORTRAIT_ACCEPT} onChange={e=>{
      const file=e.currentTarget.files?.[0];e.currentTarget.value="";
      if(!file)return;
      const allowedType=file.type?/^image\/(?:jpeg|png|webp)$/i.test(file.type):/\.(?:jpe?g|png|webp)$/i.test(file.name);
      if(!file.size||file.size>MAX_PORTRAIT_UPLOAD||!allowedType){
        setError("กรุณาแนบรูป JPG, PNG หรือ WebP ขนาดไม่เกิน 6 MB");return;
      }
      setError("");onChange(file);
    }}/>
    <video ref={video} aria-label="ภาพตัวอย่างจากกล้อง" muted autoPlay playsInline
      onLoadedData={()=>{if(stream.current&&video.current?.videoWidth)setCamera("ready");}}
      className={((camera==="ready"||camera==="opening")?"block":"hidden")+" h-44 w-full rounded-lg bg-slate-900 object-contain"}/>
    {camera==="opening"&&<p role="status" className="text-xs">กำลังเปิดกล้อง อาจต้องกดอนุญาตในเบราว์เซอร์</p>}
    {camera==="capturing"&&<p role="status" className="text-xs">กำลังเตรียมรูป…</p>}
    {camera==="ready"&&<button type="button" className={button+" bg-violet-50"} onClick={takePhoto}>ถ่ายและใช้รูปนี้</button>}
    {preview&&camera==="off"&&<div className="flex items-center gap-3">
      {/* Local-only preview of the selected file. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={preview} alt="ตัวอย่างรูปที่จะส่งตรวจ" className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover" />
      <p className="min-w-0 break-words text-sm text-slate-700">{value?.name}<br/><span className="text-xs">ยังไม่ได้ส่ง กดบันทึกเพื่อส่งรูปเข้าคิว</span></p>
    </div>}
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-950">{error}</p>}
  </fieldset>;
}
