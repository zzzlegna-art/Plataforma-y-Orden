import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginMonitoringSession, endMonitoringSession, monitoredSupabaseFetch, monitoringSnapshot,
  monitoringSessionVersion, observeConnection, setOfficialUsageReading, startIncident, startMeasurement,
  startSyncMeasurement, subscribeMonitoringSession,
} from "./monitor-session";
import { MONITOR_CAPACITY, MONITOR_OPERATIONS } from "./performance-monitor";
import { INCIDENT_CAPACITY, INCIDENT_KINDS } from "./incident-journal";

beforeEach(beginMonitoringSession);
afterEach(() => { endMonitoringSession(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("Fase 3.7 · aislamiento y seguridad del monitoreo", () => {
  it("respeta exactamente la petición original y no lee, clona ni retiene información privada", async () => {
    const secret = "PRIVATE_TEST_SENTINEL_709";
    const response = new Response(secret, { headers: { "content-length": "25", "x-private": secret } });
    const clone = vi.spyOn(response, "clone");
    const text = vi.spyOn(response, "text");
    const json = vi.spyOn(response, "json");
    const blob = vi.spyOn(response, "blob");
    const arrayBuffer = vi.spyOn(response, "arrayBuffer");
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("window", { location: { pathname: "/inventario/" + secret } });
    const url = "https://example.invalid/" + secret + "?id=" + secret;
    const init = { method: "POST", body: secret, headers: { Authorization: secret } };
    expect(await monitoredSupabaseFetch(url, init)).toBe(response);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(url, init);
    for (const spy of [clone, text, json, blob, arrayBuffer]) expect(spy).not.toHaveBeenCalled();
    expect(response.bodyUsed).toBe(false);
    expect(JSON.stringify(monitoringSnapshot())).not.toContain(secret);
    expect(monitoringSnapshot().egress.byModule).toEqual([{
      module: "module-producto-detalle", requests: 1, declaredBytes: 25, knownResponses: 1, unknownResponses: 0,
    }]);
  });
  it("devuelve la respuesta intacta aunque fallen los metadatos y registra tamaño desconocido", async () => {
    const response = new Response("ok");
    Object.defineProperty(response, "headers", { get() { throw new Error("metadata unavailable"); } });
    Object.defineProperty(response, "ok", { get() { throw new Error("metadata unavailable"); } });
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal("fetch", fetchMock);
    expect(await monitoredSupabaseFetch("https://example.invalid")).toBe(response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(monitoringSnapshot().egress).toMatchObject({ requests: 1, knownResponses: 0, unknownResponses: 1 });
  });
  it("conserva el error original y no reintenta una petición rechazada", async () => {
    const original = new Error("PRIVATE_FAILURE_SENTINEL");
    const fetchMock = vi.fn().mockRejectedValue(original);
    vi.stubGlobal("fetch", fetchMock);
    await expect(monitoredSupabaseFetch("https://example.invalid")).rejects.toBe(original);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(monitoringSnapshot().egress).toMatchObject({ requests: 1, unknownResponses: 1 });
    expect(JSON.stringify(monitoringSnapshot())).not.toContain(original.message);
  });
  it("aísla las mediciones, incidencias y rechazos tardíos de una cuenta anterior", async () => {
    let reject!: (error: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_, r) => { reject = r; })));
    const old = monitoredSupabaseFetch("https://example.invalid");
    const oldResult = expect(old).rejects.toThrow("late");
    const metric = startMeasurement("startup");
    const sync = startSyncMeasurement("save");
    const incident = startIncident("server-write");
    observeConnection(false);
    const now = Date.now();
    expect(setOfficialUsageReading({uncachedBytes:4e9,cachedBytes:null,periodStart:now-1,periodEnd:now+86400000,observedAt:now})).toBe(true);
    endMonitoringSession();
    beginMonitoringSession();
    expect(metric("success")).toBe(false);
    expect(sync("error")).toBe(false);
    expect(incident("operation")).toBe(false);
    reject(new Error("late")); await oldResult;
    const state = monitoringSnapshot();
    expect(state.performance.every(s => s.count === 0)).toBe(true);
    expect(state.incidents).toEqual([]);
    expect(state.synchronization).toMatchObject({ online: null, saving: 0, save: { errors: 0 } });
    expect(state.egress.requests).toBe(0);
    expect(state.usage.status).toBe("unknown");
  });
  it("limita memoria incluso con tráfico sostenido y mantiene los contadores", async () => {
    const response = new Response(null, {status:204});
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal("fetch", fetchMock);
    for (let i=0; i<600; i++) await monitoredSupabaseFetch("https://example.invalid");
    for (const operation of MONITOR_OPERATIONS) for (const kind of INCIDENT_KINDS) startIncident(operation,null)(kind);
    const state = monitoringSnapshot();
    expect(fetchMock).toHaveBeenCalledTimes(600);
    expect(state.performance.reduce((total,item)=>total+item.count,0)).toBe(MONITOR_CAPACITY);
    expect(state.incidents).toHaveLength(INCIDENT_CAPACITY);
    expect(state.egress).toMatchObject({requests:600,knownResponses:600,declaredBytes:0});
  });
  it("rechaza lecturas con fechas no representables sin comprometer la interfaz", () => {
    const now = Date.now();
    expect(setOfficialUsageReading({uncachedBytes:0,cachedBytes:null,periodStart:now-1,periodEnd:Number.MAX_SAFE_INTEGER,observedAt:now})).toBe(false);
    expect(monitoringSnapshot().usage.status).toBe("unknown");
  });
  it("notifica el cambio de sesión sin filtrar identidad ni interrumpir Auth si falla un suscriptor", () => {
    const previous = monitoringSessionVersion();
    const listener = vi.fn(() => { throw new Error("listener failure"); });
    const remove = subscribeMonitoringSession(listener);
    expect(() => endMonitoringSession()).not.toThrow();
    expect(() => beginMonitoringSession()).not.toThrow();
    expect(monitoringSessionVersion()).toBe(previous + 2);
    expect(listener).toHaveBeenCalledTimes(2);
    remove();
    endMonitoringSession();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
