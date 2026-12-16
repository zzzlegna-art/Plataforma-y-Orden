import { afterEach, describe, expect, it, vi } from "vitest";
import { createSyncMonitor } from "./sync-monitor";
import { beginMonitoringSession, endMonitoringSession, observeConnection, observeRealtime, observeReceiptPending, observeSyncPending, startSyncMeasurement, synchronizationSummary, monitoringSummary } from "./monitor-session";
afterEach(()=>{endMonitoringSession();vi.unstubAllGlobals();});
describe("Fase 3.4 · monitoreo pasivo de sincronización",()=>{
  it("cuenta pérdidas y recuperaciones reales sin duplicar eventos",()=>{
    let time=100;const m=createSyncMonitor(()=>time);
    m.connection(true);time=200;m.connection(false);m.connection(false);time=300;m.connection(true);
    expect(m.summary()).toMatchObject({online:true,losses:1,recoveries:1,connectionChangedAt:300});
  });
  it("distingue conexión del navegador y canal Realtime",()=>{
    const m=createSyncMonitor();m.connection(true);m.channel("connecting");m.channel("degraded");m.channel("degraded");
    expect(m.summary()).toMatchObject({online:true,realtime:"degraded",realtimeFailures:1});
    m.channel("connected");expect(m.summary().realtime).toBe("connected");
  });
  it("solo registra éxito al confirmar una sincronización aplicada",()=>{
    let wall=1000,mono=10;const m=createSyncMonitor(()=>wall,()=>mono);
    const first=m.begin("inventory");expect(m.summary().syncing).toBe(1);
    mono=30;first("deferred");expect(m.summary().inventory).toMatchObject({deferred:1,successes:0,lastSuccessAt:null,lastDurationMs:20});
    const second=m.begin("inventory");wall=1100;mono=90;second("success");second("error");
    expect(m.summary()).toMatchObject({syncing:0,inventory:{successes:1,errors:0,lastSuccessAt:1100,lastDurationMs:60}});
  });
  it("separa guardados, comprobantes y descargas",()=>{
    const m=createSyncMonitor();const a=m.begin("save"),b=m.begin("receipt"),c=m.begin("inventory");
    expect(m.summary()).toMatchObject({saving:1,syncing:1});
    a("error");b("success");c("offline");
    expect(m.summary()).toMatchObject({saving:0,syncing:0,save:{errors:1,successes:0},receipt:{successes:1},inventory:{offline:1}});
  });
  it("mantiene pendiente hasta que el flujo real indique resolución",()=>{
    let t=50;const m=createSyncMonitor(()=>t);m.setPending(true);m.setReceipt(true);t=100;m.setPending(true);
    expect(m.summary()).toMatchObject({pending:true,pendingSince:50,receiptPending:true});
    m.setPending(false);m.setReceipt(null);
    expect(m.summary()).toMatchObject({pending:false,pendingSince:null,receiptPending:null});
  });
  it("invalida operaciones antiguas al cambiar sesión",()=>{
    const m=createSyncMonitor();const finish=m.begin("save");m.connection(false);m.setReceipt(true);m.reset();
    expect(finish("success")).toBe(false);
    expect(m.summary()).toMatchObject({online:null,receiptPending:null,saving:0,save:{successes:0}});
  });
  it("tolera relojes inválidos sin bloquear operaciones",()=>{
    const m=createSyncMonitor(()=>{throw Error("clock");},()=>NaN);
    expect(m.begin("inventory")("success")).toBe(true);
    expect(m.summary().inventory).toMatchObject({successes:1,lastSuccessAt:null,lastDurationMs:null});
  });
  it("integra indicadores y métricas sin tráfico adicional",()=>{
    const fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);
    beginMonitoringSession();observeConnection(true);observeRealtime("connected");observeSyncPending(true);observeReceiptPending(true);
    const finish=startSyncMeasurement("inventory");finish("success");observeSyncPending(false);
    expect(synchronizationSummary()).toMatchObject({online:true,realtime:"connected",pending:false,receiptPending:true,inventory:{successes:1}});
    expect(monitoringSummary().find(x=>x.operation==="synchronization")).toMatchObject({success:1});
    expect(fetchMock).not.toHaveBeenCalled();
    endMonitoringSession();observeConnection(false);startSyncMeasurement("save")("success");
    expect(synchronizationSummary()).toMatchObject({online:null,save:{successes:0}});
  });
});
