// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { useMemo, useState } from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/backend", () => ({}));
vi.mock("@/lib/warranty-documents", () => ({
  listarDocumentosDeGarantia: vi.fn().mockResolvedValue([]),
  subirDocumentoGarantia: vi.fn(),
  urlDescargaDocumento: vi.fn(),
  TIPOS_DOCUMENTO_ACEPTADOS: "application/pdf",
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/print-labels", () => ({ imprimirEtiquetas: vi.fn() }));

import { emptyDb } from "@/lib/db";
import { NEXT_SESSION_KEY } from "@/lib/next-workspaces";
import { imprimirEtiquetas } from "@/lib/print-labels";
import type { Db, Warranty } from "@/lib/types";
import { AppContext, type AppValue } from "@/store/contexts";
import Garantias from "./index";
import GarantiaDetalle from "./detalle";

const YO = "yo";
const garantia = (id: string, orderId: string, createdBy = YO): Warranty => ({
  id,
  code: `GAR-${id}`,
  orderId,
  reason: "no enciende",
  status: "recibido",
  receivedAt: "2026-09-21T10:00:00Z",
  createdBy,
  imeiManual: `35000000000${id}`,
  referenciaManual: "Apple iPhone 13 128 GB",
});

const inicial = (): Db => {
  const db = emptyDb();
  db.customers = [{ id: "c1", name: "Camilo - Cartagena", isActive: true, createdAt: "2026-01-01T00:00:00Z" }];
  db.orders = ["1", "2"].map((n) => ({
    id: `o${n}`, code: `PED-26090${n}-00${n}`, customerId: "c1", status: "despachado" as const,
    orderDate: "2026-09-02T00:00:00Z", total: 0, createdBy: YO, createdAt: "2026-09-02T00:00:00Z", updatedAt: "2026-09-02T00:00:00Z",
  }));
  db.warranties = [garantia("111", "o1"), garantia("112", "o2")];
  return db;
};

let agregar: (w: Warranty) => void = () => undefined;

let entrada = "/garantias";
/** Equivale al botón «atrás» del navegador. */
const Atras = () => {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>atras-del-navegador</button>;
};
const Ruta = () => <output data-testid="ruta">{useLocation().pathname + useLocation().search}</output>;

const Almacen = ({ dbInicial }: { dbInicial?: Db }) => {
  const [db, setDb] = useState(dbInicial ?? inicial());
  agregar = (w) => setDb((actual) => ({ ...actual, warranties: [...actual.warranties, w] }));
  const value = useMemo<AppValue>(
    () => ({
      db, ready: true, role: "bodeguero", run: vi.fn(), aplicarCambios: vi.fn(), login: vi.fn(), logout: vi.fn(),
      user: { id: YO, email: "yo@x.com", fullName: "Yo", role: "bodeguero" },
    }),
    [db],
  );
  return (
    <AppContext.Provider value={value}>
      <MemoryRouter initialEntries={[entrada]}>
        <Routes>
          <Route path="/garantias" element={<Garantias />} />
          <Route path="/garantias/:warrantyId" element={<GarantiaDetalle />} />
        </Routes>
        <Atras />
        <Ruta />
      </MemoryRouter>
    </AppContext.Provider>
  );
};

const lote = (pedido: string) => screen.getByText(new RegExp(`Pedido PED-${pedido}`)).closest("button")!;

beforeAll(async () => {
  const es = JSON.parse(readFileSync("public/locales/es.json", "utf8")) as Record<string, string>;
  await i18n.use(initReactI18next).init({ lng: "es", resources: { es: { translation: es } }, keySeparator: false, nsSeparator: false, interpolation: { escapeValue: false } });
  window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => { vi.stubEnv("VITE_SUPABASE_URL","https://fixture.supabase.co"); localStorage.clear(); sessionStorage.setItem(NEXT_SESSION_KEY,"1"); });
afterEach(() => { vi.unstubAllEnvs(); localStorage.clear(); sessionStorage.removeItem(NEXT_SESSION_KEY); });
afterEach(() => {
  cleanup();
  entrada = "/garantias";
  sessionStorage.clear();
  vi.mocked(imprimirEtiquetas).mockClear();
});

const abrirRecibidos = async () => {
  const user = userEvent.setup();
  render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);
  await user.click(screen.getByRole("button", { name: /^Recibidos/ }));
  return user;
};

describe("Garantías · Recibidos · impresión de etiquetas", () => {
  it("imprime una etiqueta por cada garantía recibida seleccionada e incluye el código del caso", async () => {
    const user = await abrirRecibidos();

    await user.click(lote("260901-001"));
    await user.click(lote("260902-002"));

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(2);
    await user.click(checkboxes[0]);
    await user.click(checkboxes[1]);

    await user.click(screen.getByRole("button", { name: "Imprimir etiquetas (2)" }));

    expect(imprimirEtiquetas).toHaveBeenCalledTimes(1);
    const etiquetas = vi.mocked(imprimirEtiquetas).mock.calls[0][0];
    expect(etiquetas).toHaveLength(2);
    expect(etiquetas).toEqual(expect.arrayContaining([
      {
        producto: "Apple iPhone 13 128 GB",
        serial: "35000000000111",
        nota: "GAR-111",
      },
      {
        producto: "Apple iPhone 13 128 GB",
        serial: "35000000000112",
        nota: "GAR-112",
      },
    ]));
  });
});


describe("Garantías · buscar serial e imprimir etiqueta", () => {
  it("permite imprimir la etiqueta de un IMEI normal encontrado en una garantía", async () => {
    entrada = "/garantias?tab=buscar";
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);

    await user.type(screen.getByRole("textbox"), "35000000000111");
    await user.click(screen.getByRole("button", { name: i18n.t("common.search") }));

    const imprimir = await screen.findByRole("button", { name: i18n.t("serialHistory.printLabel") });
    await user.click(imprimir);

    expect(imprimirEtiquetas).toHaveBeenCalledWith([
      expect.objectContaining({ serial: "35000000000111" }),
    ]);
  });
});

describe("Garantías · Recibidos", () => {
  it("ordena las tarjetas por modelo de menor a mayor con comparación numérica", async () => {
    const db = emptyDb();
    db.customers = [{ id: "c1", name: "Camilo", isActive: true, createdAt: "2026-01-01T00:00:00Z" }];
    db.orders = [{
      id: "o1", code: "PED-260901-001", customerId: "c1", status: "despachado",
      orderDate: "2026-09-02T00:00:00Z", total: 0, createdBy: YO,
      createdAt: "2026-09-02T00:00:00Z", updatedAt: "2026-09-02T00:00:00Z",
    }];
    db.warranties = [
      { ...garantia("11", "o1"), referenciaManual: "Apple iPhone 11 128 GB" },
      { ...garantia("13", "o1"), referenciaManual: "Apple iPhone 13 128 GB" },
      { ...garantia("14", "o1"), referenciaManual: "Apple iPhone 14 128 GB" },
      { ...garantia("15", "o1"), referenciaManual: "Apple iPhone 15 128 GB" },
    ];

    entrada = "/garantias?tab=recibidos";
    sessionStorage.setItem("garantias:lotes-abiertos", JSON.stringify(["pedido:o1"]));
    render(<I18nextProvider i18n={i18n}><Almacen dbInicial={db} /></I18nextProvider>);

    expect(screen.getAllByText(/^Apple iPhone/).map((node) => node.textContent?.trim())).toEqual([
      "Apple iPhone 11 128 GB",
      "Apple iPhone 13 128 GB",
      "Apple iPhone 14 128 GB",
      "Apple iPhone 15 128 GB",
    ]);
  });

  it("todos los lotes empiezan cerrados (sin tarjetas) y se abren y cierran al pulsarlos", async () => {
    const user = await abrirRecibidos();
    expect(lote("260901-001").getAttribute("aria-expanded")).toBe("false");
    expect(lote("260902-002").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("GAR-111")).toBeNull();

    await user.click(lote("260901-001"));
    expect(lote("260901-001").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("GAR-111")).toBeTruthy();
    expect(screen.queryByText("GAR-112")).toBeNull(); // el otro sigue cerrado

    await user.click(lote("260901-001"));
    expect(screen.queryByText("GAR-111")).toBeNull();
  });

  it("al ingresar una garantía mía a un lote, ese lote se despliega solo y los demás siguen cerrados", async () => {
    await abrirRecibidos();
    act(() => agregar(garantia("113", "o2")));
    expect(lote("260902-002").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("GAR-113")).toBeTruthy();
    expect(lote("260901-001").getAttribute("aria-expanded")).toBe("false");
  });

  it("si la registra otra persona, no se despliega nada", async () => {
    await abrirRecibidos();
    act(() => agregar(garantia("114", "o2", "otra-persona")));
    expect(lote("260902-002").getAttribute("aria-expanded")).toBe("false");
  });

  it("si cierras a mano el lote abierto, se queda cerrado hasta que entre otra garantía", async () => {
    const user = await abrirRecibidos();
    act(() => agregar(garantia("113", "o2")));
    await user.click(lote("260902-002"));
    expect(lote("260902-002").getAttribute("aria-expanded")).toBe("false");
    act(() => agregar(garantia("115", "o2")));
    expect(lote("260902-002").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("Garantías · pestaña y lotes al ir al detalle y volver", () => {
  it("la pestaña activa queda en la dirección", async () => {
    await abrirRecibidos();
    expect(screen.getByTestId("ruta").textContent).toBe("/garantias?tab=recibidos");
  });

  it("«Ver» y luego «Volver» regresa a Recibidos con el lote todavía desplegado", async () => {
    const user = await abrirRecibidos();
    await user.click(lote("260901-001"));
    await user.click(screen.getByRole("link", { name: "Ver" }));
    expect(screen.getByTestId("ruta").textContent).toBe("/garantias/111");

    await user.click(screen.getByRole("link", { name: /Volver/ }));

    expect(screen.getByTestId("ruta").textContent).toBe("/garantias?tab=recibidos");
    expect(lote("260901-001").getAttribute("aria-expanded")).toBe("true");
    expect(lote("260902-002").getAttribute("aria-expanded")).toBe("false");
  });

  it("el botón «atrás» del navegador también regresa a Recibidos", async () => {
    const user = await abrirRecibidos();
    await user.click(lote("260901-001"));
    await user.click(screen.getByRole("link", { name: "Ver" }));
    await user.click(screen.getByRole("button", { name: "atras-del-navegador" }));
    expect(screen.getByTestId("ruta").textContent).toBe("/garantias?tab=recibidos");
    expect(lote("260901-001").getAttribute("aria-expanded")).toBe("true");
  });

  it("el Historial agrupa todas las garantías de un cliente en una sola línea desplegable", async () => {
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);
    act(() => {
      agregar({ ...garantia("hist1", "o1"), status: "entregado", imeiManual: undefined, reason: "Cambio de pantalla" });
      agregar({ ...garantia("hist2", "o2"), status: "devuelto", imeiManual: undefined, reason: "Reembolso" });
    });
    await user.click(screen.getByRole("button", { name: /^Historial/ }));
    const grupo = screen.getByRole("button", { name: /Camilo - Cartagena/ });
    expect(grupo.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("GAR-hist1")).toBeNull();
    expect(screen.queryByText("GAR-hist2")).toBeNull();

    await user.click(grupo);
    expect(screen.getByText("GAR-hist1")).toBeTruthy();
    expect(screen.getByText("GAR-hist2")).toBeTruthy();
    expect(grupo.getAttribute("aria-expanded")).toBe("true");
  });

  it("entrar desde el menú (sin pestaña) siempre empieza en «Recibir» y con lotes cerrados", async () => {
    sessionStorage.setItem("garantias:lotes-abiertos", JSON.stringify(["pedido:o1"]));
    render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);
    expect(screen.queryByText(/Pedido PED-260901-001/)).toBeNull(); // no está en Recibidos
    await userEvent.setup().click(screen.getByRole("button", { name: /^Recibidos/ }));
    expect(lote("260901-001").getAttribute("aria-expanded")).toBe("false");
  });

  it("abrir directamente una dirección con pestaña (p. ej. al volver) muestra esa pestaña", () => {
    entrada = "/garantias?tab=recibidos";
    render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);
    expect(lote("260901-001")).toBeTruthy();
  });
});

describe("Garantías Emerald · navegación y recepción", () => {
  it("mantiene seis pestañas, estadísticas y las opciones de recepción", async () => {
    const user = userEvent.setup();
    render(<Almacen />);
    const nav = screen.getByRole("navigation", { name: "Etapas de la gestión de garantías" });
    expect(within(nav).getAllByRole("button")).toHaveLength(6);
    const stats = screen.getByRole("button", { name: "Ver estadísticas" });
    expect(stats.getAttribute("aria-expanded")).toBe("false");
    await user.click(stats);
    expect(screen.getByRole("heading", { name: "Estadísticas de garantías" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Ocultar estadísticas" }));
    expect(screen.getByRole("button", { name: "Apagado / sin serial" })).toBeTruthy();
    expect(screen.getByRole("button", { name: i18n.t("warranty.oneByOne") })).toBeTruthy();
    expect(screen.getByRole("button", { name: i18n.t("warranty.byLot") })).toBeTruthy();
    const styles = readFileSync("src/pages/garantias/warranty-emerald.css", "utf8");
    expect(styles).toContain("#176b40");
    expect(styles).toContain("#79d99a");
    expect(styles).toContain("overflow-x:auto");
  });
});
