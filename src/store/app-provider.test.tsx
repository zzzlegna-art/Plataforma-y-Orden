// @vitest-environment jsdom
import { useContext, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pullDb: vi.fn(),
  pullSerialSnapshots: vi.fn(),
  pushDb: vi.fn(),
  recuperarOperacionPendiente: vi.fn(),
  leerPerfil: vi.fn(),
  consultarPerfilSesion: vi.fn(),
  suscribirCambios: vi.fn(),
  onAuthStateChange: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  signInWithPassword: vi.fn(),
  setAuth: vi.fn(),
  setAppCurrency: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("react-i18next", () => { const t = (key: string) => key; return { useTranslation: () => ({ t }) }; });
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));
vi.mock("@/components/shared/busy-indicator", () => ({ BusyIndicator: () => null }));
vi.mock("@/components/shared/loading-screen", () => ({ LoadingScreen: ({ phase }: { phase: string }) => <div data-testid="startup-phase">{phase}</div> }));
vi.mock("@/lib/format", () => ({ APP_CURRENCY: "COP", setAppCurrency: mocks.setAppCurrency }));
vi.mock("@/lib/backend", () => ({
  detalleTecnico: (value: string) => value,
  consultarPerfilSesion: mocks.consultarPerfilSesion,
  leerPerfil: mocks.leerPerfil,
  pullDb: mocks.pullDb,
  SERIAL_SNAPSHOT_BATCH_LIMIT: 12,
  pullSerialSnapshots: mocks.pullSerialSnapshots,
  pushDb: mocks.pushDb,
  recuperarOperacionPendiente: mocks.recuperarOperacionPendiente,
  suscribirCambios: mocks.suscribirCambios,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      onAuthStateChange: mocks.onAuthStateChange,
      getSession: mocks.getSession,
      signOut: mocks.signOut,
      signInWithPassword: mocks.signInWithPassword,
    },
    realtime: { setAuth: mocks.setAuth },
  },
}));

import { emptyDb } from "@/lib/db";
import { currentOperationJournal, readOperationReceipt, type OperationReceipt } from "@/lib/operation-receipts";
import { AppProvider } from "@/store/app-provider";
import { AppContext, ModuleDataContext } from "@/store/contexts";
import { StartupSettled } from "@/store/startup-context";
import { monitoringSnapshot, setOfficialUsageReading } from "@/lib/monitor-session";

const session = { user: { id: "user-1", email: "admin@example.com" }, access_token: "token" };
const perfil = { id: "user-1", email: "admin@example.com", full_name: "Admin", role: "admin", is_active: true };

const Harness = () => {
  const app = useContext(AppContext);
  const [runError, setRunError] = useState("");
  const [receipt, setReceipt] = useState<OperationReceipt | null>(null);
  if (!app) return null;
  return (
    <div>
      <div data-testid="user">{app.user?.id ?? ""}</div>
      <div data-testid="role">{app.user?.role ?? ""}</div>
      <div data-testid="ready">{String(app.ready)}</div>
      <div data-testid="run-error">{runError}</div>
      <div data-testid="receipt">{receipt?.status ?? ""}</div>
      <div data-testid="sync-pending">{String(app.estadoConexion?.sincronizacionPendiente ?? false)}</div>
      <button onClick={() => void app.logout()}>Cerrar sesión de prueba</button>
      <button onClick={() => { void app.revisarOperacionPendiente?.().then(setReceipt).catch((error: unknown) => setRunError(String(error))); }}>Revisar comprobante</button>
      <button onClick={() => { if (receipt && app.reconocerOperacionPendiente?.(receipt.operationId)) setReceipt(null); }}>Reconocer comprobante</button>
      <div data-testid="products">{app.db.products.map((product) => product.name).join(",")}</div>
      <div data-testid="receptions">{app.db.receptions.map((item) => item.status).join(",")}</div>
      <button onClick={() => {
        void app.run((db) => {
          db.receptions[0].status = "confirmada";
        }, { deferOptimistic: true }).catch((error: unknown) =>
          setRunError(error instanceof Error ? error.message : String(error)));
      }}>Confirmar sin adelantar</button>
      <button onClick={() => {
        void app.run((db) => {
          db.products.push({
            id: "optimistic-product", sku: "OPT-1", name: "optimistic",
            price: 10, cost: 5, minStock: 0, isActive: true,
            createdAt: "2026-10-24T00:00:00.000Z", updatedAt: "2026-10-24T00:00:00.000Z",
          });
        }).catch((error: unknown) => setRunError(error instanceof Error ? error.message : String(error)));
      }}>Guardar cambio</button>
    </div>
  );
};

afterEach(() => {
  cleanup();
  localStorage.removeItem(currentOperationJournal("user-1").key);
  vi.clearAllMocks();
});

