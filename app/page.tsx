import { redirect } from "next/navigation";
import { getDataStatus, listWorkers } from "@/lib/data";
import { LEVEL_KEYS, slimWorker, type DashboardFilters } from "@/lib/dashboard";
import { currentSession } from "@/lib/identity/session";
import SessionIdleGuard from "@/lib/identity/SessionIdleGuard";
import type { OpsProject } from "@/lib/ops-contract";
import { opsStore } from "@/lib/ops-db";
import { SKILL_IDS } from "@/lib/skills";
import Dashboard from "@/components/Dashboard";
import DataStatusBar from "@/components/DataStatusBar";
import Nav from "@/components/Nav";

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

  // Null means org-wide access; an empty set means no access to legacy rows.
  let allowedSites: Set<string> | null = null;
  if (actor.role !== "ORG_ADMIN") {
    const projects = await opsStore().list<OpsProject>("projects", { active: true });
    const nameUse = new Map<string, number>();
    for (const project of projects) {
      const name = project.legacySiteName;
      if (name?.trim()) nameUse.set(name, (nameUse.get(name) ?? 0) + 1);
    }
    allowedSites = new Set(
      projects.flatMap((project) => {
        const name = project.legacySiteName;
        return name && nameUse.get(name) === 1 && actor.projectIds.includes(project.id)
          ? [name]
          : [];
      }),
    );
  }

  const initialFilters = filtersFrom(await searchParams);
  if (allowedSites && initialFilters.site && !allowedSites.has(initialFilters.site)) {
    delete initialFilters.site;
  }
  const canReadLegacy = !allowedSites || allowedSites.size > 0;
  // The legacy snapshot is stored by round. Never hand its unscoped data to
  // client components; site authorization is enforced before snapshot access
  // or dashboard export. No mapping means we never request the snapshot.
  const { workers, status, failed } = await (async () => {
    if (!canReadLegacy) return { workers: [], status: null, failed: false };
    try {
      const rows = await listWorkers();
      return {
        workers: (allowedSites ? rows.filter((row) => allowedSites.has(row.site)) : rows).map(slimWorker),
        status: await getDataStatus().catch(() => null),
        failed: false,
      };
    } catch {
      return { workers: [], status: null, failed: true };
    }
  })();

  return (
    <div className="lg:flex">
      <SessionIdleGuard initial={idle} />
      <Nav orgAdmin={actor.role === "ORG_ADMIN"} footer={status && <DataStatusBar status={status} variant="sidebar" />} />
      <div className="min-w-0 flex-1">
        {status && <DataStatusBar status={status} />}
        <main className="w-full p-4 sm:p-6 md:p-8 2xl:px-10">
          {(!canReadLegacy || failed) && (
            <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              {failed
                ? "ยังโหลดข้อมูลรายงานเดิมไม่ได้ ลองใหม่หรือแจ้งผู้ดูแลระบบ"
                : "ยังไม่ได้เชื่อมโครงการที่คุณดูแลกับไซต์ในรายงานเดิม ติดต่อผู้ดูแลระบบเพื่อกำหนดไซต์"}
            </p>
          )}
          <Dashboard workers={workers} initialFilters={initialFilters} />
        </main>
      </div>
    </div>
  );
}
