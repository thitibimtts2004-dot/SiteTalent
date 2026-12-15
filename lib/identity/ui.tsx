import type { ReactNode } from "react";

export const inputClass="w-full min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-purple-600";
export const buttonClass="min-h-11 rounded-xl bg-purple-700 px-4 py-2 font-semibold text-white hover:bg-purple-800 disabled:cursor-not-allowed disabled:opacity-50";
export const outlineClass="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50";
export type Params = Promise<Record<string,string|string[]|undefined>>;

export function IdentityShell({title,subtitle,wide=false,embedded=false,children}:{title:string;subtitle:string;wide?:boolean;embedded?:boolean;children:ReactNode}) {
  const Container=embedded ? "section" : "main";
  return <Container className={`mx-auto w-full px-4 py-8 sm:py-12 ${wide?"max-w-5xl":"max-w-lg"}`}>
    {!embedded && <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5"><span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-purple-700 to-orange-500 font-bold text-white">ST</span><strong>SiteTalent</strong></div>
    </div>}
    <header className="mb-5"><h1 className="text-2xl font-bold text-slate-900">{title}</h1><p className="mt-1 text-sm text-slate-600">{subtitle}</p></header>
    {children}
  </Container>;
}
export function Feedback({error,notice}:{error?:string|string[];notice?:string|string[]}) {
  return <>
    {typeof error==="string" && <p role="alert" className="mb-4 break-words rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error.slice(0,240)}</p>}
    {typeof notice==="string" && <p role="status" className="mb-4 break-words rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice.slice(0,240)}</p>}
  </>;
}
export function Field({label,children}:{label:string;children:ReactNode}) {
  return <label className="block space-y-1 text-sm font-medium text-slate-800"><span>{label}</span>{children}</label>;
}
export const formClass="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
