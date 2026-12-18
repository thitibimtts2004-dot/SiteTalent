# LMS company workforce roster cutover

This change gives the SiteTalent Company tab a read-only view of the native LMS daily labor registry. It does not copy an employee into SiteTalent. The LMS record ID and canonical project ID are authoritative. Existing SiteTalent contractor, assessment and transfer history are not migrated or deleted by this change.

Workers assigned to an active project inside the current LMS managed scope can appear. The default view hides inactive records; the checkbox includes them. Unassigned workers and closed projects are not part of the scoped view. The total on the native LMS screen therefore need not match the SiteTalent total. The API does not expose wages, attendance, login fields, contacts or dates of birth.

Use the existing LMS DC editor to add/update workers. This release does not route SiteTalent assessments, portraits, or transfer writes for these LMS-backed rows; those require separate integration and validation before enabling their controls.

## Acceptance / release order
1. Deploy the LMS endpoint before SiteTalent. No changes to Firebase rules, hosting plan, or collection contents are required.
2. Run the LMS server suite and SiteTalent build plus company roster tests. Use synthetic data for negative authorization and any mutations.
3. In the live website, compare one permitted project's visible employee codes against the native LMS DC filter; then verify a restricted account cannot see another project's roster. Verify a mapped original project, a project added after cutover, and that the Contractor tab is unchanged.
4. Test empty/inactive states and refresh. Denied or unavailable responses must fail closed, never fall back to SiteTalent's local company list in master mode.