describe("AppProvider · confirmación sin estado optimista de recepción", () => {
  const iniciar = (db = emptyDb()) => {
    db.receptions.push({
      id: "reception-1350", code: "REC-00001", status: "captura",
      receivedAt: "2026-10-27T08:00:00.000Z", createdBy: "user-1",
      createdAt: "2026-10-27T08:00:00.000Z",
    });
    mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.leerPerfil.mockResolvedValue(perfil);
    mocks.consultarPerfilSesion.mockResolvedValue(perfil);
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.pullDb.mockResolvedValue(db);
    return db;
  };

  it("descarta la lectura administrativa cuando revocan el rol y no revive el canal anterior al cerrar sesión", async () => {
    iniciar();
    render(<AppProvider><Harness /></AppProvider>);
    await waitFor(() => expect(screen.getByTestId("role").textContent).toBe("admin"));
    await waitFor(() => expect(mocks.suscribirCambios).toHaveBeenCalled());
    const now = Date.now();
    expect(setOfficialUsageReading({uncachedBytes:4e9,cachedBytes:null,periodStart:now-1,periodEnd:now+86400000,observedAt:now})).toBe(true);
    const previousChannel = mocks.suscribirCambios.mock.calls.at(-1)![1];
    mocks.consultarPerfilSesion.mockResolvedValue({...perfil,role:"bodeguero"});
    act(() => { previousChannel.alCambiarPerfil(); });
    await waitFor(() => expect(screen.getByTestId("role").textContent).toBe("bodeguero"));
    expect(monitoringSnapshot().usage.status).toBe("unknown");
    await waitFor(() => expect(mocks.suscribirCambios.mock.calls.at(-1)?.[1].incluirAuditoria).toBe(false));
    const channel = mocks.suscribirCambios.mock.calls.at(-1)![1];
    fireEvent.click(screen.getByRole("button", {name:"Cerrar sesión de prueba"}));
    await waitFor(() => expect(screen.getByTestId("user").textContent).toBe(""));
    const downloads = mocks.pullDb.mock.calls.length;
    act(() => { channel.alEstado("SUBSCRIBED"); previousChannel.alEstado("CHANNEL_ERROR"); });
    expect(mocks.pullDb).toHaveBeenCalledTimes(downloads);
    expect(monitoringSnapshot().synchronization.realtime).toBe("unknown");
  });

  it("mantiene la captura mientras el servidor confirma y actualiza solo tras el éxito", async () => {
    iniciar();
    let resolver!: (value: unknown) => void;
    mocks.pushDb.mockImplementation(() => new Promise((resolve) => { resolver = resolve; }));
    render(<AppProvider><Harness /></AppProvider>);
    await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));

    fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
    await waitFor(() => expect(mocks.pushDb).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("receptions").textContent).toBe("captura");

    resolver(undefined);
    await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("confirmada"));
  });

  it("bloquea una nueva captura tras recargar con un comprobante pendiente y requiere revisión", async () => {
    const inicial = iniciar();
    const journal = currentOperationJournal("user-1");
    const receipt: OperationReceipt = { version: 1, operationId: "a0000000-0000-4000-8000-000000000002", createdAt: 1, status: "pending" };
    journal.storage.setItem(journal.key, JSON.stringify(receipt));
    mocks.recuperarOperacionPendiente.mockImplementation(async () => {
      const resolved = { ...receipt, status: "confirmed" as const };
      journal.storage.setItem(journal.key, JSON.stringify(resolved));
      return resolved;
    });
    mocks.pushDb.mockResolvedValue(undefined);
    render(<AppProvider><Harness /></AppProvider>);
    await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
    await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.saveFailed"));
    expect(mocks.pushDb).not.toHaveBeenCalled();
    expect(readOperationReceipt(journal.storage, journal.key)?.status).toBe("pending");
    fireEvent.click(screen.getByRole("button", { name: "Reconocer comprobante" }));
    expect(readOperationReceipt(journal.storage, journal.key)?.status).toBe("pending");
    fireEvent.click(screen.getByRole("button", { name: "Revisar comprobante" }));
    await waitFor(() => expect(screen.getByTestId("receipt").textContent).toBe("confirmed"));
    expect(mocks.recuperarOperacionPendiente).toHaveBeenCalledWith("user-1", journal);
    expect(mocks.pullDb).toHaveBeenCalledTimes(2);
    expect(readOperationReceipt(journal.storage, journal.key)?.status).toBe("confirmed");
    fireEvent.click(screen.getByRole("button", { name: "Reconocer comprobante" }));
    expect(readOperationReceipt(journal.storage, journal.key)).toBeNull();
    // The operator has reviewed the original operation; a new action uses current inventory.
    expect(inicial.receptions[0].status).toBe("captura");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
    await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("confirmada"));
    expect(mocks.pushDb).toHaveBeenCalledWith(expect.anything(), expect.anything(), { actorId: "user-1", ...journal });
  });

  it("no libera un comprobante resuelto si falla la conciliación posterior", async () => {
    const inicial = iniciar();
    const journal = currentOperationJournal("user-1");
    const pending: OperationReceipt = { version: 1, operationId: "a0000000-0000-4000-8000-000000000003", createdAt: 1, status: "pending" };
    journal.storage.setItem(journal.key, JSON.stringify(pending));
    const confirmed: OperationReceipt = { ...pending, status: "confirmed" };
    mocks.recuperarOperacionPendiente.mockImplementation(async () => {
      journal.storage.setItem(journal.key, JSON.stringify(confirmed));
      return confirmed;
    });
    mocks.pullDb.mockResolvedValueOnce(inicial).mockRejectedValueOnce(new Error("network unavailable")).mockResolvedValue(inicial);
    mocks.pushDb.mockResolvedValue(undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<AppProvider><Harness /></AppProvider>);
      await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));
      fireEvent.click(screen.getByRole("button", { name: "Revisar comprobante" }));
      await waitFor(() => expect(screen.getByTestId("sync-pending").textContent).toBe("true"));
      await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.saveFailed"));
      expect(readOperationReceipt(journal.storage, journal.key)?.status).toBe("confirmed");
      expect(screen.getByTestId("receipt").textContent).toBe("");
      fireEvent.click(screen.getByRole("button", { name: "Reconocer comprobante" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
      await act(async () => {});
      expect(mocks.pushDb).not.toHaveBeenCalled();
      expect(readOperationReceipt(journal.storage, journal.key)?.status).toBe("confirmed");
      fireEvent.click(screen.getByRole("button", { name: "Revisar comprobante" }));
      await waitFor(() => expect(screen.getByTestId("receipt").textContent).toBe("confirmed"));
      expect(screen.getByTestId("sync-pending").textContent).toBe("false");
      fireEvent.click(screen.getByRole("button", { name: "Reconocer comprobante" }));
      expect(readOperationReceipt(journal.storage, journal.key)).toBeNull();
    } finally { errorSpy.mockRestore(); }
  });

  it("una respuesta tardía después de cerrar sesión no restaura datos ni envía el siguiente guardado", async () => {
    iniciar();
    let resolver!: (value: unknown) => void;
    mocks.pushDb.mockImplementationOnce(() => new Promise(resolve => { resolver = resolve; })).mockResolvedValue(undefined);
    let terminarCierre!: (value: unknown) => void;
    mocks.signOut.mockImplementationOnce(() => new Promise(resolve => { terminarCierre = resolve; }));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<AppProvider><Harness /></AppProvider>);
      await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));
      fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
      await waitFor(() => expect(mocks.pushDb).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambio" }));
      fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión de prueba" }));
      await waitFor(() => expect(screen.getByTestId("user").textContent).toBe(""));
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("receptions").textContent).toBe("");
      // Auth still reports the old session during a stalled sign-out.
      await act(async () => { fireEvent(window, new Event("online")); fireEvent(window, new Event("focus")); });
      expect(screen.getByTestId("user").textContent).toBe("");
      await act(async () => { resolver(undefined); terminarCierre({ error: null }); });
      await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.notAuthenticated"));
      expect(mocks.pushDb).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("receptions").textContent).toBe("");
      expect(screen.getByTestId("products").textContent).toBe("");
    } finally { errorSpy.mockRestore(); }
  });

  it("sin conexión rechaza la confirmación antes de modificar o enviar la captura", async () => {
    iniciar();
    mocks.pushDb.mockResolvedValue(undefined);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      render(<AppProvider><Harness /></AppProvider>);
      await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));
      fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
      await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.saveFailed"));
      expect(mocks.pushDb).not.toHaveBeenCalled();
      expect(screen.getByTestId("receptions").textContent).toBe("captura");
      online.mockReturnValue(true);
      fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
      await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("confirmada"));
      expect(mocks.pushDb).toHaveBeenCalledTimes(1);
    } finally { online.mockRestore(); }
  });

  it("no encadena un segundo guardado sobre el primero fallido y exige reconciliación", async () => {
    const inicial = iniciar();
    let rechazar!: (reason: Error) => void;
    let recuperar = false;
    mocks.pushDb.mockImplementationOnce(() => new Promise((_resolve, reject) => { rechazar = reject; }))
      .mockResolvedValue(undefined);
    mocks.pullDb.mockImplementation(async () => {
      if (mocks.pushDb.mock.calls.length && !recuperar) throw new Error("network unavailable");
      return inicial;
    });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<AppProvider><Harness /></AppProvider>);
      await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambio" }));
      await waitFor(() => expect(mocks.pushDb).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId("products").textContent).toContain("optimistic");
      fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
      await act(async () => { rechazar(new Error("network unavailable")); });
      await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.saveFailed"));
      expect(mocks.pushDb).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("products").textContent).not.toContain("optimistic");
      expect(screen.getByTestId("receptions").textContent).toBe("captura");
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" })); });
      expect(mocks.pushDb).toHaveBeenCalledTimes(1);
      recuperar = true;
      await act(async () => { fireEvent(window, new Event("online")); });
      await waitFor(() => expect(mocks.pullDb.mock.calls.length).toBeGreaterThanOrEqual(3));
      fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
      await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("confirmada"));
      expect(mocks.pushDb).toHaveBeenCalledTimes(2);
    } finally { consoleSpy.mockRestore(); }
  });

  it("al fallar el servidor no muestra confirmación fantasma ni retira la captura", async () => {
    const inicial = iniciar();
    mocks.pushDb.mockRejectedValue(new Error("canceling statement due to statement timeout"));
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<AppProvider><Harness /></AppProvider>);
    await waitFor(() => expect(screen.getByTestId("receptions").textContent).toBe("captura"));

    fireEvent.click(screen.getByRole("button", { name: "Confirmar sin adelantar" }));
    await waitFor(() => expect(mocks.pushDb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.saveFailed"));
    expect(screen.getByTestId("receptions").textContent).toBe("captura");
    expect(inicial.receptions[0].status).toBe("captura");
    consoleSpy.mockRestore();
  });
});

