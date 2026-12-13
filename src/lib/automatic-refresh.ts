/** Limit automatic full snapshots, never explicit/manual or reconnect recovery. */
export type AutomaticRefreshReason = "foreground" | "fallback";

export const shouldAutoRefresh = (
  reason: AutomaticRefreshReason,
  now: number,
  lastAttempt: number | null,
  failures: number,
): boolean => {
  if (lastAttempt === null || now < lastAttempt) return true;
  // A pair of focus/visibility events should not download the same snapshot twice.
  const normalDelay = reason === "foreground" ? 15_000 : 120_000;
  // Avoid repeatedly downloading partial snapshots while the backend is unavailable.
  const failureDelay = failures > 0 ? Math.min(300_000, 30_000 * 2 ** Math.min(failures - 1, 4)) : 0;
  return now - lastAttempt >= Math.max(normalDelay, failureDelay);
};
