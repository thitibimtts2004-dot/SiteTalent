import type { OpsProject } from "./ops-contract";
import { SKILL_IDS } from "./skills";
import type { Worker } from "./types";

const MIN_COHORT = 5;
export type OverviewBand = "0–24%" | "25–49%" | "50–74%" | "75–100%";
export type ProjectSummary = { id: string; name: string } & (
  | { state: "unmapped" | "unavailable" | "empty" | "protected" }
  | { state: "ready"; headcount: number; assessed: OverviewBand; levelTwo: OverviewBand }
);

/** Exact, unique legacy aliases only. Duplicates never assign a site's rows to any project. */
export function mapOverviewSites(projects: readonly OpsProject[]): Map<string, string> {
  const grouped = new Map<string, string[]>();
  for (const project of projects) {
    if (!project.active || !project.legacySiteName?.trim()) continue;
    const alias = project.legacySiteName;
    grouped.set(alias, [...(grouped.get(alias) ?? []), project.id]);
  }
  return new Map([...grouped].flatMap(([alias, ids]) => ids.length === 1 ? [[ids[0], alias] as const] : []));
}

function band(numerator: number, total: number): OverviewBand {
  const share = numerator / total;
  return share < .25 ? "0–24%" : share < .5 ? "25–49%" : share < .75 ? "50–74%" : "75–100%";
}

/** Call on the server. The output contains a fixed set of project aggregates, no row or subgroup. */
export function summarizeProjects(
  projects: readonly OpsProject[], mapped: ReadonlyMap<string, string>, workers: readonly Worker[] | null,
): ProjectSummary[] {
  const counts = new Map<string, { headcount: number; assessed: number; levelTwo: number }>();
  const included = new Set(mapped.values());
  for (const row of workers ?? []) {
    if (!included.has(row.site)) continue;
    const entry = counts.get(row.site) ?? { headcount: 0, assessed: 0, levelTwo: 0 };
    const top = SKILL_IDS.reduce<number>((level, id) => {
      const v = row.skills?.[id];
      return v === 0 || v === 1 || v === 2 ? Math.max(level, v) : level;
    }, -1);
    entry.headcount++;
    if (top >= 0) entry.assessed++;
    if (top === 2) entry.levelTwo++;
    counts.set(row.site, entry);
  }
  return projects.filter(project => project.active).map(({ id, name }): ProjectSummary => {
    const alias = mapped.get(id);
    if (!alias) return { id, name, state: "unmapped" };
    if (!workers) return { id, name, state: "unavailable" };
    const entry = counts.get(alias);
    if (!entry) return { id, name, state: "empty" };
    if (entry.headcount < MIN_COHORT) return { id, name, state: "protected" };
    return { id, name, state: "ready", headcount: entry.headcount,
      assessed: band(entry.assessed, entry.headcount), levelTwo: band(entry.levelTwo, entry.headcount) };
  }).sort((a, b) => a.name.localeCompare(b.name, "th"));
}
