import { lmsMode,lmsProjectCatalogEnabled } from "@/lib/identity/lms-mode";
import { lmsMasterCatalogEnabled } from "@/lib/identity/lms-workspace";
import { LMS_PROJECT_ACTIVE } from "@/lib/identity/lms-project-catalog";
import { readLmsOptions } from "@/lib/identity/lms-session";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import WorkspaceShell from "@/components/WorkspaceShell";
import { adminOverview, type AccountStatus } from "@/lib/identity/service";
import { buttonClass,Feedback,Field,formClass,IdentityShell,inputClass,type Params } from "@/lib/identity/ui";
import { canAccessProject, type OpsProject } from "@/lib/ops-contract";
import { lmsProjectEditorUrl,overlayProjectLabels } from "@/lib/identity/lms-project-catalog";
import LmsProjectPopup from "./LmsProjectPopup";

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
  const [status,{accounts,projects:localProjects}]=await Promise.all([searchParams,adminOverview(user)]);
  const projects=overlayProjectLabels(localProjects,session.projectDisplays).filter(p=>user.projectScope!=="LMS_MAPPED" || canAccessProject(user,p.id));
  const linked=new Map((session.lmsCatalog??[]).map(p=>[p.siteTalentId,p]));
  const lms=lmsMode()||user.projectScope==="LMS_MAPPED";
  const master=lmsMasterCatalogEnabled();
  const directory=master?(session.lmsCatalog??[]).map(p=>({id:p.siteTalentId,name:p.projectName})):projects;
  const registration=lms&&session.canIssueLmsInvites&&(await readLmsOptions(!lmsMode())).registration;
  const active=projects.filter((p)=>p.active);
  const assignable=[...linked.values()].filter(p=>(!master||session.accountAdminProjectIds?.includes(p.id))&&p.status===LMS_PROJECT_ACTIVE&&active.some(s=>s.id===p.siteTalentId));
  const projectCheckboxes=()=> <fieldset className="rounded-xl border border-slate-200 px-3"><legend className="px-1 text-sm font-medium">โครงการที่เพิ่มให้บัญชี</legend>{assignable.map(p=><label key={p.id} className="flex min-h-11 items-center gap-2 text-sm"><input name="projectLocationIds" type="checkbox" value={p.id}/>{p.projectName}</label>)}</fieldset>;
  return <WorkspaceShell actor={user} idle={idle}><IdentityShell embedded title="จัดการบัญชีและโครงการ" subtitle={lms?"บัญชีใช้ LMS และงานทะเบียนโครงการใช้สิทธิ์ตามบทบาทใน LMS":"อนุมัติบัญชีผู้ดูแลไซต์และกำหนดโครงการที่แต่ละบัญชีเข้าใช้ได้"} wide>
    <Feedback error={status.error} notice={status.notice}/>
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="space-y-3" aria-labelledby="users-heading">
        <h2 className="text-lg font-semibold" id="users-heading">บัญชีผู้ใช้งาน</h2>
        {lms&&<p className="text-sm">บัญชีและสิทธิ์อ้างอิงจาก LMS ไม่มีบัญชี SiteTalent แยก</p>}
        {session.canManageLmsAccounts&&assignable.length>0&&<form action="/api/identity/lms-project-grant" method="post" className={formClass}>
          <h3 className="font-semibold">เพิ่มโครงการให้บัญชี LMS เดิม</h3>
          <Field label="รหัส UID ของบัญชี LMS"><input className={inputClass} name="uid" maxLength={128} required/></Field>
          {projectCheckboxes()}
          <p className="text-sm text-slate-600">ไม่เปลี่ยนบทบาทหรือสิทธิ์โครงการเดิม</p>
          <button type="submit" className={buttonClass}>เพิ่มสิทธิ์โครงการ</button>
        </form>}
        {registration&&assignable.length>0&&<form action="/api/identity/lms-invite" method="post" className={formClass}>
          <h3 className="font-semibold">ออกรหัสเชิญ LMS</h3>
          <input type="hidden" name="mode" value="create"/>
          <Field label="Email ของผู้รับ"><input className={inputClass} name="email" type="email" maxLength={254} required/></Field>
          <Field label="รหัสพนักงาน (บัญชีใหม่)"><input className={inputClass} name="employeeId" maxLength={20}/></Field>
          <Field label="แผนก (บัญชีใหม่)"><select className={inputClass} name="department">{["PD01","PD02","PD03","PD04","PD05","HO","WH"].map(d=><option key={d}>{d}</option>)}</select></Field>
          <Field label="สิทธิ์ (บัญชีใหม่)"><select className={inputClass} name="roleId"><option value="FM">ผู้เสนอประเมิน (FM)</option><option value="AM">ผู้ดูแลไซต์ (AM)</option></select></Field>
          {projectCheckboxes()}
          <label className="flex items-start gap-2 text-sm"><input name="verified" type="checkbox" value="yes" required/>ยืนยันว่าได้ตรวจสอบเจ้าของอีเมลและสิทธิ์แล้ว จะส่งรหัสให้เจ้าของบัญชีในช่องทางส่วนตัว</label>
          <button type="submit" className={buttonClass}>ออกรหัสเชิญใช้ครั้งเดียว</button>
        </form>}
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
        {lms ? (lmsProjectCatalogEnabled() || session.lmsCatalog!==undefined) ? <>
          <div className={formClass}>
            <p className="text-sm text-slate-700">สร้างและแก้ทะเบียนในฟอร์ม LMS ตัวจริง ข้อมูลบันทึกใน LMS แห่งเดียว</p>
            <div className="flex flex-wrap items-center gap-3">
              <LmsProjectPopup href={lmsProjectEditorUrl("create")}>สร้างโครงการใน LMS</LmsProjectPopup>
              <a href={lmsProjectEditorUrl("create")} target="_blank" rel="noopener noreferrer" className="text-sm underline">เปิดในแท็บใหม่</a>
            </div>
            <p className="text-xs text-slate-600">{master?"โครงการใหม่ใช้รหัสเดิมจาก LMS เมื่อบัญชีได้รับสิทธิ์ ผู้ใช้ไม่ต้องเพิ่มทะเบียนซ้ำ":"โครงการใหม่ต้องยืนยันการจับคู่รหัสก่อน จึงจะใช้กับสิทธิ์ SiteTalent ได้"}</p>
          </div>
          {directory.map((p)=>{
            const canonical=linked.get(p.id);
            return <article key={p.id} className={formClass}>
              <h3 className="break-words font-semibold">{canonical?.projectName??p.name}</h3>
              <p className="break-words text-xs text-slate-600">SiteTalent: {p.id}</p>
              {canonical ? <>
                <p className="break-words text-sm text-slate-700">LMS: {canonical.id} · {canonical.projectCode}{canonical.referenceCode&&` · ${canonical.referenceCode}`}</p>
                <p className="text-sm text-slate-700">{canonical.department} · {canonical.status}</p>
                <LmsProjectPopup href={lmsProjectEditorUrl("edit",canonical.id)}>แก้ไขใน LMS</LmsProjectPopup>
              </> : <p className="text-sm text-amber-800">ยังไม่มีโครงการ LMS ที่ยืนยันการจับคู่</p>}
            </article>;
          })}
        </> : <p className="text-sm text-slate-600">ทะเบียนโครงการจะจัดการผ่าน LMS เมื่อเปิดการเชื่อมแล้ว</p>
        : <>
          <ProjectForm/>
          {projects.map((p)=><details key={p.id} className="rounded-xl border border-slate-200 bg-white"><summary className="cursor-pointer break-words px-4 py-3 text-sm font-semibold">{p.name} ({p.id}) · {p.active?"เปิดใช้งาน":"ปิดใช้งาน"}</summary><ProjectForm project={p}/></details>)}
        </>}
      </section>
    </div>
  </IdentityShell></WorkspaceShell>;
}
