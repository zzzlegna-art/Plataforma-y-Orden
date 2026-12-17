import { describe, expect, it, vi } from "vitest";
import { createStartupDiagnostics, measureStartupStep, STARTUP_LABELS, type StartupStage } from "./startup-diagnostics";
import { beginMonitoringSession, endMonitoringSession, monitoringSnapshot, startupStageRecorder } from "./monitor-session";

describe("Fase 4.1 · diagnóstico del inicio", () => {
  it("mide las etapas solapadas sin sumarlas y registra únicamente contadores", () => {
    let time = 0;
    const diagnostic = createStartupDiagnostics(() => time);
    const record = diagnostic.recorder();
    const total = record("total");
    const units = record("collection:units");
    time = 20;
    const products = record("collection:products");
    time = 40;
    products("success", {pages:1,rows:50});
    time = 90;
    units("success", {pages:2,rows:1500});
    time = 100;
    total("success");
    expect(diagnostic.summary()).toEqual([
      {stage:"total",durationMs:100,outcome:"success"},
      {stage:"collection:products",durationMs:20,outcome:"success",pages:1,rows:50},
      {stage:"collection:units",durationMs:90,outcome:"success",pages:2,rows:1500},
    ]);
    expect(units("error")).toBe(false);
  });
  it("limita a etapas fijas y descarta llamadas tardías de la sesión anterior", () => {
    const diagnostic = createStartupDiagnostics(() => 1);
    const old = diagnostic.recorder();
    const finish = old("profile");
    diagnostic.reset();
    expect(finish("success")).toBe(false);
    expect(old("collection:units")("success")).toBe(false);
    const record = diagnostic.recorder();
    expect(record("PRIVATE_SENTINEL" as StartupStage)("success")).toBe(false);
    for (let i=0;i<3;i++) for (const stage of Object.keys(STARTUP_LABELS) as StartupStage[]) record(stage)("success");
    expect(diagnostic.summary()).toHaveLength(Object.keys(STARTUP_LABELS).length);
    expect(JSON.stringify(diagnostic.summary())).not.toContain("PRIVATE_SENTINEL");
  });
  it("mantiene el resultado y rechazo originales de la operación, sin reintento", async () => {
    const diagnostic = createStartupDiagnostics(() => 1);
    const record = diagnostic.recorder();
    const value = {};
    const success = vi.fn().mockResolvedValue(value);
    const error = new Error("PRIVATE_SENTINEL");
    const failure = vi.fn().mockRejectedValue(error);
    expect(await measureStartupStep(record,"profile",success)).toBe(value);
    await expect(measureStartupStep(record,"inventory",failure)).rejects.toBe(error);
    expect(success).toHaveBeenCalledTimes(1);
    expect(failure).toHaveBeenCalledTimes(1);
    expect(diagnostic.summary().find(s => s.stage === "inventory")?.outcome).toBe("error");
    expect(JSON.stringify(diagnostic.summary())).not.toContain(error.message);
  });
  it("limpia diagnóstico en cierre y cambio de sesión real", () => {
    beginMonitoringSession();
    const old = startupStageRecorder();
    old("profile")("success");
    expect(monitoringSnapshot().startup).toHaveLength(1);
    endMonitoringSession();
    expect(monitoringSnapshot().startup).toEqual([]);
    beginMonitoringSession();
    expect(old("total")("success")).toBe(false);
    expect(monitoringSnapshot().startup).toEqual([]);
    endMonitoringSession();
  });
  it("no altera las operaciones si el reloj falla", () => {
    const diagnostic = createStartupDiagnostics(() => { throw new Error("clock"); });
    expect(diagnostic.recorder()("profile")("success")).toBe(false);
    expect(diagnostic.summary()).toEqual([]);
  });
});
