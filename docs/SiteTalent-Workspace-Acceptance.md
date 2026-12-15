# SiteTalent workspace navigation and project scope

## Navigation
- After signing in, Overview, Workforce, My Account, and (central admins only) Users and Projects use the same menu. On large displays the menu is pinned left. On mobile the same links open from one Menu button. Only the current page has the active state. Escape closes the mobile menu and restores focus; users can skip navigation with the keyboard.
- Sign-out resides in the same menu across signed-in pages. Server-idle behavior is unchanged. Login, registration, first-owner setup, public assessment, and printable guides retain their independent layouts. Links do not prefetch private workspaces on sight.
- Project filters in reporting are not applied as management or mutation scopes. For example, viewing Project B statistics never authorizes a change in Project B.

## Verification
- Run tests/site-workspace-navigation.py on an isolated loopback server with SITETALENT_OPS_TEST_MODE=memory; configure the synthetic bootstrap account exactly as in the test. Do not run against company data.
- Verify 1440-pixel navigation, 390/320-pixel mobile layout, active route, menu focus and dismissal, role-specific menu visibility and direct central-admin page denial for a site admin.
- Signed-in pages are verified separately from public login/assessment and printable guide appearances. Deployment and business acceptance on live are separate checks.

## Project filters and controls
- Operations: central admins can choose All projects to review enabled sites' active/archived workforce by category and unique transfer orders. Confirm the worker card displays its current project and a transfer action selects destinations other than its actual source. A whole-list create, import, group transfer or proposal review still requires choosing one site. User searches in All projects are limited to the displayed page and the screen labels that restriction.
- A central admin may decide the destination's receipt/rejection or the source's cancellation from the consolidated row, with both endpoint names visible. A site admin has no All projects option; scoped endpoints still enforce membership and the aggregate endpoint rejects their account.
- Overview: all authenticated roles have a project summary selector, including enabled sites outside the user's management scope. The summary uses the existing assessment report round, not the live workforce register; duplicate/missing project mappings are not guessed. Sites with fewer than five workers show a suppressed state. The summary ships only aggregates and share bands. Raw rows, detailed reports and XLSX remain scoped.
- All-project management uses bounded pages, not a bulk read. PII stays in authorized scope, no persistent browser storage is introduced, and no cloud services or billing settings are changed. The new Operations aggregate route differs from the previous optional exact-scope cache; do not assume its server-cache savings.
- For browser Overview verification, first generate the explicitly synthetic fixture with `SITETALENT_OPS_TEST_MODE=memory python tests/make-synthetic-assessment.py --with-cross-site-cohort` in a credential-free checkout. Start a fresh memory-only test server for each browser suite. Use `tests/site-project-overview.py` for cross-site HTML/RSC/XLSX checks, `tests/site-all-projects-acceptance.py` for roster/transfers, and `tests/site-workspace-navigation.py` for navigation and optional mock screenshots. A production smoke check remains necessary for actual Firebase cursor/index behavior after merge.

## Optional bundle from the same R7 base
This release bundle includes the separately reviewed Passkey and version-checked roster cache candidates. Only exact project/category/transfer requests use the server cache; opt-in All projects pages use bounded database reads and local memory only. Mutations invalidate aggregate browser snapshots plus affected exact slices. Do not apply the older standalone patches again on top of the bundle. Auth/security review, actual device Passkey acceptance and Firebase read verification remain deployment gates.
