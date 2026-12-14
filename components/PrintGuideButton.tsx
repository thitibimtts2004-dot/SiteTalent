"use client";

import { useRef, useState } from "react";

const TIMEOUT_MS=20_000;

export default function PrintGuideButton(){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);

  async function printGuide(){
    if(lock.current)return;
    lock.current=true;
    setBusy(true);
    setError("");
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try{
      const images=[...document.querySelectorAll<HTMLImageElement>("main[data-guide-print] img")];
      if(!images.length)throw new Error("Missing guide illustrations");
      for(const image of images)image.loading="eager";
      await Promise.race([
        Promise.all([document.fonts.ready,...images.map(image=>image.decode())]),
        new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error("Guide images timed out")),TIMEOUT_MS);}),
      ]);
      window.print();
    }catch{
      setError("ยังเตรียมหน้าพิมพ์ไม่สำเร็จ กรุณารีเฟรชแล้วลองใหม่");
    }finally{
      if(timeout)clearTimeout(timeout);
      lock.current=false;
      setBusy(false);
    }
  }

  return <div className="space-y-1" data-guide-control>
    <button type="button" aria-busy={busy} disabled={busy} onClick={()=>void printGuide()}
      className="inline-flex min-h-11 items-center rounded-xl bg-violet-700 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-65">
      {busy?"กำลังเตรียม PDF…":"บันทึกเป็น PDF"}
    </button>
    <p className="text-xs leading-relaxed text-slate-600">เลือก «บันทึกเป็น PDF» ในหน้าพิมพ์ของเบราว์เซอร์</p>
    {error&&<p className="text-sm font-medium text-rose-800" role="alert">{error}</p>}
  </div>;
}
