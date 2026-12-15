# SiteTalent R7: Compact worker cards and group transfers

This change is additive to the R6 operational registry. It does not require a roster backfill, a different Firebase project, changes to billing, or a redesign of the historical dashboard.

## Operator flow

1. Open a worker card and find the compact Manage icon in its footer. Available actions follow the worker status. A single worker can still be transferred from that worker's menu.
2. Use the group transfer button above the roster. Review people from both company and contractor categories at the selected source project. Filter by affiliation or search by name/code; page and filter changes do not erase prior choices. Select 2–30 distinct workers per order. Archived or already-in-transit workers cannot be selected.
3. Choose a different destination and give a reason. Review the source, destination, full number and list of members before confirming. The teal work-order card is labeled as a group order, independently of color.
4. While the order is pending, all members remain in the source registry and appear as in transit. The destination can accept the entire order, or reject it with a reason. If rejected or cancelled by the source, the whole group remains in the source registry. Acceptance moves the whole group once and preserves worker identifiers, skills, approved portraits, and history.

## Acceptance matrix

| ID | Check | Pass criteria |
|---|---|---|
| R7-01 | Card actions on phone and PC | Actions sit below each card behind a labeled icon; keyboard arrow/Escape interaction works, and individual transfer opens its original dialog. |
| R7-02 | Selection across filters and pages | Name/code and employer filters work together; checked members outside the current filter/page remain selected and are counted; non-eligible rows are not selectable. |
| R7-03 | Destination and confirmation | Own project is absent, a reason is required, and the displayed member count/list matches the request. |
| R7-04 | Pending and reject | One distinguishable work order is listed on the source and destination; pending members remain only at source with no editable actions; rejecting releases every selected member without moving anyone. |
| R7-05 | Receiving and audit | Destination receipt moves all members exactly once and retains score 0 distinctly from null, approved portraits, and per-worker history. |
| R7-06 | Scope and transactions | An unrelated site cannot see or decide the order; the source cannot decide receipt; stale, invalid, duplicate, in-transit, archived, or proposal-blocked members prevent the entire transaction. |
| R7-07 | R6 rollback | Group orders are not stored in the R6 single-transfer collection. R6 cannot partially accept them. Investigate/resolve pending R7 groups before rollback; if reverted unexpectedly they stay locked until R7 is restored. |

## Verification commands

- `node --import tsx --test lib/workforce/service.test.ts lib/workforce/transfer-group.test.ts lib/assessment/service.test.ts`
- `npm run build`
- `tests/site-group-transfer-acceptance.py`: use the same isolated memory-mode server setup as `tests/run-site-operations-acceptance.sh`, then invoke the test from a local shell with `SITETALENT_TEST_PORT` and `CHROME_EXEC`. It uses fake site admins and fake workers and exercises Chromium at 390 px and 1440 px. Never seed or run this acceptance test on production.

No existing single-transfer records need migration. Group ID links the order and each member's in-transit lock. Deployment and live verification are separate from the synthetic tests.
