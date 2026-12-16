import { afterEach, describe, expect, it, vi } from "vitest";
import { beginMonitoringSession, endMonitoringSession, measureModule, monitoredSupabaseFetch, monitoringSummary, startMeasurement } from "./monitor-session";

const sample = (operation: string) => monitoringSummary().find(s => s.operation === operation);
afterEach(() => {
  endMonitoringSession();
  vi.unstubAllGlobals();
});

describe("Fase 3.2 · instrumentación de sesión", () => {
  it("devuelve la respuesta original y realiza exactamente una solicitud", async () => {
    beginMonitoringSession();
    const response = new Response("payload");
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal("fetch", fetchMock);
    const init = { method: "POST", body: "business-data" };
    expect(await monitoredSupabaseFetch("https://example.test/rpc", init)).toBe(response);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("https://example.test/rpc", init);
    expect(sample("server-request")).toMatchObject({ count: 1, success: 1, errors: 0 });
    expect(JSON.stringify(monitoringSummary())).not.toContain("business-data");
  });

  it("clasifica una respuesta HTTP fallida sin alterarla", async () => {
    beginMonitoringSession();
    const response = new Response("error", { status: 503 });
    const fetchMock = vi.fn(async () => response);
    vi.stubGlobal("fetch", fetchMock);
    expect(await monitoredSupabaseFetch("https://example.test")).toBe(response);
    expect(sample("server-request")).toMatchObject({ count: 1, success: 0, errors: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("conserva el rechazo y distingue cancelación", async () => {
    beginMonitoringSession();
    const controller = new AbortController();
    controller.abort();
    const error = new Error("cancelled");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    await expect(monitoredSupabaseFetch("https://example.test", { signal: controller.signal })).rejects.toBe(error);
    expect(sample("server-request")).toMatchObject({ count: 1, cancelled: 1, errors: 0 });
  });

  it("no registra tráfico antes del inicio ni después de cerrar sesión", async () => {
    endMonitoringSession();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("ok")));
    await monitoredSupabaseFetch("https://example.test");
    expect(sample("server-request")?.count).toBe(0);
    beginMonitoringSession();
    await monitoredSupabaseFetch("https://example.test");
    expect(sample("server-request")?.count).toBe(1);
    endMonitoringSession();
    await monitoredSupabaseFetch("https://example.test");
    expect(sample("server-request")?.count).toBe(0);
  });

  it("descarta solicitudes antiguas que terminan en una sesión nueva", async () => {
    beginMonitoringSession();
    let resolve!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => { resolve = r; })));
    const pending = monitoredSupabaseFetch("https://example.test");
    endMonitoringSession();
    beginMonitoringSession();
    resolve(new Response("ok"));
    await pending;
    expect(sample("server-request")?.count).toBe(0);
  });

  it("mide módulos por categoría sin cambiar resultados ni reintentar importaciones", async () => {
    beginMonitoringSession();
    const page = { default: () => null };
    const load = vi.fn(async () => page);
    expect(await measureModule("module-panel", load)).toBe(page);
    expect(load).toHaveBeenCalledTimes(1);
    const error = new Error("chunk");
    const fail = vi.fn().mockRejectedValue(error);
    await expect(measureModule("module-inventario", fail)).rejects.toBe(error);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(sample("module-panel")).toMatchObject({ count: 1, success: 1 });
    expect(sample("module-inventario")).toMatchObject({ count: 1, errors: 1 });
  });

  it("invalida mediciones pendientes de arranque al cambiar de sesión", () => {
    beginMonitoringSession();
    const finish = startMeasurement("startup");
    beginMonitoringSession();
    expect(finish("success")).toBe(false);
    expect(sample("startup")?.count).toBe(0);
    const current = startMeasurement("startup");
    expect(current("success")).toBe(true);
    expect(current("success")).toBe(false);
    expect(sample("startup")).toMatchObject({ count: 1, success: 1 });
  });
});
