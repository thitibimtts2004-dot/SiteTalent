# Session inactivity policy

- A protected page or API read requires a current account, a matching auth version,
  an unexpired absolute session, and an accepted user interaction less than five
  minutes ago. Reads and prefetching never keep a session alive. The previous
  12-hour absolute maximum remains in effect.
- After deploying this change, users with pre-release sessions log in once again.
  Older records have no provable activity timestamp and are rejected. Existing
  accounts, passwords, permissions and site assignments are unchanged.
- The browser observes trusted taps, clicks, keyboard input and wheel events when
  the page is visible. Such events coalesce into same-origin activity requests.
  There are no periodic requests when idle; at most one final pending touch may
  flush. A server transaction permits at most one activity write per session
  per 30 seconds, including across tabs. The timestamp is bounded by server time;
  expired, revoked and disabled sessions cannot be revived.
- Browser tabs in the same origin may share non-secret activity timing metadata
  for the same session. This is a responsiveness hint only: all access decisions
  are made on the server. No bearer token is exposed to scripts or browser storage.
- On expiration, the browser replaces the page with login and an acknowledgement dialog. Choosing OK
  dismisses the dialog without restoring the expired session, and the notice
  does not repeat on refresh after acknowledgement. Focus,
  tab visibility and history restoration also trigger a local deadline check.
  A timer in a suspended tab can wait until it wakes, but protected requests to
  the server always fail after expiry. If the tab goes offline or is suspended
  before its last coalesced activity is accepted, the server times out using
  the previous successful timestamp rather than extending speculatively.
- Reproduce deterministic server checks in a no-credential checkout:
  `node --import tsx lib/identity/idle.test.ts`. It uses an in-memory store and no
  Firestore or hosting APIs.
