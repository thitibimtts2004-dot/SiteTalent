"use client";

import { useEffect, useState } from "react";
import { browserRosterStorage, clearRosterDeviceOnLogout, sweepExpiredRosterStorage } from "../company-roster-device-cache";
import { ACTIVITY_MAX_AGE_MS, IDLE_REASON, type IdleState } from "./idle-config";

const SHARED_KEY = "sitetalent:session-activity:v1";
const timeoutNotice = "ออกจากระบบอัตโนมัติหลังไม่มีกิจกรรม 5 นาที กรุณาเข้าสู่ระบบใหม่";

type Shared = Pick<IdleState, "activityId" | "idleExpiresAt" | "nextWriteAt">;
// Survive Next client-side route transitions without writing pending events to storage.
let pendingTouch: { id: string; localTime: number } | null = null;
let clockSync: { id: string; offset: number } | null = null;

function readShared(id: string): Shared | null {
  try {
    const raw = localStorage.getItem(SHARED_KEY);
    const shared: Shared | null = raw ? JSON.parse(raw) : null;
    return shared?.activityId === id && Number.isSafeInteger(shared.idleExpiresAt) &&
      Number.isSafeInteger(shared.nextWriteAt) ? shared : null;
  } catch {
    return null;
  }
}

export default function SessionIdleGuard({ initial, rosterPilot=false }: { initial: IdleState; rosterPilot?:boolean }) {
  const [expired, setExpired] = useState(false);
  const { activityId, checkedAt, idleExpiresAt, nextWriteAt } = initial;
  useEffect(() => {
    let disposed = false, leaving = false, inFlight = false;
    let expireTimer: number | undefined, writeTimer: number | undefined;
    let deadline = idleExpiresAt, canWriteAt = nextWriteAt;
    // Calibrate once per browser runtime and on fresh activity responses. A
    // cached React navigation cannot restart the clock with an old server timestamp.
    if (clockSync?.id !== activityId) clockSync = { id:activityId, offset:Date.now() - checkedAt };
    let offset = clockSync.offset;
    const now = () => Date.now() - offset;
    const controller = new AbortController();

    function syncShared() {
      const shared = readShared(activityId);
      if (!shared) return;
      deadline = Math.max(deadline, shared.idleExpiresAt);
      canWriteAt = Math.max(canWriteAt, shared.nextWriteAt);
    }
    function publish() {
      try {
        localStorage.setItem(SHARED_KEY, JSON.stringify({ activityId, idleExpiresAt:deadline, nextWriteAt:canWriteAt }));
      } catch {
        // Private browsing or denied storage does not affect server enforcement.
      }
    }
    function leave() {
      if (leaving || disposed) return;
      leaving = true;
      setExpired(true);
      clearRosterDeviceOnLogout(rosterPilot);
      if (pendingTouch?.id === activityId) pendingTouch = null;
      // Hard navigation drops private client data and does not revoke a different live tab.
      window.location.replace(`/login?${new URLSearchParams({ [IDLE_REASON.param]:IDLE_REASON.value })}`);
    }
    function checkDeadline() {
      syncShared();
      window.clearTimeout(expireTimer);
      if (disposed || leaving) return;
      const remaining = deadline - now();
      if (remaining <= 0) leave();
      else expireTimer = window.setTimeout(checkDeadline, remaining);
    }

    function scheduleWrite() {
      window.clearTimeout(writeTimer);
      if (disposed || leaving || inFlight || pendingTouch?.id !== activityId ||
          document.visibilityState !== "visible") return;
      syncShared();
      if (pendingTouch.localTime < Date.now() - ACTIVITY_MAX_AGE_MS) {
        pendingTouch = null;
        return;
      }
      writeTimer = window.setTimeout(sendRecentActivity, Math.max(0, canWriteAt - now() + 100));
    }

    async function sendRecentActivity() {
      checkDeadline();
      if (disposed || leaving || inFlight || pendingTouch?.id !== activityId ||
          document.visibilityState !== "visible") return;
      const ageMs = Math.max(0, Date.now() - pendingTouch.localTime);
      if (ageMs > ACTIVITY_MAX_AGE_MS) {
        pendingTouch = null;
        return;
      }
      pendingTouch = null;
      inFlight = true;
      try {
        const response = await fetch("/api/identity/activity", {
          method:"POST", credentials:"same-origin", cache:"no-store",
          body:new URLSearchParams({ageMs:String(ageMs)}), signal:controller.signal,
        });
        if (disposed || leaving) return;
        if (response.status === 401) { leave(); return; }
        if (!response.ok) return;
        const saved: IdleState = await response.json();
        if (saved.activityId !== activityId || !Number.isSafeInteger(saved.checkedAt) ||
            !Number.isSafeInteger(saved.idleExpiresAt) || !Number.isSafeInteger(saved.nextWriteAt)) return;
        offset = Date.now() - saved.checkedAt;
        clockSync = { id:activityId, offset };
        deadline = Math.max(deadline, saved.idleExpiresAt);
        canWriteAt = Math.max(canWriteAt, saved.nextWriteAt);
        publish();
        checkDeadline();
      } catch {
        // Do not poll or retry automatically if offline. A new interaction may retry.
      } finally {
        inFlight = false;
        scheduleWrite();
      }
    }

    function onSessionSubmit(event:Event) {
      if(event.target instanceof HTMLFormElement&&new URL(event.target.action,window.location.href).pathname==="/api/identity/logout")
        clearRosterDeviceOnLogout(rosterPilot);
    }
    window.addEventListener("submit",onSessionSubmit,{capture:true});
    function onInput(event: Event) {
      if (!event.isTrusted || document.visibilityState !== "visible" || leaving) return;
      checkDeadline();
      if (leaving) return;
      pendingTouch = { id:activityId, localTime:Date.now() };
      scheduleWrite();
    }
    function onWake() {
      checkDeadline();
      scheduleWrite();
    }
    const inputs = ["pointerdown", "touchstart", "keydown", "input", "wheel"] as const;
    for (const type of inputs) window.addEventListener(type, onInput, { capture:true, passive:true });
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    window.addEventListener("pageshow", onWake);
    window.addEventListener("storage", onWake);
    if(rosterPilot)sweepExpiredRosterStorage(browserRosterStorage());
    syncShared();
    publish();
    onWake();
    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(expireTimer);
      window.clearTimeout(writeTimer);
      for (const type of inputs) window.removeEventListener(type, onInput, { capture:true });
      window.removeEventListener("submit",onSessionSubmit,{capture:true});
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("pageshow", onWake);
      window.removeEventListener("storage", onWake);
    };
  }, [activityId, checkedAt, idleExpiresAt, nextWriteAt, rosterPilot]);

  return expired ? (
    <div role="alert" aria-live="assertive" style={{ position:"fixed", inset:0, zIndex:1000, background:"#f8fafc" }} className="grid place-items-center p-6 text-center">
      <p className="max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-base font-semibold text-slate-900 shadow-sm">{timeoutNotice}</p>
    </div>
  ) : null;
}
