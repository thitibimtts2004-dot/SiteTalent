"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
export default function LmsProjectPopup({href,children}:{href:string;children:React.ReactNode}) {
  const router=useRouter(), opened=useRef(false);
  useEffect(()=>{
    function refresh() {
      if (opened.current && document.visibilityState==="visible") {
        opened.current=false;
        router.refresh();
      }
    }
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[router]);
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium"
    onClick={(e)=>{
      if(e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      e.preventDefault();
      opened.current=true;
      window.open(href,"_blank","popup,width=1040,height=800,noopener,noreferrer");
    }}>{children}</a>;
}
