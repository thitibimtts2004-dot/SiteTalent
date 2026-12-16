import Link from "next/link";
import { localIdentityEnabled,LMS_WEB } from "@/lib/identity/lms-mode";
import { rememberedForAccount } from "@/lib/identity/passkey";
import { cookies } from "next/headers";
import PasskeyControls from "@/lib/identity/PasskeyControls";
import { REMEMBERED_BROWSER_COOKIE } from "@/lib/identity/passkey-config";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import WorkspaceShell from "@/components/WorkspaceShell";
import { publicProjects } from "@/lib/identity/service";
import { buttonClass,Feedback,Field,formClass,IdentityShell,inputClass,type Params } from "@/lib/identity/ui";

export const dynamic="force-dynamic";

export default async function MyAccountPage({searchParams}:{searchParams:Params}) {
  const session=await currentSession();
  if (!session) redirect("/login");
  const { actor:user, idle }=session;
  if (!localIdentityEnabled() || user.projectScope==="LMS_MAPPED") return <IdentityShell title="บัญชี LMS" subtitle={user.displayName}>
    <p>บัญชีและรหัสผ่านจัดการใน LMS เท่านั้น ไม่ต้องตั้งรหัสผ่านแยกใน SiteTalent</p>
    <div className="mt-4 flex flex-wrap gap-3">
      <Link className={buttonClass} href={LMS_WEB}>เปิด LMS</Link>
      <form action="/api/identity/logout" method="post"><button className={buttonClass}>ออกจาก SiteTalent</button></form>
    </div>
  </IdentityShell>;
  const remembered=await rememberedForAccount((await cookies()).get(REMEMBERED_BROWSER_COOKIE)?.value,user.id);
  const status=await searchParams;
  const isOrg=user.role==="ORG_ADMIN";
  const projects=isOrg?[]:await publicProjects();
  return <WorkspaceShell actor={user} idle={idle}><IdentityShell embedded title="บัญชีของฉัน" subtitle="ตรวจสอบสิทธิ์และเปลี่ยนรหัสผ่านได้ที่นี่">
    <Feedback error={status.error} notice={status.notice}/>
    <div className={`mb-4 ${formClass}`}><p><strong>{user.displayName}</strong><br/><span className="break-words text-slate-600">{user.email}</span></p>
      <p className="text-sm">{isOrg?"ผู้ดูแลระบบส่วนกลาง":`ผู้ดูแลไซต์: ${projects.filter(p=>user.projectIds.includes(p.id)).map(p=>p.name).join(" · ")||"ยังไม่มีโครงการที่เปิดใช้งาน"}`}</p></div>
    <PasskeyControls mode="account" remembered={remembered} />
    <form action="/api/identity/password" method="post" className={formClass}>
      <h2 className="font-semibold">เปลี่ยนรหัสผ่าน</h2>
      <Field label="รหัสผ่านเดิม"><input className={inputClass} name="oldPassword" type="password" autoComplete="current-password" maxLength={256} required /></Field>
      <Field label="รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)"><input className={inputClass} name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={256} required /></Field>
      <Field label="ยืนยันรหัสผ่านใหม่"><input className={inputClass} name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={256} required /></Field>
      <button type="submit" className={buttonClass}>เปลี่ยนรหัสผ่าน</button>
    </form>
    </IdentityShell></WorkspaceShell>;
}
