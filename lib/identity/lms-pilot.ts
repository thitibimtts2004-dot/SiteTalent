/** The pilot proves one LMS sign-in without replacing a SiteTalent session. */
export function readLmsPilot(now = Date.now(), env = process.env) {
  const uid = env.SITETALENT_LMS_PILOT_UID ?? "";
  const username = env.SITETALENT_LMS_PILOT_USERNAME ?? "";
  const deadline = env.SITETALENT_LMS_PILOT_UNTIL ?? "";
  const expires = Date.parse(deadline);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !/^[a-z0-9._-]{3,40}$/.test(username) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(deadline) ||
      !Number.isSafeInteger(expires) || expires<=now || expires-now>24*60*60_000 ||
      !(env.SITETALENT_LMS_OWNER_UIDS??"").split(",").map(s=>s.trim()).includes(uid)) return null;
  return {uid,username,expires};
}
