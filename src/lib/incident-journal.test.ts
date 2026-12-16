import { describe, expect, it, vi, afterEach } from "vitest";
import { classifyHttpIncident, createIncidentJournal, moduleForPath, INCIDENT_CAPACITY, INCIDENT_KINDS, type IncidentKind } from "./incident-journal";
import { MONITOR_OPERATIONS, type MonitorOperation } from "./performance-monitor";
import { beginMonitoringSession, endMonitoringSession, incidentSummary, measureModule, monitoredSupabaseFetch } from "./monitor-session";

afterEach(() => { endMonitoringSession(); vi.unstubAllGlobals(); });
describe("Fase 3.3 · registro seguro de incidencias", () => {
  it("agrupa por categoría y módulo, conservando frecuencia y fechas", () => {
    let time = 100;
    const journal = createIncidentJournal(() => time);
    const first = journal.begin("server-request", "module-inventario");
    expect(first("server")).toBe(true);
    expect(first("server")).toBe(false);
    time = 200;
    journal.begin("server-request", "module-inventario")("server");
    journal.begin("server-request", "module-panel")("server");
    expect(journal.summary()).toEqual([
      {source:"server-request",module:"module-panel",kind:"server",severity:"error",count:1,firstAt:200,lastAt:200},
      {source:"server-request",module:"module-inventario",kind:"server",severity:"error",count:2,firstAt:100,lastAt:200},
    ]);
  });
  it("limita el número de grupos y conserva los más recientes", () => {
    const journal = createIncidentJournal();
    for (const source of MONITOR_OPERATIONS) for (const kind of INCIDENT_KINDS) journal.begin(source)(kind);
    expect(journal.summary()).toHaveLength(INCIDENT_CAPACITY);
    expect(journal.summary()[0]).toMatchObject({source:"module-seriales",kind:"operation"});
    expect(journal.summary().some(x=>x.source==="startup")).toBe(false);
  });
  it("rechaza etiquetas arbitrarias y rutas con identificadores", () => {
    const journal = createIncidentJournal();
    expect(moduleForPath("/pedidos/cliente-privado")).toBe("module-pedido-detalle");
    expect(moduleForPath("/pedidos/historial/id-privado")).toBe("module-pedido-historico");
    expect(moduleForPath("/unknown/secret")).toBeNull();
    expect(journal.begin("secret" as MonitorOperation)("server")).toBe(false);
    expect(journal.begin("server-request","secret" as MonitorOperation)("server")).toBe(false);
    expect(journal.begin("server-request")("secret" as IncidentKind)).toBe(false);
    expect(journal.summary()).toEqual([]);
  });
  it("clasifica HTTP y diferencia avisos de errores", () => {
    expect([401,403,409,429,500,503,400].map(classifyHttpIncident)).toEqual(["access","access","conflict","rate-limit","server","server","http"]);
    const journal=createIncidentJournal();
    journal.begin("connection")("offline");
    expect(journal.summary()[0]?.severity).toBe("warning");
  });
  it("limpia registros e invalida incidencias que terminan tarde", () => {
    const journal=createIncidentJournal();
    const old=journal.begin("server-write");
    journal.begin("connection")("network");
    journal.reset();
    expect(old("operation")).toBe(false);
    expect(journal.summary()).toEqual([]);
  });
  it("registra fallos de red y HTTP sin copiar mensajes ni repetir solicitudes", async () => {
    beginMonitoringSession();
    const fetchMock=vi.fn().mockResolvedValueOnce(new Response("token-secreto",{status:503})).mockRejectedValueOnce(new Error("serial-privado"));
    vi.stubGlobal("fetch",fetchMock);
    await monitoredSupabaseFetch("https://example.test/private");
    await expect(monitoredSupabaseFetch("https://example.test/private")).rejects.toThrow("serial-privado");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(incidentSummary().map(x=>x.kind)).toEqual(["network","server"]);
    expect(JSON.stringify(incidentSummary())).not.toMatch(/token-secreto|serial-privado|example.test/);
  });
  it("no registra cancelaciones ni solicitudes de una sesión anterior", async () => {
    beginMonitoringSession();
    const controller = new AbortController(); controller.abort();
    vi.stubGlobal("fetch",vi.fn().mockRejectedValue(new Error("cancelled")));
    await expect(monitoredSupabaseFetch("https://example.test",{signal:controller.signal})).rejects.toThrow();
    expect(incidentSummary()).toEqual([]);
    let resolve!: (response:Response)=>void;
    vi.stubGlobal("fetch",vi.fn(()=>new Promise<Response>(r=>{resolve=r;})));
    const pending=monitoredSupabaseFetch("https://example.test");
    beginMonitoringSession();
    resolve(new Response("error",{status:503}));
    await pending;
    expect(incidentSummary()).toEqual([]);
  });
  it("registra el módulo fallido sin persistir el error original", async () => {
    beginMonitoringSession();
    const error=new Error("private message");
    await expect(measureModule("module-panel",()=>Promise.reject(error))).rejects.toBe(error);
    expect(incidentSummary()).toMatchObject([{source:"module-panel",module:"module-panel",kind:"module",count:1}]);
    endMonitoringSession();
    expect(incidentSummary()).toEqual([]);
  });
});
