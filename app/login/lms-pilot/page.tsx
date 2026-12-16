import { notFound } from "next/navigation";
import { readLmsPilot } from "@/lib/identity/lms-pilot";
import { IdentityShell, Field, buttonClass, formClass, inputClass } from "@/lib/identity/ui";
export const dynamic = "force-dynamic";
export const metadata = { title:"ทดสอบบัญชี LMS | SiteTalent", robots:{index:false,follow:false} };
export default function PilotLogin() {
  if (!readLmsPilot()) notFound();
  return <IdentityShell title="ทดสอบบัญชี LMS บน SiteTalent" subtitle="ใช้ Username และรหัสผ่าน LMS เดิม ทดสอบการยืนยันตัวตนเท่านั้น ไม่เปลี่ยนการเข้าสู่ระบบของคนอื่น">
    <form action="/api/identity/lms-pilot" method="post" className={formClass}>
      <Field label="Username ของ LMS"><input className={inputClass} type="text" name="username" autoComplete="username" autoCapitalize="none" maxLength={40} required /></Field>
      <Field label="รหัสผ่าน LMS"><input className={inputClass} name="password" type="password" autoComplete="current-password" maxLength={256} required /></Field>
      <button type="submit" className={buttonClass}>ตรวจบัญชี LMS</button>
    </form>
  </IdentityShell>;
}
