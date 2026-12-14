"use client";

import { useEffect, useState } from "react";
import { buttonClass, Field, formClass, IdentityShell, inputClass } from "@/lib/identity/ui";

export default function OwnerSetupPage() {
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const claim = params.get("claim") ?? "";
    if (/^[A-Za-z0-9_-]{43}$/.test(claim)) setToken(claim);
    // Keep the credential out of query strings and browser history after reading it.
    if (window.location.hash) window.history.replaceState(null,"",window.location.pathname + window.location.search);
  }, []);
  return <IdentityShell title="ตั้งรหัสผ่านผู้ดูแลระบบ" subtitle="ใช้ลิงก์ส่วนตัวครั้งเดียวเพื่อตั้งรหัสผ่านสำหรับบัญชีผู้ดูแลส่วนกลาง">
    <form action="/api/identity/owner-setup" method="post" className={formClass} onSubmit={e=>{
      const f=new FormData(e.currentTarget);
      if (!token || f.get("password")!==f.get("confirmPassword")) {
        e.preventDefault();
        setMessage(!token ? "เปิดลิงก์ตั้งบัญชีที่ได้รับอีกครั้ง" : "รหัสผ่านทั้งสองช่องไม่ตรงกัน");
      }
    }}>
      <input type="hidden" name="token" value={token}/>
      <Field label="รหัสผ่านใหม่"><input className={inputClass} name="password" type="password" autoComplete="new-password" minLength={12} maxLength={256} required/></Field>
      <Field label="ยืนยันรหัสผ่านใหม่"><input className={inputClass} name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={256} required/></Field>
      {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
      {!token && <p className="text-sm text-slate-600">หากเปิดหน้านี้โดยตรง ให้เปิดลิงก์ตั้งบัญชีที่ได้รับอีกครั้ง</p>}
      <button type="submit" className={buttonClass} disabled={!token}>บันทึกรหัสผ่าน</button>
    </form>
  </IdentityShell>;
}
