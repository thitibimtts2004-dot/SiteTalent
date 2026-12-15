# Operations all-projects view

## Operator behavior

- **ทุกโครงการ** is selectable only by a signed-in central administrator. Operations still opens on one specific enabled project. Site administrators keep their previous project selector and cannot call the aggregate endpoints.
- The roster combines enabled projects for the currently selected company or contractor category. Each card identifies its real project. **รวมรายชื่อเก็บถาวร** is respected in either category. Search filters only the displayed page and includes project name. Use the page buttons or choose one project.
- Individual card actions still work in the all-project view. A single transfer starts at the worker's actual project and never offers that same project as a destination. Edit, assessment, profile photos, archive, and history use the worker reference or actual project. Add, Excel/legacy import, group transfer, and review queue require choosing a specific project.
- Combined transfers show one card per order. If both projects are enabled, the source determines the canonical listing. When only one endpoint is enabled, the order remains visible and only that endpoint's controls appear. Both disabled endpoints are excluded. Destination can accept or reject; source can cancel. The confirmation uses the recorded order ID.
- Changing scope or refreshing starts at page one. For a changing roster, use **รีเฟรชข้อมูล** to restart. Browsing is not a database snapshot across multiple requests. A page may be short or empty if it reaches the query-work budget before subsequent projects; continue with **หน้าถัดไป** when offered.

## Data and limits

- Central admin only: GET /api/workforce/roster?scope=all&kind=COMPANY|CONTRACTOR (optional archive=yes) or GET /api/workforce/transfers?scope=all. A request cannot combine projectId with all. Auth and private/no-store are unchanged; existing single-project routes remain unchanged.
- Pages use a stable Firestore document ID cursor, not offsets. At most 61 project documents and eight workload windows (each capped at 49 records) are read per request; at most 48 cards returned. If more than 60 enabled projects exist, choose one project. No new collection, paid service, polling, or browser persistence. Sorting is per page, not a global export.
- Browser cache keeps aggregate and single-project keys distinct. Single-project APIs and the independent version-cache boundaries remain compatible; aggregate pages do not use a shared server cache. When merging selective client invalidation, clear aggregate keys after relevant writes and refresh the selected aggregate view.
- Synthetic checks: node --import tsx --test lib/workforce/all-projects.test.ts lib/workforce/service.test.ts lib/workforce/transfer-group.test.ts lib/assessment/service.test.ts; tests/site-all-projects-acceptance.py on a credential-free loopback app. No live Firestore/billing validation. Verify Firestore index response during authorized deployment smoke before rollout.
