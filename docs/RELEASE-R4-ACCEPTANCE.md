# R4 acceptance: project-scoped guest assessments and worker portraits

**Base:** verified R3 source tree `0c9bcd0f66a022eb1c470fc3eaabe080df8eebad`.
Apply the R4 delta only after verifying R3 is present. Do not use the R4 delta alone on R2.
R4 is a code-only change; no production migration or staff data import.

## Decisions

- The guest page does not require a SiteTalent session. Worker type + normalised worker code + a per-worker random one-use assessment code are required. Issuance/revocation use the administrator's existing project permissions. A previous code is invalid after rotation, successful submission, 24 hours, or the worker's assignment generation changes. Successful verification reveals only a masked identity hint and the chosen worker's current project name.
- A guest may submit score changes, a portrait, or both. Admins may queue a portrait from a roster card. Score and portrait proposals have separate decisions. A score reviewer may adjust only the skills in the proposal. Untouched skills remain unchanged; numeric zero is an explicit score. An intervening change to the proposed skills invalidates an old score approval, but the admin may still reject it. Each approval uses a transaction and is attributed to the reviewer.
- Close pending proposals at the source before creating a transfer. Both proposal slots are read in the transfer transaction. Any pending current-assignment slot blocks transfer creation and identifies the type(s). The source admin must approve or reject each; the system never closes a request automatically. The destination does not receive pending requests and sees approved data only upon receipt. A previously issued but unused assessment code is not a pending proposal; it becomes invalid once the transfer starts and does not revive after receipt or return.
- The official image and staging bytes are stored in separate server-only documents under the existing Firestore namespace. No Cloud Storage or new paid service. Content is allowlisted, decoded with a pixel limit, rotated, resized and re-encoded as metadata-free JPEG, with a 128 KiB stored limit; the original is discarded. The pending slot's bytes are cleared on either decision. The canonical image is replaced on approval, not versioned as duplicate image payloads. Queue browsing does not fetch image bytes; open explicitly to load an image. The local per-instance rate and decode limits are not a project-wide billing cap.
- The public route does not expose an employee name, photo, scores or roster. Use a cropped portrait with appropriate permission; no ID cards or documents. Admin media responses are authenticated, project-checked, same-origin and non-cacheable.

## Pass criteria

| ID | Test | Pass |
| --- | --- | --- |
| R4-G1 | Guest verify with company and contractor test workers | Only issued codes work; matching project name shown; no session created; no roster or image disclosed |
| R4-G2 | Invalid, revoked, rotated, reused, expired or wrong-category code | No details disclosed; only one concurrent submission succeeds |
| R4-P1 | Submit a score of 0 plus a photo | Both queues populated; official values remain unchanged before review |
| R4-P2 | Approve edited score then photo | Use the approved 0 and revised score, preserve blank; only the photo approval changes the picture |
| R4-P3 | Site admin attaches a portrait and rejects it | Existing approved portrait remains; pending image bytes are removed |
| R4-A1 | Site B tries to review, issue a code for, or view the image of a worker assigned to Site A | Rejected by server; queue and worker scopes independent of the client |
| R4-T1 | Submit both proposal types, resolve one, then resolve both | Transfer refused with both pending and with either pending. Both explicitly resolved → transfer allowed; site B actually receives the worker, official history moves correctly and new code displays Site B |
| R4-T2 | Existing transfer / archived worker / stale decisions | No active proposal approval after reassignment or archival; old code never revives after return |
| R4-I1 | JPEG metadata and invalid files | Output is a bounded JPEG without original metadata; empty or non-image file rejected |
| R4-O1 | Regression: roster, import/template, idle popup and read cache | Existing R3 operations pass without real data |
| R4-O2 | Start app with feature flag off | Public page and assessment APIs return unavailable/no route; no new production document written |

## Run and roll out

1. In an isolated checkout with no `.env` or service account, run `npm ci --ignore-scripts`, `node --import tsx --test lib/assessment/service.test.ts lib/workforce/service.test.ts`, and `npm run build`. Confirm Node 24 and the locked Sharp dependency load successfully.
2. Start the production build on loopback with the existing credential-free synthetic environment, `SITETALENT_OPS_TEST_MODE=memory`; run `tests/site-assessment-acceptance.py` plus the R3 regression scripts per their docs. Do not use any actual employee photos, names or credentials in QA.
3. **Before production enablement,** review the actual deployed rules, including broad wildcard rules. Verify all direct client read and write access is denied for collections `workforceAssessmentGrants`, `workforceAssessmentQueue`, `workforceAssessmentPendingPhotos`, and `workforcePortraits` inside `sitetalentOperationsV1/records`. See [Firebase rule behavior](https://firebase.google.com/docs/rules/rules-behavior) and [Firestore document limits](https://firebase.google.com/docs/firestore/quotas). The App Hosting server uses Admin SDK; passing browser tests against the application does not verify deployed Firestore rules.
4. Leave `SITETALENT_ASSESSMENT_ENABLED` unset unless that check has passed and the owner authorizes rollout. Verify the exact Firebase current revision and retest with deliberately scoped synthetic accounts. No extra resource creation or bulk upload. Normal Firestore reads, writes and bytes count against the existing plan; do not infer zero usage charges.
5. Resolve open proposals before disabling the healthy feature for planned maintenance, because the transfer guard intentionally preserves unresolved requests even when the public entry is disabled. This prevents breaking the source team's audit trail.

## R4 camera follow-up: portrait during new-worker registration

Operations → project name → Company or Contractor roster → Add individual. The optional portrait field offers “Take photo” for a camera preview and “Attach image from this device” for a saved JPEG, PNG or WebP (up to 6 MB). Camera access is requested only after the operator clicks; video only, no microphone. Take a still, preview or replace it, then submit the worker. Acquire and release are cancel-safe: leaving, closing the form, taking the picture, or blocking access stops the stream; denied or unavailable camera access leaves attachment available. Browser camera access requires a secure context; see [Media Capture and Streams](https://www.w3.org/TR/mediacapture-streams/).

The signed-in endpoint is limited by site access and the existing feature gate. Full form validation and server-side image processing happen before the single transaction that writes the worker, creation event, and pending portrait. This prevents orphan photos or unintended partial worker creation when an attached image fails. The operator can remove the portrait to continue with the normal no-photo flow. Saving is unavailable while a camera preview is active; take a still or close the camera first. The portrait still requires a separate review; verified images are never displayed to guests.

Run `tests/site-worker-camera-acceptance.py` on the same isolated browser server with a synthetic camera source. If the headless binary has no camera service, explicitly set `SITETALENT_CAMERA_TEST_SOURCE=canvas` for an actual browser canvas MediaStream and synthetic permission denial. Check mobile-width capture with camera permission, denied permission and desktop file fallback, valid and invalid attachments, cancel releases the camera, both worker categories, no-photo enrollment, no upload until confirmation, and no official portrait until approved. Real phone hardware and production access require a separate pilot.
