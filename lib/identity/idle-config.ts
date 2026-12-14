/** Public browser-safe timing policy; server remains the authority. */
export const SESSION_IDLE_MS = 5 * 60_000;
export const ACTIVITY_WRITE_MS = 30_000;
export const ACTIVITY_MAX_AGE_MS = 60_000;

export type IdleState = {
  activityId: string;
  idleExpiresAt: number;
  nextWriteAt: number;
  checkedAt: number;
};

export const IDLE_REASON = { param: "reason", value: "session-idle" } as const;
