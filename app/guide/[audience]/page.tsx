import type { Metadata } from "next";
import Link from "next/link";
import {notFound} from "next/navigation";
import guides from "@/lib/site-guide/content.json";
import PrintGuideButton from "@/components/PrintGuideButton";
import "../guide-print.css";

type Params = { params: Promise<{audience:string}> };
const metadataCommon={robots:{index:false,follow:false},referrer:"no-referrer" as const};
export const dynamicParams=false;
export function generateStaticParams(){return [{audience:"admin"},{audience:"assessor"}];}
const guideFor=(s:string)=> s==="admin" ? guides.admin : s==="assessor" ? guides.assessor : null;

export async function generateMetadata({params}:Params):Promise<Metadata>{
  const guide=guideFor((await params).audience);
  return {...metadataCommon,title:guide ? `${guide.title} | SiteTalent` : "ไม่พบคู่มือ | SiteTalent"};
}
export default async function Page({params}:Params){
  const {audience}=await params;
  const guide=guideFor(audience);
  if(!guide)notFound();
  return <main data-guide-print className="min-h-[100svh] bg-[#f5f3fb] px-3 py-4 text-slate-950 sm:px-6 sm:py-7">
    <div className="mx-auto w-full max-w-5xl space-y-4 sm:space-y-6">
      <nav data-guide-control aria-label="การเดินทาง" className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <Link href={guide.back} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-violet-800 underline underline-offset-4 focus-visible:outline focus-visible:outline-2">{guide.backLabel}</Link>
        <span className="px-2 text-xs font-bold tracking-widest text-violet-800">SITETALENT</span>
      </nav>
      <header className="overflow-hidden rounded-3xl border border-violet-200 bg-white p-5 sm:p-8">
        <p className="mb-2 text-sm font-semibold text-violet-800">คู่มือภาษาไทย · ภาพประกอบจากระบบทดสอบ</p>
        <h1 className="text-2xl font-bold leading-tight sm:text-4xl">{guide.title}</h1>
        <p className="mt-3 max-w-2xl leading-relaxed text-slate-700">{guide.intro}</p>
        <div data-guide-control className="mt-5 flex flex-wrap items-start gap-2">
          <PrintGuideButton />
          <a href="#guide-toc" className="inline-flex min-h-11 items-center rounded-xl border border-violet-200 px-4 py-2 text-sm font-semibold text-violet-950 focus-visible:outline focus-visible:outline-2">ดูสารบัญ</a>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {audience==="assessor"
            ? "ก่อนเริ่ม เตรียมรหัสแรงงานที่ถูกประเมินและรหัสพนักงานผู้เสนอให้ถูกต้อง ถ้าเข้าสู่ระบบแล้ว สามารถใช้ปุ่มค้นหาในโครงการที่ดูแล"
            : "เลือกบทตามงานและสิทธิ์ของคุณ ชื่อคนและโครงการในภาพเป็นข้อมูลสาธิต ไม่ใช่ข้อมูลจริง"}
        </p>
      </header>
      <nav id="guide-toc" aria-label="สารบัญคู่มือ" className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 className="text-xl font-bold">สารบัญ</h2>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">{guide.groups.map(group=><section key={group.id} aria-labelledby={`toc-${group.id}`} className="min-w-0 rounded-xl border border-violet-100 bg-violet-50/40 p-4">
          <h3 className="font-bold text-violet-950" id={`toc-${group.id}`}>{group.label}</h3>
          <ul className="mt-2 space-y-1">{group.topics.map(topic=><li key={topic.id}><a className="block min-h-10 rounded-md px-2 py-2 text-sm font-medium text-violet-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2" href={`#${topic.id}`}>{topic.title}</a></li>)}</ul>
        </section>)}</div>
      </nav>
      {guide.groups.map(group=><section key={group.id} aria-labelledby={group.id} className="space-y-3 sm:space-y-4">
        <h2 id={group.id} className="px-1 pt-2 text-lg font-bold text-violet-950 sm:text-xl">{group.label}</h2>
        {group.topics.map(topic=><article key={topic.id} id={topic.id} className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          <h3 className="text-lg font-bold sm:text-xl">{topic.title}</h3>
          {topic.goal&&<p className="mt-2 text-sm leading-relaxed text-slate-700">{topic.goal}</p>}
          <ol className="mt-4 space-y-4">{topic.steps.map((step,i)=><li key={i} className="grid min-w-0 grid-cols-[28px_minmax(0,1fr)] gap-2 border-t border-violet-100 pt-4 sm:grid-cols-[34px_minmax(0,1fr)] sm:gap-3">
            <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-violet-100 text-sm font-bold text-violet-950">{i+1}</span>
            <div className="min-w-0">
              <p className="break-words leading-relaxed">{step.text}</p>
              <figure className="mt-2">
                <a href={step.image} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full rounded-lg focus-visible:outline focus-visible:outline-2" aria-label={`ขยายภาพขั้นที่ ${i+1} (เปิดแท็บใหม่)`}>
                  {/* Synthetic local screenshot. Intrinsic dimensions plus lazy loading keep the guide stable on phones. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={step.image} width={step.width} height={step.height} loading="lazy" decoding="async" alt={step.caption||`ภาพประกอบขั้นที่ ${i+1}`} className="h-auto max-w-full rounded-lg border border-slate-200" />
                </a>
                {step.caption&&<figcaption className="mt-1 break-words text-sm text-slate-600">{step.caption}</figcaption>}
              </figure>
            </div>
          </li>)}</ol>
          {topic.note&&<p className="mt-4 break-words rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-950">{topic.note}</p>}
        </article>)}
        <a data-guide-control href="#guide-toc" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-violet-800 underline underline-offset-4 focus-visible:outline focus-visible:outline-2">กลับสารบัญ</a>
      </section>)}
    </div>
  </main>;
}
