# SiteTalent R9 worker experience and assessment intake

Base: production merge 62e7fef. Test in a credential-free memory-only workspace. Never use real worker portraits or employee codes in fixtures or guide images.

## Common dialogs and roster intake
- Every application modal uses AppDialog: a title and visible, labeled X in a non-scrolling header; the body scrolls. Check narrow mobile and desktop screens, keyboard Tab containment, Escape dismissal, and return to the opener. No automatic submission or state change when dismissed. Ignore backdrop clicks rather than discard typed data by accident. Busy operations keep the X visible but disabled until processing completes. The five-minute signed-out notice retains initial focus on OK; X or Escape acknowledges the notice without restoring a session.
- In an exact project, select Add names once to open a dropdown. Choose Add one worker or Import Excel. The Excel dialog keeps category-specific template download, file upload, preview, and explicit commit in one place. Close clears transient workbook state. The legacy importer remains available only for contractor projects with a configured legacy source. All-project browsing cannot start a write without a definite source project.
- Existing import semantics do not change: preview writes nothing. Full-list mode never archives missing names without specific selections, a reason, and confirmation.

## Worker identification and archive controls
- Render approved, authorized portrait or fallback icon, never an unapproved proposal on the card. Photo management follows the existing approval boundary. Do not request portrait bytes for workers offscreen. Identify workers with the existing name, code, position, affiliation, project, and status; do not add citizen ID or other identity attributes.
- Skills badge counts only catalog skills scored 1 or 2 over the full catalog. Hover, keyboard, and touch must expose a scrollable list sorted level 2 before level 1. Skill 0 and unevaluated skills are omitted from that list without changing their stored values or the full assessment view.
- Archive manager uses the same worker cards and explicit restore confirmation. A restore affects only the existing worker and same project, preserves their history and skills, and checks actor scope, current revision, archive state and active project before changing state. Verify the history event, duplicate/stale restore rejection and cross-site denial.

## Proposal intake and privacy
- The assessed worker's code and the proposer's employee code are different inputs. The proposer code typed by a guest is a claim, not proof of that person's identity. Label the claim as unverified for reviewers. Neither the code nor selecting the worker grants admin or photo access.
- Authorized signed-in accounts can search within their current assigned active projects by project, employer, and name or code. Guests cannot search or see names, company lists, project affiliations, images, or scores from a worker lookup. Guest intake uses exact codes and a blind response; check unknown and valid codes do not return distinguishing worker details. Admin score and image approvals stay independent and required.
- Test on the exact production HTTPS host after approved rollout, and preserve the existing ability to stop public assessment independently if needed. Do not report successful rollout from synthetic checks.

Reference: [W3C APG dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).
