import { createPerformanceMonitor, type MonitorOperation, type MonitorOutcome } from "./performance-monitor";
import { classifyHttpIncident, createIncidentJournal, moduleForPath, type IncidentKind } from "./incident-journal";

/** Only memory for the active authenticated session in this browser tab. */
const monitor = createPerformanceMonitor();
const incidents = createIncidentJournal();
let active = false;
export const beginMonitoringSession = () => { monitor.reset(); incidents.reset(); active = true; };
export const endMonitoringSession = () => { active = false; monitor.reset(); incidents.reset(); };
export const monitoringSummary = () => monitor.summary();
export const incidentSummary = () => incidents.summary();
const currentModule = () => typeof window === "undefined" ? null : moduleForPath(window.location.pathname);
export const startIncident = (source: MonitorOperation, module: MonitorOperation | null = currentModule()) =>
  active ? incidents.begin(source, module) : (_kind: IncidentKind) => false;
export const startMeasurement = (operation: MonitorOperation) =>
  active ? monitor.begin(operation) : (_outcome: MonitorOutcome) => false;

/** Wrap the existing request without inspecting payloads, URLs, headers or bodies. */
export const monitoredSupabaseFetch: typeof fetch = async (input, init) => {
  const finish = startMeasurement("server-request");
  const incident = startIncident("server-request");
  try {
    const response = await globalThis.fetch(input, init);
    finish(response.ok ? "success" : "error");
    if (!response.ok) incident(classifyHttpIncident(response.status));
    return response;
  } catch (error) {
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