describe("AppProvider · recuperación de resincronización", () => {
  it("reintenta al recuperar la conexión si falló la descarga posterior a un guardado fallido", async () => {
    const inicial = emptyDb();
    inicial.products.push({
      id: "initial-server-product", sku: "INITIAL-1", name: "initial-server",
      price: 5, cost: 2, minStock: 0, isActive: true,
      createdAt: "2026-10-24T00:00:00.000Z", updatedAt: "2026-10-24T00:00:00.000Z",
    });
    const autoritativa = emptyDb();
    autoritativa.products.push({
      id: "server-product", sku: "SERVER-1", name: "server-authoritative",
      price: 20, cost: 10, minStock: 0, isActive: true,
      createdAt: "2026-10-24T00:00:00.000Z", updatedAt: "2026-10-24T00:00:00.000Z",
    });

    mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.leerPerfil.mockResolvedValue(perfil);
    // The provider revalidates the active profile after login; an unconfigured mock
    // returns undefined and logs the test out, clearing dbRef before run() executes.
    mocks.consultarPerfilSesion.mockResolvedValue(perfil);
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.pushDb.mockRejectedValue(new Error("network unavailable"));
    let recoveryPulls = 0;
    mocks.pullDb.mockImplementation(async () => {
      // React StrictMode may run the session bootstrap more than once.
      // Keep every pre-save session load successful and target only recovery pulls.
      if (mocks.pushDb.mock.calls.length === 0) return inicial;
      recoveryPulls += 1;
      if (recoveryPulls === 1) throw new Error("network unavailable");
      return autoritativa;
    });

    render(<AppProvider><Harness /></AppProvider>);
    await waitFor(() => {
      expect(screen.getByTestId("user").textContent).toBe("user-1");
      expect(screen.getByTestId("ready").textContent).toBe("true");
      // "ready" only closes the auth bootstrap screen; wait for the loaded inventory itself.
      expect(screen.getByTestId("products").textContent).toContain("initial-server");
      expect(mocks.pullDb).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Guardar cambio" }));
    await waitFor(() => {
      expect(
        mocks.pushDb.mock.calls.length === 1 || screen.getByTestId("run-error").textContent !== "",
      ).toBe(true);
    });
    await waitFor(() => {
      expect(screen.getByTestId("run-error").textContent).toBe("errors.saveFailed");
    });
    await waitFor(() => expect(mocks.pullDb).toHaveBeenCalledTimes(2));

    // The optimistic row must not be treated as confirmed after the save failed.
    fireEvent(window, new Event("online"));

    await waitFor(() => {
      expect(mocks.pullDb).toHaveBeenCalledTimes(3);
      expect(screen.getByTestId("products").textContent).toContain("server-authoritative");
    });
    expect(screen.getByTestId("products").textContent).not.toContain("optimistic");
  });

  it("mantiene la sesión recuperable si falla temporalmente la consulta del perfil", async () => {
    const inicial = emptyDb();
    let consultasPerfil = 0;
    let perfilDisponible = false;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    // Start without a readable persisted session so the reconnect path is explicit.
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    mocks.leerPerfil.mockResolvedValue(perfil);
    mocks.consultarPerfilSesion.mockImplementation(async () => {
      consultasPerfil += 1;
      if (!perfilDisponible) throw new Error("network unavailable");
      return perfil;
    });
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.pullDb.mockResolvedValue(inicial);

    render(<AppProvider><Harness /></AppProvider>);

    await waitFor(() => {
      expect(screen.getByTestId("ready").textContent).toBe("true");
      expect(screen.getByTestId("user").textContent).toBe("");
    }, { timeout: 4000 });
    expect(mocks.consultarPerfilSesion).not.toHaveBeenCalled();

    // The saved session becomes readable when connectivity returns, but its profile
    // endpoint is still failing. Wait for the provider to finish its bounded retries.
    mocks.getSession.mockResolvedValue({ data: { session } });
    fireEvent(window, new Event("online"));
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "No se pudo verificar el perfil de la sesión",
        expect.any(Error),
      );
    }, { timeout: 4000 });
    expect(screen.getByTestId("user").textContent).toBe("");
    expect(mocks.signOut).not.toHaveBeenCalled();

    // Once the profile endpoint recovers, reconnecting must restore the same session.
    perfilDisponible = true;
    fireEvent(window, new Event("online"));

    await waitFor(() => {
      expect(screen.getByTestId("user").textContent).toBe("user-1");
      expect(mocks.pullDb).toHaveBeenCalled();
    }, { timeout: 4000 });

    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(consultasPerfil).toBeGreaterThanOrEqual(5);
    errorSpy.mockRestore();
  });
});

