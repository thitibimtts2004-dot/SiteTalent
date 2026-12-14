# Release R6: worker-code intake and private portrait gallery

Status: validated with fictional records on an isolated local server. No production writes, deployments or settings changes. R6 includes the R5 presentation refresh when applied directly to main at `71c57e5`.

## Behavior

- The proposed code-only flow uses one exact employee code, with no password or site code. A signed-out person gets a generic icon, never a roster search, full name, site name, photo, score or lookup confirmation. The submission response acknowledges receipt without revealing whether the code matched, was ambiguous, was capped or already had a pending item.
- A signed-in administrator can use the same one-field page to see the worker's name, named project, company affiliation and authorized cover image. Internal workers show the operating organization (with an optional `SITETALENT_COMPANY_NAME` display override); contractors show their existing roster contractor name or an explicit missing value. Signed-out and out-of-scope requests never return affiliations. A profile with no approved photo uses the fallback icon. An administrator cannot receive another site's profile. A duplicate active code spanning categories is not routed anonymously; resolve duplicate codes before any pilot.
- Guest and existing-worker admin upload accept up to three JPEG, PNG or WebP files, up to **6 MiB total**, including the existing one-file workflow. The existing new-worker camera workflow still accepts one optional portrait; add further photos from the worker's card after creation.
- Photos are shown locally before upload. Pending photos do not change the official gallery. The site administrator opens the queued images and approves or rejects them separately from score review. Admin can select which new images to keep; old ones stay if there is space.
- Only the site administrator can open the gallery. When the union exceeds ten, old photos start selected; the administrator explicitly unselects anything to remove and selects at least one new image. The UI shows the removal count and allows choosing the cover from the retained set. The transaction rejects counts over ten, bad IDs, duplicates, stale decisions and covers not selected for retention.
- An active worker with pending items still follows the existing close-before-transfer rule; after receipt, approved photos follow the worker, and the previous site loses access.

## Storage and rollout guard

- Firestore holds a private per-worker manifest and separate normalized JPEG documents, not public image URLs. Thumbnails read on demand; gallery metadata does not include image bytes. The cover opens through the existing authenticated endpoint. Portrait normalization retains images up to 512 pixels and no image metadata; it is not a biometric dataset guarantee.
- Existing one-photo records are read without a migration job. Their first subsequent photo approval converts the retained image and manifest atomically. Rejected/unused stage bytes and deliberately discarded gallery bytes are removed. No new Storage bucket, billing plan, paid service or Firestore client permission is needed. Existing Firestore operations and object sizes still count toward existing project usage.
- `SITETALENT_ASSESSMENT_CODE_ONLY` is independent and false by default. Keep the production value absent/false when shipping the gallery with the legacy access-code flow. Enable the code-only pilot separately after checking duplicate codes, queue moderation, scope and load, and confirming the privacy setting. Intake is unverified, receives uniform responses, is constrained by the existing process caps, and allows at most three successful batches per worker per UTC day without replacing pending items. Do not treat an employee code as login or authorization for reading any photo.
- This release does not open a camera feed, match faces, generate biometric templates, export images or authorize another project to use them. A separate decision on the biometric purpose, worker notice/permission, authorized users, minimum photos and retention is required before any such integration.
- Rollback note: before any gallery approvals, a code rollback is compatible with legacy records. After gallery approvals, keep a gallery-aware reader on rollback: R4/R5 applications can read the old single-photo document only. The independent environment switch can revert the public form without touching photos.

## Acceptance gates

| Case | Pass criterion |
| --- | --- |
| Guest opens proposed flow on mobile | Single employee-code field, no access-code field, no personal data in response; existing profile still shows icon when signed out |
| Logged-in admin and another site | Authorized cover actually decodes; internal and contractor affiliations show correctly; no photo uses icon; another site or no session cannot get metadata or photo bytes |
| Select or attach photos | File chooser accepts three, rejects four on both client and server, no pending write before submit; verified old flow remains functional |
| Approve one proposal type | Queues remain separate; score zero means cannot do; accepting images neither fills scores nor consumes pending skill review |
| Capacity and prior photo | Three adds to empty gallery; ten maximum; over-limit approval without selection fails and leaves bytes unchanged |
| Admin changes selection | In Chromium select which old picture to discard and which new one to keep and promote; backend confirms ten, removed photo is not readable |
| Transfer and error cases | Prior site loses access after receipt; duplicate/invalid selection fails; unverified requests can't override a pending item |
| Compatibility | Old one-use flow, direct photo attachment, camera synthetic source, zero vs pending, and roster/transfer regressions pass; no physical phone camera tested |

Browser fixture entry: `tests/site-gallery-acceptance.py` in credential-free memory mode, loopback only. The R5 regression still runs with the code-only switch off.

## Role-specific user guides

- The login page links directly to `/guide/admin` (accounts, site scopes, roster, Excel, review, transfers and reporting, with no guest submission instructions).
- The assessment page opens `/guide/assessor` in a separate tab so a draft stays on the current form. This guide includes only the proposer workflow, with distinct entry instructions for code-only and site-issued-code modes. It does not teach admin actions.
- Both routes contain full responsive, navigable Thai HTML with lazy-loaded synthetic illustrations and a browser Save as PDF action generated from the same HTML (no separately stored PDF). No worker data is queried or embedded; the files are generated from the approved illustrated operator chapters. Adding these guides does not grant admin access or alter assessment flags, existing flows or billing settings.
- Verify both guide links, counts and rendered snapshots with the browser test `tests/site-role-guides-acceptance.py` on an isolated memory-mode server. The browser action waits for the lazy illustrations and invokes print. Print output is checked for all illustrations and excludes interactive controls.
