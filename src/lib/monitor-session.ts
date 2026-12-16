import { createPerformanceMonitor, type MonitorOperation, type MonitorOutcome } from "./performance-monitor";

/** Only memory for the active authenticated session in this browser tab. */
const monitor = createPerformanceMonitor();
let active = false;
export const beginMonitoringSession = () => { monitor.reset(); active = true; };
export const endMonitoringSession = () => { active = false; monitor.reset(); };
export const monitoringSummary = () => monitor.summary();
export const startMeasurement = (operation: MonitorOperation) =>
  active ? monitor.begin(operation) : (_outcome: MonitorOutcome) => false;

/** Wrap the existing request without inspecting payloads, URLs, headers or bodies. */
export const monitoredSupabaseFetch: typeof fetch = async (input, init) => {
  const finish = startMeasurement("server-request");
  try {
    const response = await globalThis.fetch(input, init);
    finish(response.ok ? "success" : "error");
    return response;
  } catch (error) {
    const signal = init?.signal ?? (typeof Request !== "undefined" && input instanceof Request ? input.signal : undefined);
    finish(signal?.aborted || (error instanceof Error && error.name === "AbortError")
      ? "cancelled" : typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error");
    throw error;
  }
};

/** Measure the existing lazy import, retaining its original result and rejection. */
export async function measureModule<T>(operation: MonitorOperation, load: () => Promise<T>): Promise<T> {
  const finish = startMeasurement(operation);
  try {
    const result = await load();
    finish("success");
    return result;
  } catch (error) {
    finish("error");
    throw error;
  }
}
