import type { ReactNode } from "react";
import type { OpsActor } from "@/lib/ops-contract";
import type { IdleState } from "@/lib/identity/idle-config";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import { rosterPilotEnabled } from "@/lib/company-roster-device-cache";
import Nav from "./Nav";

/** The same navigation across all signed-in workspace entry points. */
export default function WorkspaceShell({ actor, idle, footer, children }: {
  actor: Pick<OpsActor,"role">;
  idle: IdleState;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return <div className="min-h-svh lg:flex">
    <a href="#workspace-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-2 focus:z-50 focus:rounded-md focus:bg-violet-800 focus:px-3 focus:py-2 focus:text-white">ข้ามไปที่เนื้อหา</a>
    <SessionIdleGuard initial={idle} rosterPilot={rosterPilotEnabled()}/>
    <Nav orgAdmin={actor.role === "ORG_ADMIN"} footer={footer}/>
    <main id="workspace-main" tabIndex={-1} className="min-w-0 flex-1 scroll-mt-20 outline-none lg:scroll-mt-0">{children}</main>
  </div>;
}
