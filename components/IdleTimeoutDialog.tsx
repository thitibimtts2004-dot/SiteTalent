"use client";

import { useRef, useState } from "react";
import { IDLE_REASON } from "@/lib/identity/idle-config";
import AppDialog from "./AppDialog";

/** Acknowledge inactivity only on the signed-out login page. No access can be restored here. */
export default function IdleTimeoutDialog() {
  const [dismissed,setDismissed]=useState(false);
  const confirmRef=useRef<HTMLButtonElement>(null);
  if(dismissed)return null;
  function acknowledge() {
    const url=new URL(window.location.href);
    if(url.searchParams.get(IDLE_REASON.param)===IDLE_REASON.value) {
      url.searchParams.delete(IDLE_REASON.param);
      window.history.replaceState(window.history.state,"",url);
    }
    setDismissed(true);
    // Native modal restores focus first; the next frame focuses the sign-in field.
    requestAnimationFrame(()=>document.getElementById("login-email")?.focus());
  }
  return <AppDialog title="ออกจากระบบอัตโนมัติ" close={acknowledge} role="alertdialog" compact
    descriptionId="idle-timeout-description" initialFocusRef={confirmRef}>
    <p id="idle-timeout-description" className="text-sm leading-relaxed text-slate-700">
      ไม่มีกิจกรรม 5 นาที ระบบจึงออกจากระบบเพื่อความปลอดภัย กดตกลงแล้วเข้าสู่ระบบใหม่เพื่อทำงานต่อ
    </p>
    <button ref={confirmRef} type="button" onClick={acknowledge}
      className="mt-5 min-h-11 w-full rounded-xl bg-violet-700 px-4 py-2 font-semibold text-white hover:bg-violet-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700">ตกลง</button>
  </AppDialog>;
}