describe("AppProvider · disponibilidad de IMEI tras una devolución o recepción", () => {
  it("actualiza el IMEI desde el servidor sin descargar todo ni tocar otros vínculos", async () => {
    const db = emptyDb();
    const fecha = "2026-11-28T00:00:00.000Z";
    const product = { id: "p", sku: "IP14-128", name: "iPhone 14", isActive: true, minStock: 0, createdAt: fecha, updatedAt: fecha };
    const unit = { id: "u", productId: "p", serial: "351000000000001", condition: "seminuevo" as const, status: "vendido" as const, receivedAt: fecha, createdBy: "user-1" };
    const newUnit = { ...unit, id: "new", serial: "351000000000002", status: "en_bodega" as const };
    db.products.push(product);
    db.units.push(unit);
    db.orderItemUnits.push(
      { id: "old-link", unitId: unit.id, orderItemId: "old-line", createdAt: fecha },
      { id: "unrelated", unitId: "other-unit", orderItemId: "other-line", createdAt: fecha },
    );
    mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.consultarPerfilSesion.mockResolvedValue(perfil);
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    mocks.pullDb.mockResolvedValue(db);
    mocks.pullSerialSnapshots.mockImplementation(async (serials: string[]) => serials.map(serial => ({
      unit: serial === unit.serial ? { ...unit, status: "en_bodega" } : newUnit,
      product, assignments: [], lines: [], orders: [],
    })));

    const Consulta = () => {
      const app = useContext(AppContext);
      if (!app) return null;
      return <>
        <div data-testid="stock">{app.db.units.map(u => u.serial + ":" + u.status).join(",")}</div>
        <div data-testid="links">{app.db.orderItemUnits.map(a => a.id).join(",")}</div>
        <button onClick={() => void app.refrescarSerial?.(unit.serial)}>Verificar devolución</button>
        <button onClick={() => void app.refrescarSerial?.(newUnit.serial)}>Verificar recepción</button>
      </>;
    };
    render(<AppProvider><Consulta /></AppProvider>);
    await waitFor(() => expect(screen.getByTestId("stock").textContent).toContain(unit.serial + ":vendido"));
    fireEvent.click(screen.getByRole("button", { name: "Verificar devolución" }));
    await waitFor(() => expect(screen.getByTestId("stock").textContent).toContain(unit.serial + ":en_bodega"));
    expect(screen.getByTestId("links").textContent).toBe("unrelated");
    fireEvent.click(screen.getByRole("button", { name: "Verificar recepción" }));
    await waitFor(() => expect(screen.getByTestId("stock").textContent).toContain(newUnit.serial + ":en_bodega"));
    expect(mocks.pullSerialSnapshots).toHaveBeenCalledTimes(2);
    expect(mocks.pullSerialSnapshots).toHaveBeenNthCalledWith(1, [unit.serial]);
    expect(mocks.pullSerialSnapshots).toHaveBeenNthCalledWith(2, [newUnit.serial]);
    expect(mocks.pullDb).toHaveBeenCalledTimes(1);
    expect(mocks.pushDb).not.toHaveBeenCalled();
  });
});

