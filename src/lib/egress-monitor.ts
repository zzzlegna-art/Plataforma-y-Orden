import { MONITOR_OPERATIONS, type MonitorOperation } from "./performance-monitor";

/** Decimal GB, matching the project budget. Not a provider-side quota. */
export const EGRESS_TARGET_BYTES = 3_000_000_000;
export const EGRESS_LIMIT_BYTES = 5_000_000_000;
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const safeBytes = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const safeTimestamp = (value: unknown): value is number => safeBytes(value) && value <= 8_640_000_000_000_000;
const add = (a: number, b: number) => Math.min(Number.MAX_SAFE_INTEGER, a + b);

export type UsageLevel = "within-target" | "warning" | "high" | "critical" | "limit";
export function usageLevel(bytes: number): UsageLevel | null {
  if (!safeBytes(bytes)) return null;
  if (bytes >= EGRESS_LIMIT_BYTES) return "limit";
  if (bytes >= 4_500_000_000) return "critical";
  if (bytes >= 4_000_000_000) return "high";
  if (bytes >= EGRESS_TARGET_BYTES) return "warning";
  return "within-target";
}

/** Explicit manually supplied reading of uncached egress from the provider.
 * Never derive this number from browser requests. Never treats missing as zero.
 * Scope is the organization and its current billing period.
 */
export type UsageReading = Readonly<{
  uncachedBytes: number;
  cachedBytes: number | null;
  periodStart: number;
  periodEnd: number;
  observedAt: number;
}>;
export function assessOfficialUsage(reading: UsageReading | null, now = Date.now()) {
  const missing = { status: "unknown" as const, level: null, usedBytes: null, remainingBytes: null, percent: null, reading: null };
  if (!reading || !safeTimestamp(now) || !safeBytes(reading.uncachedBytes) ||
      (reading.cachedBytes !== null && !safeBytes(reading.cachedBytes)) ||
      !safeTimestamp(reading.periodStart) || !safeTimestamp(reading.periodEnd) || !safeTimestamp(reading.observedAt) ||
      reading.periodStart >= reading.periodEnd || reading.observedAt < reading.periodStart ||
      reading.observedAt >= reading.periodEnd || reading.observedAt > now) return missing;
  const status = now >= reading.periodEnd ? "expired" as const :
    now - reading.observedAt > STALE_AFTER_MS ? "stale" as const : "current" as const;
  return {
    status, level: status === "current" ? usageLevel(reading.uncachedBytes) : null,
    usedBytes: reading.uncachedBytes,
    remainingBytes: status === "current" ? Math.max(0, EGRESS_LIMIT_BYTES - reading.uncachedBytes) : null,
    percent: status === "current" ? reading.uncachedBytes / EGRESS_LIMIT_BYTES * 100 : null,
    reading: { ...reading },
  };
}

/** Content-Length is an optional declaration, not bytes billed or received.
 * No response cloning, body reads, performance observers or network calls.
 */
export function declaredResponseBytes(response: Response, method: string): number | null {
  if (method.toUpperCase() === "HEAD" || [204,205,304].includes(response.status)) return 0;
  try {
    const raw = response.headers.get("content-length");
    if (raw === null || !/^\d+$/.test(raw)) return null;
    const bytes = Number(raw);
    return safeBytes(bytes) ? bytes : null;
  } catch { return null; }
}

type Bucket = { requests: number; declaredBytes: number; knownResponses: number; unknownResponses: number };
const empty = (): Bucket => ({ requests:0, declaredBytes:0, knownResponses:0, unknownResponses:0 });
const modules = new Set<MonitorOperation>(MONITOR_OPERATIONS.filter(op => op.startsWith("module-") && op !== "module-load"));
export function createEgressMonitor() {
  let generation = 0;
  let total = empty();
  let groups = new Map<MonitorOperation | null, Bucket>();
  const addSample = (bucket: Bucket, bytes: number | null) => {
    bucket.requests = add(bucket.requests, 1);
    if (bytes === null) bucket.unknownResponses = add(bucket.unknownResponses,1);
    else { bucket.knownResponses = add(bucket.knownResponses,1); bucket.declaredBytes = add(bucket.declaredBytes,bytes); }
  };
  const begin = (module: MonitorOperation | null) => {
    const current = generation;
    const key = module !== null && modules.has(module) ? module : null;
    let done = false;
    return (bytes: number | null): boolean => {
      if (done || current !== generation) return false;
      done = true;
      const valid = safeBytes(bytes) ? bytes : null;
      const bucket = groups.get(key) ?? empty();
      addSample(total, valid);
      addSample(bucket, valid);
      groups.set(key, bucket);
      return true;
    };
  };
  return {
    begin,
    reset: () => { generation++; total = empty(); groups = new Map(); },
    summary: () => ({
      source: "http-content-length" as const,
      scope: "current-tab-session" as const,
      ...total,
      coveragePercent: total.requests ? total.knownResponses / total.requests * 100 : null,
      byModule: Array.from(groups, ([module, bucket]) => ({ module, ...bucket })).sort((a,b) => b.declaredBytes-a.declaredBytes),
    }),
  };
}
