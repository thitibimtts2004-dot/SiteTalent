"use client";

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export type WorkerAction = { label: string; danger?: boolean } & (
  { run: () => void; href?: never } | { href: string; newTab?: boolean; run?: never }
);

export default function WorkerActionMenu({ name, actions, dialogOpen }: { name: string; actions: WorkerAction[]; dialogOpen: boolean }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const initialItem = useRef<"first" | "last">("first");
  const openedDialog = useRef(false);
  const [open, setOpen] = useState(false);

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }

  // The native dialog is unmounted by the parent, so it may not restore focus itself.
  useLayoutEffect(() => {
    if (dialogOpen || !openedDialog.current) return;
    openedDialog.current = false;
    trigger.current?.focus({ preventScroll: true });
  }, [dialogOpen]);

  useLayoutEffect(() => {
    const anchor = trigger.current;
    const panel = menu.current;
    if (!open || !anchor || !panel) return;
    const viewport = window.visualViewport;
    const gutter = 8, gap = 4;

    function place() {
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + gutter;
      const top = (viewport?.offsetTop ?? 0) + gutter;
      const right = left + (viewport?.width ?? document.documentElement.clientWidth) - 2 * gutter;
      const bottom = top + (viewport?.height ?? document.documentElement.clientHeight) - 2 * gutter;
      if (rect.bottom <= top || rect.top >= bottom) {
        setOpen(false);
        return;
      }
      panel.style.maxWidth = `${Math.max(0, right - left)}px`;
      const below = Math.max(0, bottom - rect.bottom - gap);
      const above = Math.max(0, rect.top - top - gap);
      const flip = panel.scrollHeight + 2 > below && above > below;
      panel.style.maxHeight = `${flip ? above : below}px`;
      const size = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(left, Math.min(rect.right - size.width, right - size.width))}px`;
      panel.style.top = `${flip ? rect.top - gap - size.height : rect.bottom + gap}px`;
    }

    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !panel?.contains(event.target) && !anchor?.contains(event.target)) setOpen(false);
    }

    place();
    const items = panel.querySelectorAll<HTMLElement>('[role="menuitem"]');
    items[initialItem.current === "last" ? items.length - 1 : 0]?.focus();
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [open]);

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      // Restore focus before native Tab shifts it to the next or previous card control.
      close(true);
      return;
    }
    if (!items.length || !["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }

  return <>
    <button ref={trigger} type="button" aria-label={`จัดการแรงงาน ${name}`} title="จัดการแรงงาน"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:border-purple-200 hover:bg-purple-50 hover:text-purple-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600"
      onClick={() => { initialItem.current = "first"; if (open) close(true); else setOpen(true); }}
      onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        initialItem.current = event.key === "ArrowUp" ? "last" : "first";
        if (!open) setOpen(true);
        else {
          const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
          if (items) items[initialItem.current === "last" ? items.length - 1 : 0]?.focus();
        }
      }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
        <circle cx="4.5" cy="10" r="1.65" /><circle cx="10" cy="10" r="1.65" /><circle cx="15.5" cy="10" r="1.65" />
      </svg>
    </button>
    {open && createPortal(
      <div ref={menu} id={id} role="menu" aria-label={`รายการจัดการ ${name}`} onKeyDown={onMenuKey}
        className="fixed z-50 w-56 overflow-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
        {actions.map(action => {
          const className = `flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-600 ${action.danger
            ? "text-rose-800 hover:bg-rose-50 focus:bg-rose-50" : "text-slate-800 hover:bg-purple-50 focus:bg-purple-50"}`;
          if (action.href !== undefined) return <a key={action.label} href={action.href} role="menuitem" tabIndex={-1} className={className}
            target={action.newTab ? "_blank" : undefined} rel={action.newTab ? "noopener noreferrer" : undefined}
            onClick={() => close(true)}>{action.label}</a>;
          return <button key={action.label} type="button" role="menuitem" tabIndex={-1} className={className}
            onClick={() => { openedDialog.current = true; close(true); action.run(); }}>{action.label}</button>;
        })}
      </div>, document.body)}
  </>;
}
