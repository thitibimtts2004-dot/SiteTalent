# SiteTalent R2 acceptance

Baseline: production release `9e0d536b351b0fd2ceb79bc5dab69e75769b52cd`. This document applies to the proposed revision, not a production rollout.

## Acceptance matrix

| Case | Procedure | Pass | Fail |
| --- | --- | --- | --- |
| R2-L01 Responsive sign-in | Open sign-in at 320/390/768/1024/1440 px; tab to the fields and submit button; sign in as a test site administrator. | No page overflow; form is usable with keyboard and touch; users see the same authenticated site workspace. | Hidden/clipped controls, broken focus order, blank notice, or login no longer works. |
| R2-L02 Sign-out after inactivity | Use the defined browser and server idle tests, including a focused tab and a previously open protected page/API. | Five minutes of inactivity expires the session; unauthenticated API calls remain denied; interaction before the deadline can keep the session active. | An expired session accesses private data or idle users generate polling reads. |
| R2-W01 Workforce tabs | Switch between company and contractor rosters with touch and keyboard; open transfer work orders and return. | The two rosters are distinct, preserve role/site scope and selected catalogue, and work orders are separate. | Data are mixed, wrong site records appear, or a tab title is announced as a generic unlabelled control. |
| R2-C01 Avoid repeated fetches | Reopen a previously viewed tab in the same site during the fresh window, wait without interacting, then explicitly refresh. | Reopening fresh data does not fetch again, no background roster polling, manual refresh loads the current view. | Requests repeat on idle or repeatedly opening the same fresh view, or there is no way to update after another user changes a record. |
| R2-C02 Mutation and scope | Add and assess a synthetic worker, import a demo workbook, stage a transfer and have another site receive it. Refresh the source when checking other-user changes. | A local successful change invalidates cached roster data. The receiving site has one worker with the assessment history retained; the source reflects the transfer after refresh. Cached data do not cross session/site/kind/archive filters. | Old or cross-scope data overwrite the current view; a local change remains hidden; a transfer creates duplicate rows. |
| R2-Q01 Regression | Run the existing acceptance suite (registration/approval, roster, spreadsheet preview/apply, archive, assessment/history, authorised and duplicate transfer), builds and targeted R2 tests with an explicit synthetic environment. | The evidence identifies which routes were exercised in a real browser, which were tested via server requests/units, and which were not tested on a live rollout. | Fixture results are presented as evidence of production writes or user sign-off. |

## Release and data handling

- Use only synthetic accounts and records in engineering QA. Do not copy operational records into a fixture, demo video, or the public repository.
- Existing production rollups are historical; they are not new workforce roster records. Real project and administrator onboarding are separate from this release.
- Verify the merged commit and serving Firebase App Hosting revision before marking this revision live. Existing company deployment route only; no additional service, subscription, or hosting changes are part of the work.
- Do not run the legacy import command against the production database as a QA step. Ask the operator to refresh manually after an external roster change when immediate cross-user visibility is required.
