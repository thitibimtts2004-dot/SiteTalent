# Workforce scoped read cache

Release base for this isolated implementation: `d034c01` (R7). Scope: Operations roster (project × workforce kind × active/include archived), project-scoped single/group transfer queue, and the group-picker's existing roster requests. The overview/reporting dashboard, project chooser, account management, assessment queues, history, XLSX import/preview, and portrait bytes are not covered by this cache. Existing reporting cache behavior is unchanged.

## What the operator sees

- The mounted Operations screen keeps the existing 12-entry, 60-second private browser-memory cache. No polling and no browser storage. Search stays local. An ordinary site/tab revisit can consume an already-warm browser entry without any HTTP request.
- A successful application write invalidates affected browser scopes only. An unchanged company/contractor/site/transfer scope remains cached. Transfers invalidate source/destination as appropriate; approved assessment/photo updates invalidate the worker's roster only. Manual Refresh clears local snapshots, forces the selected scope to read the database immediately, and refreshes that scope only.
- Reopening the page still makes an authenticated HTTPS request for the selected scope. Its browser must reconstruct the display, because worker data is not persisted there. On an unchanged warm server slice, the server validates one small metadata document and serves the existing authorized snapshot without reading the underlying roster/transfer rows again. Only a changed/cold/oversize scope reads its rows.
- An already-visible page does not poll for other users' changes. Click Refresh for immediate visibility or revisit once the local 60-second window has expired.

## Data, security, and consistency

- Every API call still validates the session, idle expiry, account status/authorization, active assigned sites and exact requested scope before consulting any private cache. Response headers remain `private, no-store`. Browser snapshots are still discarded on auth errors or page disposal. Server entries are partitioned by actor ID/role, exact project, roster kind, and archive filter, or by actor and transfer project; injected test stores are also isolated.
- Server entries are process memory only, no shared network cache, disk files, image content, or browser persistence. Hard 5-minute entry lifetime (not extended by hits); 32 entries, at most 1 MiB encoded per entry and 8 MiB encoded in the cache. A restart/scale-out instance warms on demand. Tracking memory retained for eviction does not authorize reusing it after sign-out or scope change. There is no stale-on-error fallback.
- `workforceReadVersions` adds opaque random tokens keyed by hashed project/panel. Changes and affected tokens commit atomically in the same transaction. An import writes one token for a batch with changes, none for a no-op. A group writes at most four tokens on send or reject/cancel, and at most six on acceptance. No reads of photo bytes for the cache. Cache fill reads version and rows from one database transaction, so it does not label older data with a newer version.
- Writes through an older release or directly in the Firebase Console do not update these tokens. Do not run such writes during a mixed-release rollout if a fresh view matters. Force-refresh the relevant scope for direct maintenance; old process entries otherwise expire after at most five minutes, and a restart discards them. There is no cache behavior change when rolling back to R7, whose server does not read these markers.

## Cost model and evidence

- An 80-worker memory-store fixture demonstrated one structure check and 0 roster-row reads on an unchanged warm request, versus first load reading 80 roster documents plus the marker. Updating company A left contractor A and company B as metadata-only hits. A cached transfer slice similarly skips all four underlying direction/collection queries.
- Session, account, current site and project-chooser reads are still incurred as before. Server cold reads add one version read; a version mismatch can add a preliminary check and a consistent version+row read; underlying write operations add small metadata document writes. For small rosters (0–1 rows), a hit may save no Firestore reads; process restarts and write-heavy usage reduce savings. This describes modeled database operations, not actual production charges. No service/pricing changes are needed, but use production monitoring and billing approval policies before deployment.
- Synthetic checks:
  - `node --import tsx --test lib/workforce-server-cache.test.ts lib/workforce-read-cache.test.ts lib/workforce/service.test.ts lib/workforce/transfer-group.test.ts lib/assessment/service.test.ts`
  - `tests/workforce-cache-acceptance.py --with-refresh` (headless Chromium, memory mode, loopback only; see operations acceptance runner).
