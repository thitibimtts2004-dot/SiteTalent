import { redirect } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import { adminOverview, type AccountStatus } from "@/lib/identity/service";
import { AccountNav,buttonClass,Feedback,Field,formClass,IdentityShell,inputClass,type Params } from "@/lib/identity/ui";
import type { OpsProject } from "@/lib/ops-contract";

export const dynamic="force-dynamic";
const labels:Record<AccountStatus,string>={PENDING:"รออนุมัติ",ACTIVE:"เปิดใช้งาน",DISABLED:"ปิดใช้งาน"};

function ProjectForm({project}:{project?:OpsProject}) {
  return <form action="/api/identity/project-save" method="post" className={formClass}>
    <Field label="รหัสโครงการ"><input className={inputClass} name="id" defaultValue={project?.id} readOnly={!!project} pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,63}" maxLength={64} required /></Field>
    <Field label="ชื่อโครงการ"><input className={inputClass} name="name" defaultValue={project?.name} maxLength={120} required /></Field>
    <Field label="ชื่อไซต์ในแดชบอร์ดเดิม (ถ้ามี ระบุให้ตรงทุกตัวอักษร)"><input className={inputClass} name="legacySiteName" defaultValue={project?.legacySiteName} maxLength={160} /></Field>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="active" value="yes" defaultChecked={project?.active??true} />เปิดใช้งานโครงการ</label>
    <button type="submit" className={buttonClass}>{project?"บันทึกโครงการ":"สร้างโครงการ"}</button>
  </form>;
}

export default async function AccountsPage({searchParams}:{searchParams:Params}) {
  const session=await currentSession();
  if (!session) redirect("/login");
  const { actor:user, idle }=session;
  if (user.role!=="ORG_ADMIN") redirect("/operations");
  const [status,{accounts,projects}]=await Promise.all([searchParams,adminOverview(user)]);
  const active=projects.filter((p)=>p.active);
  return <IdentityShell title="จัดการบัญชีและโครงการ" subtitle="อนุมัติบัญชีผู้ดูแลไซต์และกำหนดโครงการที่แต่ละบัญชีเข้าใช้ได้" wide>
    <SessionIdleGuard initial={idle} />
    <AccountNav admin/>
    <Feedback error={status.error} notice={status.notice}/>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="space-y-3" aria-labelledby="users-heading">
        <h2 className="text-lg font-semibold" id="users-heading">บัญชีผู้ใช้งาน</h2>
        {accounts.map((a)=><article key={a.id} className={formClass}>
          <div><h3 className="font-semibold">{a.displayName}</h3><p className="break-words text-sm text-slate-600">{a.email}</p><p className="mt-1 text-sm text-slate-700">{a.role==="ORG_ADMIN"?"ผู้ดูแลระบบส่วนกลาง":labels[a.status]}</p>
          {a.requestedProjectId && <p className="text-sm text-slate-600">โครงการที่ขอ: {projects.find((p)=>p.id===a.requestedProjectId)?.name??a.requestedProjectId}</p>}</div>
          {a.role==="SITE_ADMIN" && <form action="/api/identity/user-save" method="post" className="space-y-3">
            <input type="hidden" name="userId" value={a.id}/>
            <Field label="สถานะบัญชี"><select name="status" className={inputClass} defaultValue={a.status}>{Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>
            <fieldset className="rounded-xl border border-slate-200 px-3"><legend className="px-1 text-sm font-medium">โครงการที่อนุญาต</legend>
              {active.map((p)=><label key={p.id} className="flex min-h-11 items-center gap-2 text-sm"><input name="projectIds" type="checkbox" value={p.id} defaultChecked={a.projectIds.includes(p.id)||a.status==="PENDING"&&a.requestedProjectId===p.id}/>{p.name}</label>)}
              {!active.length && <p className="py-2 text-sm text-slate-600">ยังไม่มีโครงการเปิดใช้งาน</p>}
            </fieldset>
            <button type="submit" className={buttonClass}>บันทึกสถานะและสิทธิ์</button>
          </form>}
        </article>)}
      </section>
      <section className="space-y-3" aria-labelledby="projects-heading">
        <h2 className="text-lg font-semibold" id="projects-heading">โครงการก่อสร้าง</h2>
        <ProjectForm/>
        {projects.map((p)=><details key={p.id} className="rounded-xl border border-slate-200 bg-white"><summary className="cursor-pointer break-words px-4 py-3 text-sm font-semibold">{p.name} ({p.id}) · {p.active?"เปิดใช้งาน":"ปิดใช้งาน"}</summary><ProjectForm project={p}/></details>)}
      </section>
    </div>
  </IdentityShell>;
}
