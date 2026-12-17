import { createPerformanceMonitor, type MonitorOperation, type MonitorOutcome } from "./performance-monitor";
import { assessOfficialUsage, createEgressMonitor, declaredResponseBytes, type UsageReading } from "./egress-monitor";
import { createSyncMonitor, type SyncKind, type SyncResult, type RealtimeState } from "./sync-monitor";
import { classifyHttpIncident, createIncidentJournal, moduleForPath, type IncidentKind } from "./incident-journal";

import { createStartupDiagnostics, type StartupRecorder } from "./startup-diagnostics";

/** Only memory for the active authenticated session in this browser tab. */
const monitor = createPerformanceMonitor();
const startup = createStartupDiagnostics();
const incidents = createIncidentJournal();
const sync = createSyncMonitor();
const egress = createEgressMonitor();
let active = false;
// This version identifies a local monitoring lifetime, never an account.
let sessionVersion = 0;
const sessionListeners = new Set<() => void>();
export const monitoringSessionVersion = () => sessionVersion;
export const subscribeMonitoringSession = (listener: () => void) => {
  sessionListeners.add(listener);
  return () => { sessionListeners.delete(listener); };
};
const notifySessionChange = () => {
  sessionVersion += 1;
  for (const listener of sessionListeners) {
    try { listener(); } catch { /* Diagnostics cannot interrupt authentication. */ }
  }
};
let officialReading: UsageReading | null = null;
export const beginMonitoringSession = () => { monitor.reset(); startup.reset(); incidents.reset(); sync.reset(); egress.reset(); officialReading = null; active = true; notifySessionChange(); };
export const endMonitoringSession = () => { active = false; monitor.reset(); startup.reset(); incidents.reset(); sync.reset(); egress.reset(); officialReading = null; notifySessionChange(); };
export const monitoringSummary = () => monitor.summary();
export const incidentSummary = () => incidents.summary();
export const synchronizationSummary = () => sync.summary();
export const egressSummary = () => egress.summary();

/** Manual provider reading; kept only in the active session, never persisted. */
export const setOfficialUsageReading = (reading: UsageReading): boolean => {
  if (!active || assessOfficialUsage(reading).status !== "current") return false;
  officialReading = { ...reading };
  return true;
};
export const clearOfficialUsageReading = () => { officialReading = null; };
export const monitoringSnapshot = (now = Date.now()) => ({
  capturedAt: now,
  performance: monitoringSummary(),
  startup: startup.summary(),
  incidents: incidentSummary(),
  synchronization: synchronizationSummary(),
  egress: egressSummary(),
  usage: assessOfficialUsage(officialReading, now),
});
export const observeConnection = (online: boolean) => { if(active) sync.connection(online); };
export const observeRealtime = (state: RealtimeState) => { if(active) sync.channel(state); };
export const observeSyncPending = (pending: boolean) => { if(active) sync.setPending(pending); };
export const observeReceiptPending = (pending: boolean | null) => { if(active) sync.setReceipt(pending); };
export const startSyncMeasurement = (kind: SyncKind) => {
  if(!active) return (_result: SyncResult) => false;
  const finish = sync.begin(kind);
  const metric = startMeasurement(kind === "inventory" ? "synchronization" : kind === "save" ? "server-write" : "recovery");
  return (result: SyncResult) => {
    if(!finish(result)) return false;
    metric(result === "deferred" ? "cancelled" : result);
    return true;
  };
};
const currentModule = () => {
  try { return typeof window === "undefined" ? null : moduleForPath(window.location.pathname); }
  catch { return null; }
};
export const startIncident = (source: MonitorOperation, module: MonitorOperation | null = currentModule()) =>
  active ? incidents.begin(source, module) : (_kind: IncidentKind) => false;
export const startupStageRecorder = (): StartupRecorder => active ? startup.recorder() : () => () => false;
export const startMeasurement = (operation: MonitorOperation) =>
  active ? monitor.begin(operation) : (_outcome: MonitorOutcome) => false;

/** Metadata failures must never alter a successful response or the original rejection. */
const safelyObserve = (observe: () => void) => { try { observe(); } catch { /* Telemetry is best-effort. */ } };

/** Issues exactly the existing request. Never consumes the body or retains request data. */
export const monitoredSupabaseFetch: typeof fetch = async (input, init) => {
  let finish: (outcome: MonitorOutcome) => boolean = () => false;
  let incident: (kind: IncidentKind) => boolean = () => false;
  let recordEgress: (bytes: number | null) => boolean = () => false;
  safelyObserve(() => {
    finish = startMeasurement("server-request");
    incident = startIncident("server-request");
    if (active) recordEgress = egress.begin(currentModule());
  });

  let response: Response;
  try {
    response = await globalThis.fetch(input, init);
  } catch (error) {
    safelyObserve(() => { recordEgress(null); });
    safelyObserve(() => {
      const signal = init?.signal ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : undefined);
      const cancelled = signal?.aborted || (error instanceof Error && error.name === "AbortError");
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      finish(cancelled ? "cancelled" : offline ? "offline" : "error");
      if (!cancelled) incident(offline ? "offline" : "network");
    });
    throw error;
  }

  let bytes: number | null = null;
  safelyObserve(() => {
    const method = init?.method ?? (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET");
    bytes = declaredResponseBytes(response, method);
  });
  safelyObserve(() => { recordEgress(bytes); });
  safelyObserve(() => {
    finish(response.ok ? "success" : "error");
    if (!response.ok) incident(classifyHttpIncident(response.status));
  });
  return response;
};

/** Measure the existing lazy import, retaining its original result and rejection. */
export async function measureModule<T>(operation: MonitorOperation, load: () => Promise<T>): Promise<T> {
  const finish = startMeasurement(operation);
  const incident = startIncident(operation, operation);
  try {
    const result = await load();
    finish("success");
    return result;
  } catch (error) {
    finish("error");
    incident("module");
    throw error;
  }
}
