import { describe, expect, it, vi } from "vitest";
import { createPerformanceMonitor, MONITOR_CAPACITY, type MonitorOperation, type MonitorOutcome } from "./performance-monitor";

describe("Fase 3.1 · motor local de monitoreo", () => {
  it("registra resultados y calcula latencia solo de operaciones exitosas", () => {
    const m = createPerformanceMonitor();
    for (const ms of [10,20,30,40,50]) m.record("server-read","success",ms);
    m.record("server-read","error",900);
    m.record("server-read","cancelled",900);
    m.record("server-read","offline",0);
    expect(m.summary().find(s=>s.operation==="server-read")).toEqual({
      operation:"server-read", count:8, success:5, errors:1, cancelled:1, offline:1, averageMs:30, p95Ms:50,
    });
    expect(m.summary().find(s=>s.operation==="startup")).toMatchObject({count:0,averageMs:null,p95Ms:null});
  });
  it("conserva solo las últimas 200 muestras",()=>{
    const m=createPerformanceMonitor();
    m.record("startup","error",1);
    for(let i=0;i<MONITOR_CAPACITY;i++) m.record("server-read","success",i);
    expect(m.size()).toBe(MONITOR_CAPACITY);
    expect(m.summary().find(s=>s.operation==="startup")?.count).toBe(0);
    expect(m.summary().find(s=>s.operation==="server-read")).toMatchObject({count:200,p95Ms:189});
  });
  it("descarta entradas inválidas o etiquetas no autorizadas",()=>{
    const m=createPerformanceMonitor();
    for(const time of [NaN,Infinity,-1,86_400_001]) expect(m.record("startup","success",time)).toBe(false);
    expect(m.record("secret" as MonitorOperation,"success",1)).toBe(false);
    expect(m.record("startup","secret" as MonitorOutcome,1)).toBe(false);
    expect(m.size()).toBe(0);
  });
  it("evita registrar dos veces la misma operación y mide sin cambiar la operación original",()=>{
    const m=createPerformanceMonitor();
    let now=20;
    const end=m.begin("module-load",()=>now);
    now=48;
    expect(end("success")).toBe(true);
    expect(end("error")).toBe(false);
    expect(m.summary().find(s=>s.operation==="module-load")).toMatchObject({count:1,averageMs:28});
  });
  it("tolera fallos de reloj y descarta mediciones tardías tras reset",()=>{
    const m=createPerformanceMonitor();
    const bad=m.begin("startup",()=>{throw Error("clock");});
    expect(bad("success")).toBe(false);
    const old=m.begin("startup",()=>1);
    m.reset();
    expect(old("success")).toBe(false);
    expect(m.size()).toBe(0);
  });
  it("separa instancias y no envía solicitudes de red",()=>{
    const a=createPerformanceMonitor(), b=createPerformanceMonitor();
    const spy=vi.fn();
    vi.stubGlobal("fetch",spy);
    try{
      a.record("recovery","success",12);
      expect(b.size()).toBe(0);
      const s=a.summary();
      expect(s.find(x=>x.operation==="recovery")?.count).toBe(1);
      expect(spy).not.toHaveBeenCalled();
      a.reset();
      expect(a.size()).toBe(0);
    }finally{vi.unstubAllGlobals();}
  });
});
