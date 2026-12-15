import assert from "node:assert/strict";
import { test } from "node:test";
import { mapOverviewSites, summarizeProjects } from "./project-overview";
import type { Worker } from "./types";

const projects = [
  { id: "a", name: "A", active: true, legacySiteName: "A-alias" },
  { id: "b", name: "B", active: true, legacySiteName: "B-alias" },
  { id: "c", name: "C", active: true, legacySiteName: "C-alias" },
  { id: "disabled", name: "Disabled", active: false, legacySiteName: "A-alias" },
  { id: "duplicate-a", name: "Duplicate A", active: true, legacySiteName: "Duplicate" },
  { id: "duplicate-b", name: "Duplicate B", active: true, legacySiteName: "Duplicate" },
  { id: "unmapped", name: "Unmapped", active: true },
];

const worker = (site: string, skills: Worker["skills"]): Worker => ({
  site, skills, code: "PRIVATE-ID", name: "Private Name", contractor: "Private Contractor",
  position: "Private Position", assessedDate: "Private Date", assessor: "Private Assessor",
  totals: { none: 0, lvl1: 0, lvl2: 0, total: 0, score: 0 },
});

test("active projects resolve exact unique aliases; inactive does not block the mapping", () => {
  assert.deepEqual([...mapOverviewSites(projects)], [["a", "A-alias"], ["b", "B-alias"], ["c", "C-alias"]]);
});

test("project overview DTO hides raw rows, duplicates and small groups; zero is assessed", () => {
  const rows = [
    worker("A-alias", { s01: 0, s02: 2 }), worker("A-alias", { s01: 0 }),
    worker("A-alias", { s01: null }), worker("A-alias", { s01: 2, s02: 2 }), worker("A-alias", {}),
    worker("B-alias", { s01: 1 }), worker("Duplicate", { s01: 1 }), worker("a-alias", { s01: 2 }),
  ];
  const result = summarizeProjects(projects, mapOverviewSites(projects), rows);
  assert.deepEqual(result[0], { id: "a", name: "A", state: "ready", headcount: 5, assessed: "50–74%", levelTwo: "25–49%" });
  assert.deepEqual(result[1], { id: "b", name: "B", state: "protected" });
  assert.deepEqual(result[2], { id: "c", name: "C", state: "empty" });
  assert.equal(result.filter(row => row.state === "unmapped").length, 3);
  assert.doesNotMatch(JSON.stringify(result), /private|alias|disabled/i);
});

test("unavailable data is distinct from an empty mapped site", () => {
  assert.equal(summarizeProjects(projects, mapOverviewSites(projects), null)[0].state, "unavailable");
});
