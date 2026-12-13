/** Limit automatic full snapshots, never explicit/manual or reconnect recovery. */
export type AutomaticRefreshReason = "foreground" | "focus" | "fallback";

export const shouldAutoRefresh = (
  reason: AutomaticRefreshReason,
  now: number,
  lastAttempt: number | null,
  failures: number,
  realtimeHealthy = false,
): boolean => {
  if (lastAttempt === null || now < lastAttempt) return true;
  // A focus-only event while the page is visible and Realtime is healthy is
  // not a reason to fetch the entire database again after just 15 seconds.
  // Actual visibility returns and unhealthy connections keep their old policy.
  const healthyFocus = reason === "focus" && realtimeHealthy && failures === 0;
  const normalDelay = reason === "fallback" || healthyFocus ? 120_000 : 15_000;
  // Avoid repeatedly downloading partial snapshots while the backend is unavailable.
  const failureDelay = failures > 0 ? Math.min(300_000, 30_000 * 2 ** Math.min(failures - 1, 4)) : 0;
  return now - lastAttempt >= Math.max(normalDelay, failureDelay);
};
