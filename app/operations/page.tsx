import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/identity/session";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import { canAccessProject, type OpsProject } from "@/lib/ops-contract";
import { opsStore } from "@/lib/ops-db";
import { assessmentEnabled, codeOnlyAssessmentEnabled } from "@/lib/assessment/availability";
import Operations from "./ui";

export const dynamic = "force-dynamic";

export default async function OperationsPage() {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { actor, idle } = session;
  const active = (await opsStore().list<OpsProject>("projects", { active: true }))
    .sort((a,b) => a.name.localeCompare(b.name,"th"));
  // Other project names and IDs are needed solely to select a transfer destination.
  const options = active.map(({ id, name }) => ({ id, name }));
  const managed = active.filter((p) => canAccessProject(actor,p.id)).map(({ id, name, legacySiteName }) => ({
    id, name, hasLegacy: Boolean(legacySiteName),
  }));
  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-5 sm:px-7">
      <SessionIdleGuard initial={idle} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-purple-700">SiteTalent</p>
          <h1 className="text-2xl font-semibold text-slate-950">จัดการแรงงานรายโครงการ</h1>
          <p className="mt-1 text-sm text-slate-600">{actor.displayName} · {actor.role === "ORG_ADMIN" ? "ผู้ดูแลส่วนกลาง" : "ผู้ดูแลไซต์"}</p>
        </div>
        <nav aria-label="เมนูหลัก" className="flex flex-wrap items-center gap-2 text-sm text-purple-800">
          <Link className="rounded border border-purple-200 px-3 py-2" href="/">ภาพรวมทักษะ</Link>
          <Link className="rounded border border-purple-200 px-3 py-2" href="/account">บัญชี</Link>
          {actor.role === "ORG_ADMIN" && <Link className="rounded border border-purple-200 px-3 py-2" href="/accounts">ผู้ใช้และโครงการ</Link>}
          <form action="/api/identity/logout" method="post"><button className="rounded border border-slate-300 px-3 py-2">ออกจากระบบ</button></form>
        </nav>
      </header>
      <Operations key={JSON.stringify([actor.id, actor.role, managed.map(p=>p.id).sort()])} projects={options} managed={managed} assessmentTools={assessmentEnabled()} codeOnlyAssessment={codeOnlyAssessmentEnabled()} />
    </main>
  );
}
