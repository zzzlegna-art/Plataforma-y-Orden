import { afterEach, describe, expect, it, vi } from "vitest";
import { assessOfficialUsage, createEgressMonitor, declaredResponseBytes, usageLevel, type UsageReading } from "./egress-monitor";
import { beginMonitoringSession, endMonitoringSession, egressSummary, monitoredSupabaseFetch } from "./monitor-session";
afterEach(()=>{endMonitoringSession();vi.unstubAllGlobals();});
const day=86_400_000;
const reading:UsageReading={uncachedBytes:3_500_000_000,cachedBytes:700_000_000,periodStart:day,periodEnd:31*day,observedAt:10*day};
describe("Fase 3.5 · control de consumo",()=>{
  it("aplica límites decimales y niveles exactos",()=>{
    expect([0,2_999_999_999,3_000_000_000,4_000_000_000,4_500_000_000,5_000_000_000].map(usageLevel)).toEqual(["within-target","within-target","warning","high","critical","limit"]);
    expect(usageLevel(-1)).toBeNull();expect(usageLevel(NaN)).toBeNull();
  });
  it("mantiene egress oficial separado de caché y calcula margen",()=>{
    expect(assessOfficialUsage(reading,10*day)).toMatchObject({status:"current",level:"warning",usedBytes:3_500_000_000,remainingBytes:1_500_000_000,percent:70});
    expect(assessOfficialUsage({...reading,uncachedBytes:6_000_000_000},10*day)).toMatchObject({level:"limit",remainingBytes:0});
  });
  it("no presenta consumo desconocido, antiguo o vencido como disponible",()=>{
    expect(assessOfficialUsage(null,10*day)).toMatchObject({status:"unknown",usedBytes:null,remainingBytes:null});
    expect(assessOfficialUsage(reading,12*day)).toMatchObject({status:"stale",level:null,remainingBytes:null});
    expect(assessOfficialUsage(reading,31*day)).toMatchObject({status:"expired",level:null,remainingBytes:null});
    expect(assessOfficialUsage(reading,9*day).status).toBe("unknown");
    expect(assessOfficialUsage({...reading,uncachedBytes:-1},10*day).status).toBe("unknown");
  });
  it("solo acepta Content-Length válido y excluye respuestas sin cuerpo",()=>{
    expect(declaredResponseBytes(new Response("abc",{headers:{"content-length":"3"}}),"GET")).toBe(3);
    expect(declaredResponseBytes(new Response("abc"),"GET")).toBeNull();
    expect(declaredResponseBytes(new Response("abc",{headers:{"content-length":"1.5"}}),"GET")).toBeNull();
    expect(declaredResponseBytes(new Response(null,{status:304,headers:{"content-length":"999"}}),"GET")).toBe(0);
    expect(declaredResponseBytes(new Response(null,{headers:{"content-length":"999"}}),"HEAD")).toBe(0);
  });
  it("agrupa por módulo y distingue mediciones ausentes",()=>{
    const m=createEgressMonitor();
    m.begin("module-panel")(100);m.begin("module-inventario")(200);m.begin("module-panel")(null);
    expect(m.summary()).toMatchObject({requests:3,declaredBytes:300,knownResponses:2,unknownResponses:1,byModule:[{module:"module-inventario",declaredBytes:200},{module:"module-panel",requests:2,declaredBytes:100,unknownResponses:1}]});
    expect(m.summary().coveragePercent).toBeCloseTo(66.6667);
  });
  it("descarta duplicados y resultados de sesiones anteriores",()=>{
    const m=createEgressMonitor();const finish=m.begin(null);expect(finish(10)).toBe(true);expect(finish(20)).toBe(false);
    const old=m.begin("module-panel");m.reset();expect(old(100)).toBe(false);
    expect(m.summary()).toMatchObject({requests:0,declaredBytes:0,coveragePercent:null});
  });
  it("no duplica peticiones ni lee el cuerpo de la respuesta",async()=>{
    beginMonitoringSession();
    const response=new Response("abc",{headers:{"content-length":"3"}});
    const fetchMock=vi.fn().mockResolvedValue(response);vi.stubGlobal("fetch",fetchMock);
    const result=await monitoredSupabaseFetch("https://example.test");
    expect(result).toBe(response);expect(response.bodyUsed).toBe(false);expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(egressSummary()).toMatchObject({requests:1,declaredBytes:3,knownResponses:1});
    expect(await result.text()).toBe("abc");
  });
  it("marca fallos sin tamaño conocido y limpia datos al salir",async()=>{
    beginMonitoringSession();vi.stubGlobal("fetch",vi.fn().mockRejectedValue(new Error("network")));
    await expect(monitoredSupabaseFetch("https://example.test")).rejects.toThrow("network");
    expect(egressSummary()).toMatchObject({requests:1,unknownResponses:1});
    endMonitoringSession();expect(egressSummary()).toMatchObject({requests:0,declaredBytes:0});
  });
});
