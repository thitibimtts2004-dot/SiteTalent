# Assessment proposal intake

The code-only intake runs only when the pre-existing assessment and code-only
feature checks permit it. This implementation does not change those settings.
The prior one-time site-issued credential flow remains available if the
code-only switch is off.

- Signed-in administrators can open the worker search and filter by a project
  they manage, employer, and worker name/code. Authorization is checked on
  the server before reading the selected active project. Name and employer
  search filters the full authorized project slice, reusing the versioned
  Operations server cache, and displays at most 30 matching results.
  The employer suggestions use the full slice. The UI marks truncated results.
  Selected results carry their category, worker ID and project, all rechecked
  at submission. No guest can use the search or retrieve a portrait.
- Signed-out proposers supply the subject worker's exact registry code and,
  optionally, their worker category to disambiguate a same-code match. They
  cannot search the registry. A recognized, nonexistent, ambiguous,
  rate-capped or conflicting target gives the same written acknowledgement;
  there is no worker result or queue status in the response.
- Each code-only submission has a separate self-reported proposer employee
  code. The proposal queue labels it unverified. A logged-in submitting
  account is recorded independently; login does not verify the employee-code
  claim. The app has no authoritative proposer-ID-to-account mapping.
- Score and image proposals still require independent site-admin review
  before entering the worker record or approved gallery. This preserves
  the existing review, authentication, project scope, photo sanitization
  and intake quota. Identifiable personnel acceptance must continue to use
  authorized synthetic or privacy-preserving evidence.

Synthetic checks: strict TypeScript, assessment service tests, and
`tests/site-r6-review-context.py` on a credential-free memory-mode loopback
server with code-only intake enabled. Review the guest guide before a future
deployment if it still describes the prior code-based screenshots.
