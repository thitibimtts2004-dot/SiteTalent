# Worker cards and archive restoration

## Operator flows

- Each worker card shows worker reference code, display name, position, company, project, and status. No government ID field is added. The profile shows only an approved portrait from the existing private assessment route. Only approved, on-screen portraits request image bytes. An unavailable image shows an icon. Click or tap the portrait/icon to open the existing authorized photo manager.
- The skill chip counts only known catalog levels 1 and 2. The denominator is the 17 configured skills. Hover, focus, or tap to open the floating summary; level 2 is listed before level 1. Use Arrow Down to focus/scroll the summary and Escape to close it. The detailed assessment still distinguishes 0 from not yet assessed.
- The archive-management button opens an archive-only, paginated view using the same worker cards for the selected category and project scope. The old include-archived checkbox remains a read-only filter. Choose **คืนกลับทะเบียน**, check the displayed person and project, then **ยืนยันคืนกลับ**. Restores are individual only; they keep the same worker code, site, ratings, approved images and audit history.

## Authorization and data integrity

- Authenticated archive reads are restricted to the selected active project and category. An explicit all-project archive view is central-admin only. Requests are private/no-store. Archived pages are bounded, not scans of all current workers.
- Restoration requires the existing kind/ID, exact original project, and positive expected revision. The original project must be enabled and authorized. The worker must be in an archived, unlocked state and have its canonical normalized code identity. The transaction updates only that existing worker document, atomically writes the audit event and invalidates matching roster versions. It does not allocate an ID or move a worker.
- Restoration advances assignment generation, so old guest credentials or proposals from before archive cannot become eligible again. It preserves approved portraits and skill values. Older audit-history UI may not label the new RESTORE event on rollback; the restored worker and audit record remain valid.

## QA

Synthetic memory-mode tests only: worker-restore, assessment/workforce regression, and the loopback site-worker-cards-archive-acceptance browser/HTTP script. No production writes, actual portrait data, or new services.