describe("Inicio real de NEXORA", () => {
  it("espera el perfil, la descarga y el montaje real del primer módulo", async () => {
    let resolveProfile!: (value: typeof perfil) => void;
    let resolveInventory!: (value: ReturnType<typeof emptyDb>) => void;
    mocks.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    mocks.getSession.mockResolvedValue({ data: { session } });
    mocks.consultarPerfilSesion.mockImplementation(() => new Promise(resolve => { resolveProfile = resolve; }));
    mocks.pullDb.mockImplementation(() => new Promise(resolve => { resolveInventory = resolve; }));
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    mocks.setAuth.mockResolvedValue(undefined);
    const RouteHarness = ({ mounted }: { mounted: boolean }) => {
      const value = useContext(AppContext);
      return value?.user && mounted ? <StartupSettled /> : null;
    };
    const { rerender } = render(<AppProvider trackWorkspace><RouteHarness mounted={false}/></AppProvider>);
    await waitFor(() => expect(mocks.consultarPerfilSesion).toHaveBeenCalled());
    expect(screen.getByTestId("startup-phase").textContent).toBe("connection");
    expect(mocks.pullDb).not.toHaveBeenCalled();
    mocks.consultarPerfilSesion.mockResolvedValue(perfil);
    resolveProfile(perfil);
    await waitFor(() => expect(screen.getByTestId("startup-phase").textContent).toBe("inventory"));
    resolveInventory(emptyDb());
    await waitFor(() => expect(screen.getByTestId("startup-phase").textContent).toBe("modules"));
    rerender(<AppProvider trackWorkspace><RouteHarness mounted={true}/></AppProvider>);
    await waitFor(() => expect(screen.queryByTestId("startup-phase")).toBeNull());
    expect(monitoringSnapshot().startup.map(s => s.stage)).toEqual(["total", "profile", "inventory", "workspace"]);
    expect(monitoringSnapshot().startup.every(s => s.outcome === "success")).toBe(true);
  });
});

