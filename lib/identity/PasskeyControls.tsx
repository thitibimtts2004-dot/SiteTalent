"use client";

import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { useEffect, useState, type FormEvent } from "react";

const button="min-h-11 rounded-xl border border-violet-300 bg-white px-4 py-2 font-semibold text-violet-800 hover:bg-violet-50 disabled:opacity-50";
const fallback="ใช้ Passkey ไม่สำเร็จ ลองใหม่หรือใช้รหัสผ่านแทน";
async function post(action:string, value?:object|string) {
  const body=new URLSearchParams({intent:"passkey"});
  if (typeof value==="string") body.set("password",value);
  else if (value) body.set("credential",JSON.stringify(value));
  const r=await fetch(`/api/identity/${action}`,{method:"POST",body,cache:"no-store",credentials:"same-origin",redirect:"error"});
  const result=await r.json();
  if (!r.ok) throw new Error(typeof result.error==="string" ? result.error : fallback);
  return result;
}

export default function PasskeyControls({mode,remembered,destination="/operations"}:{mode:"login"|"account";remembered:boolean;destination?:"/operations"|"/assess"|"/company-transfers"}) {
  const [supported,setSupported]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(remembered);
  useEffect(()=>{setSupported(window.isSecureContext && typeof window.PublicKeyCredential==="function");},[]);
  const run=async (fn:()=>Promise<void>) => {
    if (busy) return;
    setBusy(true);setError("");
    try { await fn(); }
    catch (e) { setError(e instanceof Error && e.name==="Error" ? e.message : fallback); }
    finally { setBusy(false); }
  };
  if (mode==="login") {
    if (!saved || !supported) return null;
    return <div className="mb-4 space-y-2">
      <button type="button" className={`${button} w-full`} disabled={busy}
        onClick={()=>void run(async()=>{
          const optionsJSON=await post("passkey-login-start");
          const result=await startAuthentication({optionsJSON});
          await post("passkey-login-finish",result);
          window.location.replace(destination);
        })}>{busy?"กำลังยืนยัน…":"เข้าสู่ระบบด้วย Passkey"}</button>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <p className="text-center text-sm text-slate-600">หรือเข้าสู่ระบบด้วยรหัสผ่านด้านล่าง</p>
    </div>;
  }
  if (!supported && !saved) return null;
  async function enroll(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form=e.currentTarget, field=form.elements.namedItem("passkeyPassword") as HTMLInputElement;
    const value=field.value;
    field.value="";
    await run(async()=>{
      const optionsJSON=await post("passkey-enroll-start",value);
      const result=await startRegistration({optionsJSON});
      await post("passkey-enroll-finish",result);
      setSaved(true);
    });
  }
  return <section aria-label="Passkey" className="mb-4 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
    <h2 className="font-semibold">Passkey สำหรับเบราว์เซอร์นี้</h2>
    <p className="text-sm text-slate-600">ใช้เฉพาะเครื่องส่วนตัว หลังล็อกที่ 5 นาที ให้ยืนยันตัวตนกับอุปกรณ์เพื่อกลับเข้าได้โดยไม่พิมพ์รหัสผ่าน ภายใน 30 วันนับจากตั้งค่า</p>
    {saved && <p role="status" className="text-sm text-violet-900">เบราว์เซอร์นี้ใช้ Passkey ได้ หากครบ 30 วัน ให้เข้าสู่ระบบด้วยรหัสผ่าน แล้วตั้งค่าใหม่</p>}
    {supported && <form onSubmit={enroll} className="space-y-2">
      <label className="block text-sm font-semibold" htmlFor="passkey-password">รหัสผ่านปัจจุบัน</label>
      <input id="passkey-password" name="passkeyPassword" type="password" autoComplete="current-password"
        className="block min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2" maxLength={256} required disabled={busy} />
      <button type="submit" className={button} disabled={busy}>{saved?"ตั้งค่า Passkey ใหม่":"จำเบราว์เซอร์นี้ 30 วัน"}</button>
    </form>}
    {saved && <button type="button" className={button} disabled={busy} onClick={()=>void run(async()=>{
      await post("passkey-forget");setSaved(false);
    })}>เลิกจำเบราว์เซอร์นี้</button>}
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
  </section>;
}
