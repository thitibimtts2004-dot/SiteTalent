"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";

type Props = {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  compact?: boolean;
  closeDisabled?: boolean;
  role?: "dialog"|"alertdialog";
  descriptionId?: string;
  initialFocusRef?: RefObject<HTMLElement|null>;
  restoreFocusRef?: RefObject<HTMLElement|null>;
};

/** Site-wide modal chrome. Native modal handles focus containment and background inertness. */
export default function AppDialog({
  title, close, children, wide, compact, closeDisabled, role="dialog", descriptionId,
  initialFocusRef, restoreFocusRef,
}:Props) {
  const id=useId();
  const ref=useRef<HTMLDialogElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const previous=restoreFocusRef?.current ?? document.activeElement;
    if(!dialog.open)dialog.showModal();
    (initialFocusRef?.current ?? heading.current)?.focus({preventScroll:true});
    return ()=>{
      if(dialog.open)dialog.close();
      // Closing may also unmount the triggering row or replace this dialog.
      // Don't steal focus from a different modal opened by the next action.
      queueMicrotask(()=>{
        if(dialog.open || !(previous instanceof HTMLElement) || !previous.isConnected) return;
        const activeDialog=document.activeElement?.closest("dialog[open]");
        if(!activeDialog || activeDialog.contains(previous))previous.focus({preventScroll:true});
      });
    };
  },[initialFocusRef,restoreFocusRef]);
  return <dialog ref={ref} role={role} aria-labelledby={id} aria-describedby={descriptionId}
    data-app-dialog="" aria-busy={closeDisabled || undefined}
    onCancel={e=>{e.preventDefault();if(!closeDisabled)close();}}
    className={`m-auto max-h-[min(90dvh,56rem)] w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/55 open:flex ${wide?"max-w-4xl":compact?"max-w-sm":"max-w-xl"}`}>
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2 sm:px-6">
      <h2 ref={heading} id={id} tabIndex={-1} className="min-w-0 break-words text-lg font-semibold outline-none">{title}</h2>
      <button type="button" onClick={close} disabled={closeDisabled} aria-label="ปิด" title="ปิด"
        className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-violet-50 hover:text-violet-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-700 disabled:opacity-40">
        <svg viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div data-dialog-body="" className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">{children}</div>
  </dialog>;
}
