import Link from "next/link";
import { notFound } from "next/navigation";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import { currentDepartmentView } from "@/lib/identity/session";
import { departmentProjectSelection } from "@/lib/identity/lms-department";
import { listDepartmentRoster } from "@/lib/workforce/service";

export const dynamic="force-dynamic";
export const metadata={title:"รายชื่อแรงงานในสังกัด | SiteTalent",robots:{index:false,follow:false}};
const kindOptions={COMPANY:"แรงงานบริษัท",CONTRACTOR:"แรงงานผู้รับเหมา"} as const;

export default async function DepartmentPage({searchParams}:{
  searchParams:Promise<{project?:string|string[];kind?:string|string[]}>;
}){
  // This is not the management workspace: no mutations, downloads, photos or audit/history.
  const scope=await currentDepartmentView();
  if (!scope) notFound();
  const query=await searchParams;
  const selected=departmentProjectSelection(query.project,scope.defaultProjectId,scope.projects);
  if (selected===null) notFound();
  const kind=query.kind===undefined?"COMPANY":query.kind;
  if (kind!=="COMPANY"&&kind!=="CONTRACTOR") notFound();
  const roster=selected?await listDepartmentRoster(scope.projects,selected,kind):null;
  const back=scope.actor.role==="ASSESSOR"?"/assess":"/operations";
  return <main className="mx-auto max-w-5xl space-y-5 p-5">
    <SessionIdleGuard initial={scope.idle}/>
    <Link href={back} prefetch={false} className="text-violet-800 underline">กลับหน้าเดิม</Link>
    <header>
      <h1 className="text-2xl font-semibold">รายชื่อแรงงานในสังกัด {scope.code}</h1>
      <p className="text-sm text-slate-600">ดูข้อมูลเท่านั้น การเลือกโครงการตรงนี้ไม่เปลี่ยนโครงการประจำ</p>
    </header>
    <form method="get" className="flex flex-wrap items-end gap-3">
      <label className="text-sm">โครงการ
        <select name="project" defaultValue={selected} required className="block rounded border p-2">
          <option value="" disabled>เลือกโครงการ</option>
          {scope.projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.id===scope.defaultProjectId?" (โครงการประจำ)":""}</option>)}
        </select>
      </label>
      <label className="text-sm">ประเภทแรงงาน
        <select name="kind" defaultValue={kind} className="block rounded border p-2">
          {Object.entries(kindOptions).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <button className="rounded bg-violet-800 px-4 py-2 text-white">ดูรายชื่อ</button>
    </form>
    {roster? <section aria-label="รายชื่อแรงงาน" className="space-y-2">
      {roster.truncated&&<p className="text-sm text-slate-600">แสดงไม่เกิน 200 รายชื่อในหน้านี้</p>}
      {roster.people.length===0?<p>ไม่พบแรงงานในทะเบียน SiteTalent ของโครงการนี้</p>:
        <ul className="divide-y rounded border">{roster.people.map((p,i)=><li key={i} className="p-3">
          <strong>{p.name}</strong><p className="text-sm text-slate-600">{[p.position,p.contractor].filter(Boolean).join(" · ")}</p>
        </li>)}</ul>}
    </section>:<p className="text-sm text-slate-600">เลือกโครงการก่อนดูรายชื่อ ระบบจะไม่เลือกไซต์อื่นแทนโครงการประจำ</p>}
  </main>;
}
