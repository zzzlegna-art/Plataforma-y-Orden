import { createPerformanceMonitor, type MonitorOperation, type MonitorOutcome } from "./performance-monitor";
import { createEgressMonitor, declaredResponseBytes } from "./egress-monitor";
import { createSyncMonitor, type SyncKind, type SyncResult, type RealtimeState } from "./sync-monitor";
import { classifyHttpIncident, createIncidentJournal, moduleForPath, type IncidentKind } from "./incident-journal";

/** Only memory for the active authenticated session in this browser tab. */
const monitor = createPerformanceMonitor();
const incidents = createIncidentJournal();
const sync = createSyncMonitor();
const egress = createEgressMonitor();
let active = false;
export const beginMonitoringSession = () => { monitor.reset(); incidents.reset(); sync.reset(); egress.reset(); active = true; };
export const endMonitoringSession = () => { active = false; monitor.reset(); incidents.reset(); sync.reset(); egress.reset(); };
export const monitoringSummary = () => monitor.summary();
export const incidentSummary = () => incidents.summary();
export const synchronizationSummary = () => sync.summary();
export const egressSummary = () => egress.summary();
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
const currentModule = () => typeof window === "undefined" ? null : moduleForPath(window.location.pathname);
export const startIncident = (source: MonitorOperation, module: MonitorOperation | null = currentModule()) =>
  active ? incidents.begin(source, module) : (_kind: IncidentKind) => false;
export const startMeasurement = (operation: MonitorOperation) =>
  active ? monitor.begin(operation) : (_outcome: MonitorOutcome) => false;

/** Wrap the existing request without inspecting payloads, URLs, headers or bodies. */
export const monitoredSupabaseFetch: typeof fetch = async (input, init) => {
  const finish = startMeasurement("server-request");
  const incident = startIncident("server-request");
  const recordEgress = active ? egress.begin(currentModule()) : (_bytes: number | null) => false;
  try {
    const response = await globalThis.fetch(input, init);
    // Only inspect headers already received; never consume or clone the response body.
    const method = init?.method ?? (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET");
    recordEgress(declaredResponseBytes(response, method));
    finish(response.ok ? "success" : "error");
    if (!response.ok) incident(classifyHttpIncident(response.status));
    return response;
  } catch (error) {
    recordEgress(null);
    const signal = init?.signal ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : undefined);
    const cancelled = signal?.aborted || (error instanceof Error && error.name === "AbortError");
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    finish(cancelled ? "cancelled" : offline ? "offline" : "error");
    if (!cancelled) incident(offline ? "offline" : "network");
    throw error;
  }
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
