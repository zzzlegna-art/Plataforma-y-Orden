// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beginMonitoringSession, endMonitoringSession, monitoringSnapshot, observeConnection, setOfficialUsageReading, startMeasurement, startupStageRecorder } from "@/lib/monitor-session";
import { MonitoringTab } from "./MonitoringTab";
import { parseManualReading } from "./monitoring-format";

const now = Date.parse("2026-12-16T12:00:00Z");
const validReading = () => parseManualReading("3,2", "", "2026-12-01", "2027-01-01", now)!;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); beginMonitoringSession(); });
afterEach(() => { cleanup(); endMonitoringSession(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("Monitoreo administrativo local", () => {
  it("muestra diagnóstico del inicio y lo limpia en la siguiente sesión", () => {
    const record = startupStageRecorder();
    record("total")("success");
    record("collection:units")("success", {pages:2, rows:15});
    render(<MonitoringTab />);
    const diagnostic = screen.getByRole("region",{name:"Diagnóstico del inicio de sesión"});
    expect(within(diagnostic).getByText("Unidades")).toBeTruthy();
    expect(within(diagnostic).getByText("15")).toBeTruthy();
    act(() => { endMonitoringSession(); beginMonitoringSession(); });
    expect(screen.queryByText("Unidades")).toBeNull();
    expect(screen.getByText("No hay etapas registradas de este inicio.")).toBeTruthy();
  });
  it("distingue ausencia de datos de consumo cero", () => {
    render(<MonitoringTab />);
    expect(screen.getByText("Sin lectura registrada")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("No hay un saldo vigente verificable. Registra una lectura del periodo actual.")).toBeTruthy();
  });
  it("valida GB y periodo UTC sin aceptar valores negativos o fechas inválidas", () => {
    expect(validReading()).toMatchObject({ uncachedBytes:3200000000, cachedBytes:null });
    expect(parseManualReading("0", "0", "2026-12-01", "2027-01-01", now)?.cachedBytes).toBe(0);
    for (const input of ["", "-1", "Infinity", "1e3", "1,2,3"]) {
      expect(parseManualReading(input, "", "2026-12-01", "2027-01-01", now)).toBeNull();
    }
    expect(parseManualReading("1", "", "2026-11-01", "2026-12-01", now)).toBeNull();
    expect(parseManualReading("1", "", "2026-11-31", "2027-01-01", now)).toBeNull();
  });
  it("registra la cifra manual, muestra el saldo y permite borrarla", () => {
    render(<MonitoringTab />);
    fireEvent.click(screen.getByText("Registrar lectura de Supabase"));
    fireEvent.change(screen.getByLabelText("Egreso sin caché (GB)"), { target:{value:"3,2"} });
    fireEvent.change(screen.getByLabelText("Inicio del periodo UTC"), { target:{value:"2026-12-01"} });
    fireEvent.change(screen.getByLabelText("Fin del periodo UTC (exclusivo)"), { target:{value:"2027-01-01"} });
    fireEvent.click(screen.getByRole("button", {name:"Registrar lectura"}));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("64");
    expect(screen.getByText("Objetivo alcanzado")).toBeTruthy();
    expect(screen.getByText("1,8 GB restantes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name:"Eliminar lectura"}));
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
  it("refresca solo la memoria, sin tráfico, y limpia el temporizador al salir", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const baseline = vi.getTimerCount();
    const view = render(<MonitoringTab />);
    observeConnection(true);
    startMeasurement("module-panel")("success");
    // Manual refresh does not depend on visibility in jsdom.
    fireEvent.click(screen.getByRole("button",{name:"Actualizar"}));
    expect(screen.getByText("En línea")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("Panel")).toBeTruthy();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(fetchMock).not.toHaveBeenCalled();
    view.unmount();
    expect(vi.getTimerCount()).toBe(baseline);
  });
  it("conserva lectura al navegar y la descarta al cambiar de sesión", () => {
    expect(setOfficialUsageReading(validReading())).toBe(true);
    const view = render(<MonitoringTab />);
    expect(screen.getByRole("progressbar")).toBeTruthy();
    view.unmount();
    render(<MonitoringTab />);
    expect(screen.getByRole("progressbar")).toBeTruthy();
    act(() => endMonitoringSession());
    expect(monitoringSnapshot().usage.status).toBe("unknown");
    expect(setOfficialUsageReading(validReading())).toBe(false);
    act(() => beginMonitoringSession());
    expect(monitoringSnapshot().usage.status).toBe("unknown");
  });
  it("limpia inmediatamente los datos y borradores visibles en un cambio de sesión", () => {
    expect(setOfficialUsageReading(validReading())).toBe(true);
    render(<MonitoringTab />);
    fireEvent.click(screen.getByText("Registrar lectura de Supabase"));
    fireEvent.change(screen.getByLabelText("Egreso sin caché (GB)"), { target:{value:"4,7"} });
    expect(screen.getByRole("progressbar")).toBeTruthy();
    act(() => { endMonitoringSession(); beginMonitoringSession(); });
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByText("Registrar lectura de Supabase"));
    expect((screen.getByLabelText("Egreso sin caché (GB)") as HTMLInputElement).value).toBe("");
  });
  it("marca lecturas antiguas sin presentar un saldo actual", () => {
    expect(setOfficialUsageReading(validReading())).toBe(true);
    vi.setSystemTime(now + 25*3600000);
    render(<MonitoringTab />);
    expect(screen.getByText("Lectura de hace más de 24 horas")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