describe("Fase 4.2 · apertura de sesión única y segura", () => {
  const setup = (initial: typeof session | null = null) => {
    let event!: (name: string, value: typeof session | null) => void;
    mocks.onAuthStateChange.mockImplementation(callback => {
      event = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mocks.getSession.mockResolvedValue({ data: { session: initial }, error: null });
    mocks.signInWithPassword.mockImplementation(async () => {
      mocks.getSession.mockResolvedValue({ data: { session }, error: null });
      event("SIGNED_IN", session);
      return { data: { user: session.user, session }, error: null };
    });
    mocks.signOut.mockImplementation(async () => {
      mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
      event("SIGNED_OUT", null);
      return { error: null };
    });
    mocks.consultarPerfilSesion.mockResolvedValue(perfil);
    mocks.leerPerfil.mockResolvedValue(perfil);
    mocks.pullDb.mockResolvedValue(emptyDb());
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    const LoginHarness = () => {
      const app = useContext(AppContext)!;
      const [result, setResult] = useState("");
      return <><Harness/><button onClick={() => {
        void app.login("admin@example.com", "test-password").then(value => setResult(value.ok ? "ok" : value.error ?? "error"));
      }}>Acceder</button><span data-testid="login-result">{result}</span></>;
    };
    render(<AppProvider><LoginHarness /></AppProvider>);
    return (name: string, value: typeof session | null) => event(name, value);
  };

  it("consulta el perfil una sola vez antes de descargar, aun con eventos repetidos y foco", async () => {
    const auth = setup();
    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
    let resolveInventory!: (db: ReturnType<typeof emptyDb>) => void;
    mocks.pullDb.mockImplementation(() => new Promise(resolve => { resolveInventory = resolve; }));
    fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
    await waitFor(() => expect(mocks.pullDb).toHaveBeenCalledTimes(1));
    expect(mocks.consultarPerfilSesion).toHaveBeenCalledTimes(1);
    expect(mocks.leerPerfil).not.toHaveBeenCalled();
    act(() => { auth("SIGNED_IN", session); auth("TOKEN_REFRESHED", session); });
    fireEvent(window, new Event("focus"));
    fireEvent(window, new Event("online"));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    expect(mocks.consultarPerfilSesion).toHaveBeenCalledTimes(1);
    expect(mocks.pullDb).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("login-result").textContent).toBe("");
    expect(screen.getByTestId("user").textContent).toBe("");
    resolveInventory(emptyDb());
    await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("ok"));
    expect(screen.getByTestId("user").textContent).toBe("user-1");
    // The later security revalidation remains, separate from the one opening check.
    expect(mocks.pullDb).toHaveBeenCalledTimes(1);
    expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1);
  });

  it("permite cerrar e iniciar de nuevo sin recuperar el perfil de la sesión anterior", async () => {
    setup(session);
    await waitFor(() => expect(screen.getByTestId("user").textContent).toBe("user-1"));
    fireEvent.click(screen.getByRole("button", {name:"Cerrar sesión de prueba"}));
    await waitFor(() => expect(screen.getByTestId("user").textContent).toBe(""));
    await act(async () => {});
    mocks.consultarPerfilSesion.mockClear();
    mocks.pullDb.mockClear();
    let resolveInventory!: (db: ReturnType<typeof emptyDb>) => void;
    mocks.pullDb.mockImplementation(() => new Promise(resolve => { resolveInventory = resolve; }));
    fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
    await waitFor(() => expect(mocks.pullDb).toHaveBeenCalledTimes(1));
    expect(mocks.consultarPerfilSesion).toHaveBeenCalledTimes(1);
    resolveInventory(emptyDb());
    await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("ok"));
  });

  it("deniega una cuenta inactiva, sin descargar inventario", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
    mocks.consultarPerfilSesion.mockResolvedValue({...perfil, is_active:false});
    fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
    await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("errors.userInactive"));
    expect(mocks.consultarPerfilSesion).toHaveBeenCalledTimes(1);
    expect(mocks.pullDb).not.toHaveBeenCalled();
    expect(mocks.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("user").textContent).toBe("");
  });

  it("no presenta éxito si la descarga del inventario falla", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.pullDb.mockRejectedValue(new Error("network unavailable"));
      fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
      await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("errors.loadFailed"));
      expect(screen.getByTestId("user").textContent).toBe("");
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
    } finally { error.mockRestore(); }
  });

  it("un cierre durante la verificación aborta el perfil y evita reintentos o datos tardíos", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
    let resolveProfile!: (value: typeof perfil) => void;
    mocks.consultarPerfilSesion.mockImplementation(() => new Promise(resolve => { resolveProfile = resolve; }));
    fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
    await waitFor(() => expect(mocks.consultarPerfilSesion).toHaveBeenCalledTimes(1));
    const signal = mocks.consultarPerfilSesion.mock.calls[0][1] as AbortSignal;
    fireEvent.click(screen.getByRole("button", {name:"Cerrar sesión de prueba"}));
    expect(signal.aborted).toBe(true);
    resolveProfile(perfil);
    await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("errors.loadFailed"));
    expect(mocks.consultarPerfilSesion).toHaveBeenCalledTimes(1);
    expect(mocks.pullDb).not.toHaveBeenCalled();
    expect(screen.getByTestId("user").textContent).toBe("");
  });

  it("un cierre durante las credenciales no restaura el acceso al recibir una respuesta tardía", async () => {
    const auth = setup();
    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
    let release!: (value: unknown) => void;
    mocks.signInWithPassword.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
    await waitFor(() => expect(mocks.signInWithPassword).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", {name:"Cerrar sesión de prueba"}));
    act(() => auth("SIGNED_IN", session));
    release({data:{user:session.user,session},error:null});
    await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("errors.loadFailed"));
    expect(mocks.consultarPerfilSesion).not.toHaveBeenCalled();
    expect(mocks.pullDb).not.toHaveBeenCalled();
    expect(screen.getByTestId("user").textContent).toBe("");
  });

  it("muestra credenciales inválidas sin consultar ninguna colección", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("ready").textContent).toBe("true"));
    mocks.signInWithPassword.mockResolvedValue({data:{user:null,session:null},error:{message:"Invalid login credentials"}});
    fireEvent.click(screen.getByRole("button", {name:"Acceder"}));
    await waitFor(() => expect(screen.getByTestId("login-result").textContent).toBe("errors.invalidCredentials"));
    expect(mocks.consultarPerfilSesion).not.toHaveBeenCalled();
    expect(mocks.pullDb).not.toHaveBeenCalled();
  });
});

