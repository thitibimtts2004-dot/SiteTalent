# SiteTalent/LMS workspace rollout gate

The live one-account password proof did not create a SiteTalent session. This change bounds LMS-derived central accounts to approved mapped active projects, without changing local admin access or enabling identity mode.

## Non-negotiable checks before switching production
- Run native LMS and SiteTalent with a test backend and the same synthetic UID. Test username then a independently verified email alias against that UID. Preserve normal main login and an independent rollback operator while testing.
- Verify a real project reconciliation approved by the project owner. Compare raw LMS assignments and the LMS UI, then verify immutable mappings and active state on both sides. Do not infer links from display names. Map only confirmed scopes; a missing link grants nothing.
- Test that an LMS-only session enters Workspace, includes allowed projects, and cannot read or change an unlinked/inactive project. Exercise the overview, operations, single and all-project rosters, archive, assessment and transfer end-to-end. Test empty link sets and revoked/disabled users. Check the native project edit popup respects the original LMS editing role and writes to LMS only.
- Check GOD vs explicitly delegated MD, allocated Admin and Foreman; verify local sessions from before cutover cannot become LMS sessions. Prove five-minute idle lock and the approved LMS-bound reauthentication behavior. **The current shared-mode path uses password re-entry, not the existing local Passkey**; do not switch until an approved, tested solution preserves the requested behavior.
- Keep username-only pilot expiry and rollback independent of a code deploy. Confirm the current settings and serving revision, preserve unrelated configuration, and don't enable registration/email as a side effect. Do not retire legacy credentials before tested recovery and rollback. No new services or billing adjustments are needed to merge this guard; deploy with switches off first.
