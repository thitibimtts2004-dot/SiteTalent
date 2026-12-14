# SiteTalent R3 acceptance

Baseline: live R2 `bd94cef5b996c6c892cc5a5f273c61b849bf39d5`. Do not treat local acceptance as a rollout.

| Area | Pass criteria |
| --- | --- |
| Idle sign-out | A protected request fails at the inactivity deadline. The signed-out login page presents an accessible acknowledgement dialog. Clicking or keyboard-activating OK dismisses it without renewing the expired session. Reload does not repeat the dismissed dialogue. |
| Excel intake | Both company and contractor workbook panels show the category-specific template beside an accessible, styled file picker. Filename and limits are visible; replacing the file clears the old preview. Legacy assessment import does not show Excel controls. Preview/add-only and validation still apply. |
| Skill data | Explicit 0 is assessed and means unable to perform. Blank/null is pending and is not counted as assessed. The dashboard, history, roster and export distinguish the states, and a numeric 0 stays numeric in Excel. Future raw-workbook decoding preserves blanks; old stored scores are not rewritten. |
| Transfer regression | Add masked/synthetic contractor material to A, show pending source outbound and destination incoming, accept at B once, and verify the source is no longer listed and original ratings remain at B. |

Do not infer that a historical stored zero represented an explicit zero: previously normalized source files could have converted blanks. Reconcile against the original workbook before migrating historical scores for operational use. For software QA use only a synthetic database. Do not run the old import CLI with production credentials; no real project activation or data migration is required to deploy the UI.