describe("Fase 4.3 · carga por grupos de datos", () => {
  const setup = () => {
    const panel = emptyDb();
    panel.products.push({ id:"p", sku:"P", name:"Panel válido", isActive:true, minStock:0, createdAt:"2026-12-01", updatedAt:"2026-12-01" });
    const complete = {...panel, settings: {companyName:"Inventario completo"}};
    mocks.onAuthStateChange.mockReturnValue({data:{subscription:{unsubscribe:vi.fn()}}});
    mocks.getSession.mockResolvedValue({data:{session},error:null});
    mocks.consultarPerfilSesion.mockResolvedValue(perfil);
    mocks.signOut.mockResolvedValue({error:null});
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.suscribirCambios.mockReturnValue(vi.fn());
    mocks.pullDb.mockImplementation(async (_progress, _signal, _diagnostic, scope) => scope === "panel" ? panel : scope === "deferred" ? emptyDb() : complete);
    mocks.pushDb.mockResolvedValue(undefined);
    const CoverageHarness = () => {
      const coverage = useContext(ModuleDataContext)!;
      const [result,setResult] = useState("");
      return <><Harness/><div data-testid="coverage">{coverage.coverage}</div><button onClick={() => { void coverage.ensureOperational().then(ok=>setResult(String(ok))); }}>Cargar operaciones</button><span data-testid="coverage-result">{result}</span></>;
    };
    render(<AppProvider progressiveLoading><CoverageHarness/></AppProvider>);
    return { panel, complete };
  };
  it("abre el panel con 13 colecciones, bloquea escrituras y completa al navegar", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("coverage").textContent).toBe("panel"));
    expect(mocks.pullDb).toHaveBeenCalledTimes(1);
    expect(mocks.pullDb.mock.calls[0][3]).toBe("panel");
    expect(screen.getByTestId("products").textContent).toBe("Panel válido");
    fireEvent.click(screen.getByRole("button",{name:"Guardar cambio"}));
    await waitFor(() => expect(screen.getByTestId("run-error").textContent).toContain("errors.notReady"));
    expect(mocks.pushDb).not.toHaveBeenCalled();
    // With no established realtime channel, safely reconcile the full snapshot before writing.
    fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
    await waitFor(() => expect(screen.getByTestId("coverage-result").textContent).toBe("true"));
    expect(screen.getByTestId("coverage").textContent).toBe("full");
    expect(mocks.pullDb).toHaveBeenCalledTimes(2);
    expect(mocks.pullDb.mock.calls[1][3]).toBeUndefined();
    fireEvent.click(screen.getByRole("button",{name:"Guardar cambio"}));
    await waitFor(() => expect(mocks.pushDb).toHaveBeenCalledTimes(1));
  });
  it("con realtime conciliado descarga solo las cuatro faltantes y comparte la carga", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("coverage").textContent).toBe("panel"));
    await waitFor(() => expect(mocks.suscribirCambios).toHaveBeenCalled());
    const options = mocks.suscribirCambios.mock.calls.at(-1)![1];
    act(() => options.alEstado("SUBSCRIBED"));
    await waitFor(() => expect(mocks.pullDb).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(mocks.pullDb.mock.calls[1][3]).toBe("panel");
    let release!: (value: ReturnType<typeof emptyDb>) => void;
    mocks.pullDb.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
    fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
    await waitFor(() => expect(mocks.pullDb).toHaveBeenCalledTimes(3));
    expect(mocks.pullDb.mock.calls[2][3]).toBe("deferred");
    expect(screen.getByTestId("coverage").textContent).toBe("panel");
    release(emptyDb());
    await waitFor(() => expect(screen.getByTestId("coverage").textContent).toBe("full"));
    expect(screen.getByTestId("products").textContent).toBe("Panel válido");
    expect(mocks.pullDb).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
    await act(async () => {});
    expect(mocks.pullDb).toHaveBeenCalledTimes(3);
  });
  it("un fallo deja el panel utilizable pero no concede cobertura operativa", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("coverage").textContent).toBe("panel"));
    const error = vi.spyOn(console,"error").mockImplementation(()=>{});
    try {
      mocks.pullDb.mockRejectedValueOnce(new Error("network unavailable"));
      fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
      await waitFor(() => expect(screen.getByTestId("coverage-result").textContent).toBe("false"));
      expect(screen.getByTestId("coverage").textContent).toBe("panel");
      expect(screen.getByTestId("products").textContent).toBe("Panel válido");
      fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
      await waitFor(() => expect(screen.getByTestId("coverage").textContent).toBe("full"));
    } finally { error.mockRestore(); }
  });
  it("descarta una descarga tardía al cerrar sesión", async () => {
    setup();
    await waitFor(() => expect(screen.getByTestId("coverage").textContent).toBe("panel"));
    let release!: (value: ReturnType<typeof emptyDb>) => void;
    mocks.pullDb.mockImplementationOnce(() => new Promise(resolve=>{release=resolve;}));
    fireEvent.click(screen.getByRole("button",{name:"Cargar operaciones"}));
    await waitFor(() => expect(mocks.pullDb).toHaveBeenCalledTimes(2));
    const signal = mocks.pullDb.mock.calls[1][1] as AbortSignal;
    fireEvent.click(screen.getByRole("button",{name:"Cerrar sesión de prueba"}));
    expect(signal.aborted).toBe(true);
    release(emptyDb());
    await waitFor(() => expect(screen.getByTestId("coverage-result").textContent).toBe("false"));
    expect(screen.getByTestId("coverage").textContent).toBe("none");
    expect(screen.getByTestId("user").textContent).toBe("");
  });
});
