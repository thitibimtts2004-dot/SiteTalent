# Company skills: all active LMS projects (unreleased)

This is a local candidate only. The SiteTalent runtime switch stays off. Enabling
requires the paired LMS company-assessment release to allow the `all-active`
write scope and requires a product decision that preserves the originally
requested sign-in-free company proposal workflow or explicitly approves a new
approach. SiteTalent uses `SITETALENT_COMPANY_ASSESSMENT_SCOPE=ALL_ACTIVE`.
The earlier optional `PILOT` scope still uses its explicit project list. These
switches do not change the company transfer pilot or Firestore permissions.

- The card, company picker, reviewer queue and score history address the same
  verified, active LMS-linked project and canonical worker. The browser sends
  a SiteTalent project reference; the server resolves the authoritative LMS
  ID, validates its mapping, and forwards only under the authenticated user's
  role. LMS rechecks current worker assignment and access.
- The card exposes the approved score and latest history to the reviewer.
  Proposed scores stay pending until approved; zero is “ทำไม่ได้”, not an
  unscored skill. Photos still use the independent existing photo workflow.
- Do not send company proposals into legacy SiteTalent documents for migrated
  canonical sites. Existing contractor blind/personal-code paths remain
  unchanged; a positively distinct legacy company worker keeps its old
  intake rules. A scope or link mismatch is not a legacy fallback.
- Current canonical candidate supports the signed-in path only. Its public
  page does not query canonical workers or make a silent legacy write. A
  possible separate no-login design is an authorized staff-issued, unguessable,
  short-lived, one-time proposal token bound to the worker incarnation and
  source assignment. LMS would store a token digest, enforce per-worker and
  project quotas, verify assignment/hold and consume the grant in the same
  transaction as proposal creation. Public submission would be write-only with
  a generic receipt, no staff search, score/history, photos or validation
  hints. This design adds an invite step and is not the original code-only
  workflow; it is not implemented or silently substituted.
