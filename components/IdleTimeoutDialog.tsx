"use client";

import { useEffect, useRef } from "react";
import { IDLE_REASON } from "@/lib/identity/idle-config";

/** Acknowledge inactivity only on the signed-out login page. No access can be restored here. */
export default function IdleTimeoutDialog() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const params = new URLSearchParams(window.location.search);
    if (!dialog || params.get(IDLE_REASON.param) !== IDLE_REASON.value) return;
    if (!dialog.open) dialog.showModal();
    confirmRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  function acknowledge() {
    const url = new URL(window.location.href);
    if (url.searchParams.get(IDLE_REASON.param) === IDLE_REASON.value) {
      url.searchParams.delete(IDLE_REASON.param);
      window.history.replaceState(window.history.state, "", url);
    }
    dialogRef.current?.close();
    document.getElementById("login-email")?.focus();
  }

  return (
    <dialog
      ref={dialogRef}
      role="alertdialog"
      aria-labelledby="idle-timeout-title"
      aria-describedby="idle-timeout-description"
      onCancel={(event) => {
        event.preventDefault();
        acknowledge();
      }}
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 sm:p-6"
    >
      <span aria-hidden="true" className="mb-3 grid size-11 place-items-center rounded-xl bg-violet-50 text-violet-700">
        <svg viewBox="0 0 24 24" fill="none" className="size-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </span>
      <h2 id="idle-timeout-title" className="text-xl font-bold">ออกจากระบบอัตโนมัติ</h2>
      <p id="idle-timeout-description" className="mt-2 text-sm leading-relaxed text-slate-700">
        ไม่มีกิจกรรม 5 นาที ระบบจึงออกจากระบบเพื่อความปลอดภัย กดตกลงแล้วเข้าสู่ระบบใหม่เพื่อทำงานต่อ
      </p>
      <button
        ref={confirmRef}
        type="button"
        onClick={acknowledge}
        className="mt-5 min-h-11 w-full rounded-xl bg-violet-700 px-4 py-2 font-semibold text-white hover:bg-violet-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
      >
        ตกลง
      </button>
    </dialog>
  );
}
