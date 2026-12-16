import { redirect } from "next/navigation";
import { getDataStatus, listWorkers } from "@/lib/data";
import { LEVEL_KEYS, slimWorker, type DashboardFilters } from "@/lib/dashboard";
import { currentSession } from "@/lib/identity/session";
import { canAccessProject, hasUnrestrictedProjectAccess, type OpsProject } from "@/lib/ops-contract";
import { overlayProjectLabels } from "@/lib/identity/lms-project-catalog";
import { opsStore } from "@/lib/ops-db";
import { SKILL_IDS } from "@/lib/skills";
import { mapOverviewSites, summarizeProjects } from "@/lib/project-overview";
import ProjectOverview from "@/components/ProjectOverview";
import Dashboard from "@/components/Dashboard";
import DataStatusBar from "@/components/DataStatusBar";
import WorkspaceShell from "@/components/WorkspaceShell";

export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;

/** ?site=&contractor=&skill=&position=&level= → filters (first value wins; unknown skill ids dropped). */
function filtersFrom(q: Awaited<Search>): DashboardFilters {
  const one = (k: string) => {
    const v = q[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s && s.length > 0 ? s : undefined;
  };
  const skill = one("skill");
  const level = one("level");
  return {
    site: one("site"),
    contractor: one("contractor"),
    position: one("position"),
    skill: skill && SKILL_IDS.includes(skill) ? skill : undefined,
    level: level && (LEVEL_KEYS as readonly string[]).includes(level) ? level : undefined,
  };
}

export default async function Home({ searchParams }: { searchParams: Search }) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { actor, idle } = session;
  if (actor.role==="ASSESSOR") redirect("/assess");

  // Null means org-wide access; an empty set means no access to legacy rows.
  const active = overlayProjectLabels(await opsStore().list<OpsProject>("projects", { active: true }),session.projectDisplays).filter(p=>p.active);
  const projects = actor.projectScope === "LMS_MAPPED" ? active.filter(p=>canAccessProject(actor,p.id)) : active;
  const aliases = mapOverviewSites(active); // A duplicate across scopes still invalidates the alias.
  const mapped = new Map([...aliases].filter(([id])=>actor.projectScope !== "LMS_MAPPED" || canAccessProject(actor,id)));
  const allowedSites = hasUnrestrictedProjectAccess(actor) ? null
    : new Set([...mapped].flatMap(([id, alias]) => canAccessProject(actor,id) ? [alias] : []));

  const initialFilters = filtersFrom(await searchParams);
  if (allowedSites && initialFilters.site && !allowedSites.has(initialFilters.site)) {
    delete initialFilters.site;
  }
  const canReadLegacy = !allowedSites || allowedSites.size > 0;
  // All authenticated accounts get server-calculated summary DTOs only. Keep
  // row data out of HTML/RSC beyond the details/export access scope below.
  const { workers, summaries, status, failed } = await (async () => {
    if (!canReadLegacy && !mapped.size) return { workers: [], summaries: summarizeProjects(projects, mapped, []), status: null, failed: false };
    try {
      const rows = await listWorkers();
      return {
        workers: (allowedSites ? rows.filter((row) => allowedSites.has(row.site)) : rows).map(slimWorker),
        summaries: summarizeProjects(projects, mapped, rows),
        status: await getDataStatus().catch(() => null),
        failed: false,
      };
    } catch {
      return { workers: [], summaries: summarizeProjects(projects, mapped, null), status: null, failed: true };
    }
  })();

  return (
    <WorkspaceShell actor={actor} idle={idle} footer={status && <DataStatusBar status={status} variant="sidebar" />}>
        {status && <DataStatusBar status={status} />}
        <div className="w-full p-4 sm:p-6 md:p-8 2xl:px-10">
          <ProjectOverview projects={summaries} />
          {(!canReadLegacy || failed) && (
            <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              {failed
                ? "ยังโหลดข้อมูลรายงานเดิมไม่ได้ ลองใหม่หรือแจ้งผู้ดูแลระบบ"
                : "ยังไม่ได้เชื่อมโครงการที่คุณดูแลกับไซต์ในรายงานเดิม ติดต่อผู้ดูแลระบบเพื่อกำหนดไซต์"}
            </p>
          )}
          <div id="project-detail" className="scroll-mt-20 lg:scroll-mt-3">
            <Dashboard workers={workers} initialFilters={initialFilters} />
          </div>
        </div>
    </WorkspaceShell>
  );
}
