import { lmsMode,localIdentityEnabled } from "@/lib/identity/lms-mode";
import { parallelLmsEnabled } from "@/lib/identity/lms-workspace";
import { readLmsOptions } from "@/lib/identity/lms-session";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentActor } from "@/lib/identity/session";
import { publicProjects } from "@/lib/identity/service";
import { buttonClass,Feedback,Field,formClass,IdentityShell,inputClass,type Params } from "@/lib/identity/ui";

export const dynamic="force-dynamic";

export default async function RegisterPage({searchParams}:{searchParams:Params}) {
  const actor=await currentActor();
  if (actor) redirect(actor.role==="ASSESSOR"?"/assess":"/operations");
  const status=await searchParams;
  if (lmsMode()||parallelLmsEnabled()) {
    const options=await readLmsOptions(!lmsMode());
    return <IdentityShell title="ลงทะเบียนบัญชี LMS" subtitle="สร้างบัญชีใน LMS ที่เดียว ใช้เข้าได้ทั้ง LMS และ SiteTalent">
      <Feedback error={status.error} notice={status.notice}/>
      {options.registration?<form action="/api/identity/register" method="post" className={formClass}>
        <Field label="รหัสเชิญจากผู้ดูแล LMS"><input className={inputClass} name="code" maxLength={43} autoComplete="off" required /></Field>
        <Field label="Username"><input className={inputClass} name="username" maxLength={254} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
        <Field label="Email ที่ตรงกับคำเชิญ"><input className={inputClass} name="email" type="email" autoComplete="email" maxLength={254} required /></Field>
        <Field label="ชื่อและนามสกุล (สำหรับบัญชีใหม่)"><input className={inputClass} name="displayName" autoComplete="name" maxLength={120}/></Field>
        <Field label="รหัสผ่าน LMS (บัญชีเดิมใช้รหัสเดิม)"><input className={inputClass} name="password" type="password" autoComplete="new-password" maxLength={72} required /></Field>
        <Field label="ยืนยันรหัสผ่าน"><input className={inputClass} name="confirmPassword" type="password" autoComplete="new-password" maxLength={72} required /></Field>
        <p className="text-sm text-slate-600">บัญชีใหม่ใช้รหัสผ่านอย่างน้อย 8 ตัว มีตัวอักษรอังกฤษและตัวเลข สิทธิ์และโครงการมาจากคำเชิญ ไม่ต้องสมัครแยกอีกระบบ</p>
        <button className={buttonClass} type="submit">บันทึกบัญชี LMS</button>
      </form>:<p role="status">ยังไม่เปิดการลงทะเบียน LMS กรุณาติดต่อผู้ดูแล</p>}
      <Link className="mt-4 block text-sm font-semibold text-purple-700 underline" href={parallelLmsEnabled()?"/login?provider=lms":"/login"}>กลับไปเข้าสู่ระบบ</Link>
    </IdentityShell>;
  }
  if (!localIdentityEnabled()) redirect("/login");
  let projects:Awaited<ReturnType<typeof publicProjects>>=[];
  let unavailable=false;
  try { projects=await publicProjects(); } catch { unavailable=true; }
  return <IdentityShell title="ลงทะเบียน" subtitle="เลือกโครงการที่รับผิดชอบ ผู้ดูแลระบบส่วนกลางต้องอนุมัติก่อนจึงจะเข้าใช้ได้">
    <Feedback error={status.error} notice={status.notice}/>
    {!projects.length && <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{unavailable?"ยังเปิดรับการลงทะเบียนไม่ได้ กรุณาติดต่อผู้ดูแลระบบ":"ยังไม่มีโครงการเปิดรับลงทะเบียน กรุณาติดต่อผู้ดูแลระบบ"}</p>}
    <form action="/api/identity/register" method="post" className={formClass}>
      <Field label="ชื่อผู้ใช้งาน"><input className={inputClass} name="displayName" autoComplete="name" maxLength={120} required /></Field>
      <Field label="อีเมล"><input className={inputClass} name="email" type="email" autoComplete="username" maxLength={254} required /></Field>
      <Field label="โครงการก่อสร้าง"><select className={inputClass} name="projectId" defaultValue="" required><option disabled value="">เลือกโครงการ</option>{projects.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="รหัสผ่าน (อย่างน้อย 12 ตัวอักษร)"><input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required /></Field>
      <Field label="ยืนยันรหัสผ่าน"><input className={inputClass} name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={256} required /></Field>
      <button className={`${buttonClass} w-full`} type="submit" disabled={!projects.length}>ส่งคำขอลงทะเบียน</button>
    </form>
    <Link className="mt-4 inline-block text-sm font-semibold text-purple-700 underline" href={parallelLmsEnabled()?"/login?provider=lms":"/login"}>กลับไปเข้าสู่ระบบ</Link>
  </IdentityShell>;
}
