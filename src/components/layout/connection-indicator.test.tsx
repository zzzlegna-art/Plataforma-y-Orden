// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppContext, type AppValue } from "@/store/contexts";
import { emptyDb } from "@/lib/db";
import type { OperationReceipt } from "@/lib/operation-receipts";
import { ConnectionIndicator } from "./connection-indicator";

const pending: OperationReceipt = { version: 1, operationId: "a0000000-0000-4000-8000-000000000002", createdAt: 1, status: "pending" };
const fixture = (overrides: Partial<AppValue> = {}): AppValue => ({
  db: emptyDb(), ready: true, user: { id: "user-1", email: "test@example.com", fullName: "Test", role: "bodeguero" },
  role: "bodeguero", run: vi.fn(), aplicarCambios: vi.fn(), refrescar: vi.fn().mockResolvedValue(undefined),
  login: vi.fn(), logout: vi.fn(), estadoConexion: { guardando: false, sincronizando: false, sincronizacionPendiente: false },
  leerOperacionPendiente: vi.fn().mockReturnValue(null),
  revisarOperacionPendiente: vi.fn().mockResolvedValue(null),
  reconocerOperacionPendiente: vi.fn().mockReturnValue(false),
  ...overrides,
});
const show = (app: AppValue) => <AppContext.Provider value={app}><ConnectionIndicator slot={2}/></AppContext.Provider>;
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("indicador de conexión y comprobantes", () => {
  it("muestra conectividad sin consultar el servidor ni prometer disponibilidad", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const app = fixture();
    render(show(app));
    fireEvent.click(screen.getByRole("button", { name: "Estado de conexión: Con conexión" }));
    expect(screen.getByRole("dialog", { name: "Conexión y guardados" })).toBeTruthy();
    expect(screen.getByText(/No garantiza por sí solo/)).toBeTruthy();
    expect(app.refrescar).not.toHaveBeenCalled();
    expect(app.revisarOperacionPendiente).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Actualizar inventario" }));
    await waitFor(() => expect(app.refrescar).toHaveBeenCalledTimes(1));
  });

  it("responde a desconexión y reconexión sin intentar guardados", async () => {
    const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const app = fixture();
    render(show(app));
    network.mockReturnValue(false);
    fireEvent(window, new Event("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Estado de conexión: Sin conexión" }));
    expect((screen.getByRole("button", { name: "Actualizar inventario" }) as HTMLButtonElement).disabled).toBe(true);
    network.mockReturnValue(true);
    fireEvent(window, new Event("online"));
    expect((screen.getByRole("button", { name: "Actualizar inventario" }) as HTMLButtonElement).disabled).toBe(false);
    expect(app.refrescar).not.toHaveBeenCalled();
    expect(app.revisarOperacionPendiente).not.toHaveBeenCalled();
  });

  it("distingue guardado, sincronización y recuperación pendiente", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const app = fixture();
    const { rerender } = render(show({ ...app, estadoConexion: { guardando: true, sincronizando: false, sincronizacionPendiente: false } }));
    expect(screen.getByRole("button", { name: "Estado de conexión: Guardando" })).toBeTruthy();
    rerender(show({ ...app, estadoConexion: { guardando: false, sincronizando: true, sincronizacionPendiente: true } }));
    expect(screen.getByRole("button", { name: "Estado de conexión: Sincronizando" })).toBeTruthy();
    rerender(show({ ...app, estadoConexion: { guardando: false, sincronizando: false, sincronizacionPendiente: true } }));
    expect(screen.getByRole("button", { name: "Estado de conexión: Sincronización pendiente" })).toBeTruthy();
  });

  it.each(["confirmed", "cancelled"] as const)("revisa %s y requiere reconocimiento explícito", async status => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    let local: OperationReceipt | null = pending;
    const app = fixture({
      leerOperacionPendiente: vi.fn(() => local),
      revisarOperacionPendiente: vi.fn(async () => { local = { ...pending, status }; return local; }),
      reconocerOperacionPendiente: vi.fn(() => { local = null; return true; }),
    });
    render(show(app));
    fireEvent.click(await screen.findByRole("button", { name: "Estado de conexión: Operación pendiente" }));
    expect(screen.getByText(pending.operationId)).toBeTruthy();
    expect(app.revisarOperacionPendiente).not.toHaveBeenCalled();
    expect(app.reconocerOperacionPendiente).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Verificar operación" }));
    await screen.findByText(status === "confirmed" ? "Guardado confirmado por el servidor" : "Operación cancelada sin confirmar");
    expect(app.reconocerOperacionPendiente).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "He revisado el resultado" }));
    await waitFor(() => expect(app.reconocerOperacionPendiente).toHaveBeenCalledExactlyOnceWith(pending.operationId));
    expect(app.run).not.toHaveBeenCalled();
  });

  it("conserva el bloqueo si falla la revisión", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const app = fixture({ leerOperacionPendiente: vi.fn().mockReturnValue(pending), revisarOperacionPendiente: vi.fn().mockRejectedValue(new Error("offline")) });
    render(show(app));
    fireEvent.click(await screen.findByRole("button", { name: "Estado de conexión: Operación pendiente" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Verificar operación" })); });
    expect(screen.getByText(/El comprobante se conserva/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "He revisado el resultado" })).toBeNull();
    expect(app.reconocerOperacionPendiente).not.toHaveBeenCalled();
  });

  it("no permite borrar ni sobrescribir un comprobante ilegible", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const app = fixture({ leerOperacionPendiente: vi.fn(() => { throw new Error("corrupt"); }) });
    render(show(app));
    fireEvent.click(await screen.findByRole("button", { name: "Estado de conexión: Operación pendiente" }));
    expect(screen.getByRole("alert").textContent).toContain("No borres los datos");
    expect((screen.getByRole("button", { name: "Actualizar inventario" }) as HTMLButtonElement).disabled).toBe(true);
    expect(app.reconocerOperacionPendiente).not.toHaveBeenCalled();
  });
});
