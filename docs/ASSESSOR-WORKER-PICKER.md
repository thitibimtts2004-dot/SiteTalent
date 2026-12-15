# Assessor workforce picker

The score/photo proposal page keeps public exact-code submissions available without a new credential. An unauthenticated visitor sees a sign-in route for site-scoped worker search, not a public directory. Employee code is not authentication. Do not expose names, photos, affiliation, project rosters or the existence of a worker to an unverified caller. Do not widen the portrait or search endpoints to serve guest users.

After signing in with an authorized project assignment, open /assess and choose **ค้นหาแรงงาน** beside the subject code. Filter by active authorized site, company/contractor category, company affiliation and partial name or code. A result card shows the worker identity, position, affiliation and project, plus a lazy-loaded approved portrait when permitted or an icon. Choosing a card fills the subject code and carries the exact subject identity, even if a code is reused across categories. The proposal still requires reviewer decisions as before. It does not edit the roster.

Before release, verify a desktop and mobile search, selection from the result card, keyboard close and focus return, empty results, wrong-project and guest requests, and the original guest form.
For no-account searches, require a separate decision and an authenticated, expiring, project-scoped access design; the public /assess path deliberately stays write-only.
