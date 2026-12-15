"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "ภาพรวม", icon: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z" },
  { href: "/operations", label: "จัดการแรงงาน", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M22 21v-2a4 4 0 0 0-3-3.9M16 3.2a4 4 0 0 1 0 7.6M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
  { href: "/accounts", label: "ผู้ใช้และโครงการ", icon: "M3 21h18M5 21V7h5V3h9v18M8 10h1m5-3h1m-1 4h1M8 14h1m5 1h1m-7 3h1", org: true },
  { href: "/account", label: "บัญชีของฉัน", icon: "M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
] as const;

function Icon({d}:{d:string}) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0" aria-hidden="true"><path d={d}/></svg>;
}

export default function Nav({orgAdmin, footer}:{orgAdmin:boolean;footer?:React.ReactNode}) {
  const path = usePathname();
  const controls = useId();
  const [open, setOpen] = useState(false);
  const rail = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(()=>setOpen(false),[path]);
  useEffect(()=>{
    if (!open) return;
    const pointer=(e:PointerEvent)=>{
      if (e.target instanceof Node && !rail.current?.contains(e.target)) setOpen(false);
    };
    const key=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){
        setOpen(false);
        if(rail.current?.contains(document.activeElement)) button.current?.focus();
      }
    };
    document.addEventListener("pointerdown",pointer);
    document.addEventListener("keydown",key);
    return ()=>{
      document.removeEventListener("pointerdown",pointer);
      document.removeEventListener("keydown",key);
    };
  },[open]);
  return (
    <aside ref={rail} className="sticky top-0 z-20 shrink-0 border-b border-slate-200 bg-white lg:flex lg:h-svh lg:w-56 lg:flex-col lg:border-b-0 lg:border-r xl:w-60">
      <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-2.5 lg:px-5 lg:py-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-700 to-orange-500 text-sm font-bold text-white" aria-hidden="true">ST</span>
          <div className="min-w-0 leading-tight">
            <div className="font-semibold text-slate-950">SiteTalent</div>
            <div className="text-xs text-slate-600">{orgAdmin ? "ผู้ดูแลส่วนกลาง" : "ผู้ดูแลไซต์"}</div>
          </div>
        </div>
        <button ref={button} aria-controls={controls} aria-expanded={open} type="button"
          onClick={()=>setOpen(v=>!v)} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 text-sm font-semibold text-violet-800 focus-visible:outline-violet-700 lg:hidden">
          <Icon d={open ? "M6 6l12 12M18 6 6 18" : "M4 6h16M4 12h16M4 18h16"}/>เมนู
        </button>
      </div>
      <nav id={controls} aria-label="เมนูหลัก" onBlur={(e)=>{
        if(e.relatedTarget instanceof Node && !rail.current?.contains(e.relatedTarget)) setOpen(false);
      }} className={`${open ? "flex" : "hidden"} absolute inset-x-3 top-full max-h-[70vh] flex-col gap-1 overflow-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg lg:static lg:flex lg:max-h-none lg:flex-1 lg:rounded-none lg:border-0 lg:px-3 lg:pb-3 lg:pt-0 lg:shadow-none`}>
        {links.filter(l=>!('org' in l)||orgAdmin).map(l=>{
          const active = path === l.href;
          return <Link key={l.href} href={l.href} prefetch={false} aria-current={active ? "page" : undefined}
            onClick={()=>setOpen(false)} className={`flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-violet-700 ${active ? "bg-violet-50 text-violet-800 ring-1 ring-inset ring-violet-100" : "text-slate-700 hover:bg-slate-50"}`}>
            <Icon d={l.icon}/><span>{l.label}</span>
          </Link>;
        })}
        <form action="/api/identity/logout" method="post" className="mt-1 border-t border-slate-100 pt-1 lg:mt-auto">
          <button type="submit" className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-violet-700">
            <Icon d="M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>ออกจากระบบ
          </button>
        </form>
      </nav>
      {footer && <div className="hidden border-t border-slate-100 px-5 py-3 text-xs leading-relaxed text-slate-500 lg:block">{footer}</div>}
    </aside>
  );
}
