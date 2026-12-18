# Company worker cards and managed photos

- Company roster names, codes, employment status and project assignments come from the canonical LMS daily-contractor registry. SiteTalent does not create a duplicate employee record. The contractor card layout is reused; company skills are marked unconnected rather than shown as zero.
- In the company roster, select a worker's photo/icon. Attach up to three photos per batch (JPG, PNG or WebP, total up to 6 MiB). The private review queue can be reached from the same card or the “เฉพาะรูปที่รอตรวจ” filter. When approving, select the pictures to retain and select the cover. An approved gallery retains at most ten pictures. If full, select which approved images to replace; the old cover remains until approval.
- The LMS backend stores normalized JPEGs in its existing Firestore database, under a server-only hierarchy associated with the immutable daily-contractor document ID and creation generation. It does not modify the worker record, payroll, attendance, or contractor portraits. Upload does not enable guest company assessments and does not migrate old photo data.
- The bridge requires a SiteTalent App Hosting workload token scoped to the photo endpoint and the active LMS session. The LMS checks the current actor, active project and assignment for each request, with the checks inside the photo write transaction. No direct client Firestore access or public image URLs are used.
- Deploy the LMS API first using the existing Cloud Run pipeline, then SiteTalent. Confirm anonymous denial on both; after rollout use authorized accounts for realistic smoke checks. Don't upload test portraits to a real person's record without a controlled test record or authorized image.
- Rollback: revert the SiteTalent release first, then the LMS release if necessary. The old UI has no writes to the new portrait collections; retain accepted photos and audit records on rollback.

## UI parity and roster cache

The company and contractor card dialogs use the same attachment and approved gallery component. Company reviews stay on the linked LMS card; contractor proposals stay in the existing contractor queue. The worker ID card header shows the employer and type above the photograph, name, code, position and project.

The company roster keeps a bounded (12 scopes), 60-second cache in the current operations page only. Returning to the same project or switching tabs can reuse it. Manual refresh invalidates the selected company scope. A photo upload or review updates only the affected worker in existing matching snapshots and does not extend the freshness of other rows. There is no client cache of protected photo bytes and no durable browser storage. Server-side project authorization is unchanged.
