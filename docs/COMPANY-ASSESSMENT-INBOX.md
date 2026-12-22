# Blind no-login company proposals (separate unreleased extension)

Companion to the all-active signed-in candidate, not a change to its rollout. The
new SiteTalent inbox switch is independent and defaults off. Enable only with the
matching LMS workload audience, scoped reviewer operations and isolated data
rules. Do not enable either candidate merely by deploying this patch.

- A signed-out submitter chooses company LMS, types the exact project and worker
  codes and a self-reported proposer code, and sends only selected skill scores.
  There is no public worker search, identity preview, photo, score or history.
  Syntax is checked, but the same receipt is shown even if the project cannot
  accept a claim. Existing contractor and explicitly legacy paths stay separate.
- An unbound claim does not write scores, lock a worker, or block transfer. A
  reviewer opens the exact project queue, requests a current authoritative
  candidate, and confirms identity before approving scores. Unknown or
  incompatible submissions can be rejected; do not attach a claim to an
  arbitrary person. A decision requires the backend to recheck the exact claim,
  worker incarnation, score revision, active assignment and transfer hold.
- The inbox is a separate score-only flow; use the existing photo workflow.
  This plan requires the worker and project codes, not a new invite or login for
  a guest. No legacy score is copied and no real employee is used in local QA.

Local SiteTalent checks use the same assessment fixture with
`QA_COMPANY_INBOX_TEST=1`; set `QA_COMPANY_INBOX_ENABLED=false` to recheck that
a disabled inbox keeps public company project controls hidden and makes no
workload request. The browser fixture verifies UI and proxy behavior, not the
LMS database transaction implementation.
