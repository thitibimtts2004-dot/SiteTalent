import Link from "next/link";
import { redirect } from "next/navigation";
import { currentActor } from "@/lib/identity/session";
import { buttonClass,Feedback,Field,formClass,IdentityShell,inputClass,type Params } from "@/lib/identity/ui";

export const dynamic="force-dynamic";

export default async function LoginPage({searchParams}:{searchParams:Params}) {
  if (await currentActor()) redirect("/operations");
  const status=await searchParams;
  return <IdentityShell title="เข้าสู่ระบบ" subtitle="จัดการแรงงานตามสิทธิ์โครงการก่อสร้างของคุณ">
    <Feedback error={status.error} notice={status.notice}/>
    <form action="/api/identity/login" method="post" className={formClass}>
      <Field label="อีเมล"><input className={inputClass} name="email" type="email" autoComplete="username" maxLength={254} required /></Field>
      <Field label="รหัสผ่าน"><input className={inputClass} name="password" type="password" autoComplete="current-password" maxLength={256} required /></Field>
      <button className={`${buttonClass} w-full`} type="submit">เข้าสู่ระบบ</button>
    </form>
    <p className="mt-4 text-sm text-slate-600">ยังไม่มีบัญชี? <Link className="font-semibold text-purple-700 underline" href="/register">ลงทะเบียน</Link></p>
  </IdentityShell>;
}
