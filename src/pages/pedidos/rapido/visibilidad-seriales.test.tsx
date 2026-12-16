// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { useMemo, useState } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/backend", () => ({ pullSerialSnapshot: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/nexora-archived-imei-trace", () => ({ getArchivedImeiTrace: vi.fn().mockResolvedValue(null) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn().mockResolvedValue({data:true,error:null}) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { emptyDb } from "@/lib/db";
import { luhnValido } from "@/lib/imei";
import * as XLSX from "xlsx-js-style";
import { pullSerialSnapshot } from "@/lib/backend";
import type { Db, Unit } from "@/lib/types";
import { AppContext, type AppValue } from "@/store/contexts";
import PedidoRapido from "./index";
import { NEXT_SESSION_KEY } from "@/lib/next-workspaces";
import { createOperationDraft, currentDraftScope } from "@/lib/operation-drafts";
import { isRapidExcelCapture, type RapidExcelCapture } from "@/lib/order-recovery";
import { quickOrderDraftKey, readQuickOrderDraft, writeQuickOrderDraft, clearConfirmedQuickOrderDraft } from "@/lib/quick-order-draft";

const seriales = Array.from({ length: 5 }, (_, i) => "35000000000000" + i);
const initialDb = (withColors = false): Db => {
  const db = emptyDb();
  db.customers.push({
    id: "buyer", name: "Iphone America", isActive: true,
    categoriaMayorista: "celulares", createdAt: "2026-01-01",
  });
  db.products.push({
    id: "phone", name: "iPhone 13 128 GB", sku: "IP13-128", categoria: "celular",
    minStock: 0, isActive: true, createdAt: "2026-01-01", updatedAt: "2026-01-01",
  });
  if (withColors) db.products[0].colorVariants = [{ color: "Negro" }, { color: "Azul" }];
  db.units.push(...seriales.map((serial, index): Unit => ({
    id: "u" + index, productId: "phone", serial,
    condition: "seminuevo", status: "en_bodega",
    receivedAt: "2026-01-01", createdBy: "admin",
  })));
  return db;
};

const Almacen = ({ withColors = false, excel = false }: { withColors?: boolean; excel?: boolean }) => {
  const [db] = useState(() => initialDb(withColors));
  const store = useMemo<AppValue>(() => ({
    db, ready: true, role: "admin", user: {
      id: "admin", email: "admin@example.com", fullName: "Admin", role: "admin",
    },
    run: vi.fn(), aplicarCambios: vi.fn(), refrescar: vi.fn(), login: vi.fn(), logout: vi.fn(),
  }), [db]);
  return (
    <AppContext.Provider value={store}>
      <MemoryRouter initialEntries={[excel ? "/pedidos/rapido?excel=1" : "/pedidos/rapido"]}>
        <PedidoRapido />
      </MemoryRouter>
    </AppContext.Provider>
  );
};

beforeAll(async () => {
  const es = JSON.parse(readFileSync("public/locales/es.json", "utf8")) as Record<string, string>;
  await i18n.use(initReactI18next).init({
    lng: "es", resources: { es: { translation: es } },
    keySeparator: false, nsSeparator: false,
    interpolation: { escapeValue: false },
  });
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(),
  }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn().mockReturnValue(false);
  Element.prototype.releasePointerCapture = vi.fn();
});
const readCapture = () => {
  const scope = currentDraftScope("admin", "quick-order", "new")!;
  const journal=createOperationDraft({scope,validate:(v:unknown):v is {orderId:string;data:RapidExcelCapture}=>!!v&&typeof v==="object"&&typeof (v as {orderId?:unknown}).orderId==="string"&&isRapidExcelCapture((v as {data?:unknown}).data)});
  const result=journal.read();
  if(result.status!=="restored")throw Error("Expected recovered capture");
  return result.snapshot.payload.data;
};
beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL","https://fixture.supabase.co");
  window.localStorage.clear();
  window.sessionStorage.setItem(NEXT_SESSION_KEY, "1");
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.unstubAllEnvs();
});

describe("Pedido rápido · visibilidad de seriales", () => {
  it("reserva la mayor parte del ancho al listado y conserva scroll interno accesible", () => {
    const css = readFileSync("src/pages/pedidos/rapido/pedido-rapido.css", "utf8");
    expect(css).toContain("grid-template-columns: minmax(255px, 290px) minmax(0, 1fr)");
    expect(css).toContain("repeat(auto-fill, minmax(min(100%, 10.5rem), 1fr))");
    expect(css).toContain(".nx-quick-serial-chip {");
    expect(css).toContain(".nx-quick-chip-copy {");
    expect(css).toContain(".nx-quick-chip-remove {");
    expect(css).not.toContain("320px");
    expect(css).toContain("max-height: min(74vh, 780px)");
    expect(css).toContain("@media(max-width:980px)");
    expect(css).toContain(".nx-quick-confirm-bar {");
    expect(css).toContain("position: static;");
    expect(css).toMatch(/\.nx-quick-compact \.nx-quick-group\s*\{[^}]*flex:0 0 auto/);
    expect(css).toMatch(/\.nx-quick-compact \.nx-quick-imei\s*\{[^}]*white-space:normal/);
    expect(css).toMatch(/\.nx-quick-compact \.nx-quick-confirm-bar\s*\{[^}]*position:static/);
  });

  it("muestra cinco IMEI agrupados de forma compacta, permite copiar y quitar sin cambiar el flujo", async () => {
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);
    // Abrir el select real por teclado: evita la captura de puntero simulada de jsdom.
    const clienteSelect = screen.getByRole("combobox");
    clienteSelect.focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Iphone America" }));
    const scanner = screen.getByPlaceholderText("Escanea IMEI y presiona Enter");
    for (const serial of seriales) {
      await user.type(scanner, serial + "{Enter}");
    }

    const list = screen.getByRole("region", { name: "Seriales agrupados por referencia" });
    expect(within(list).getAllByRole("button", { name: /Copiar serial/ })).toHaveLength(5);
    expect(within(list).getAllByRole("button", { name: /Quitar serial/ })).toHaveLength(5);
    expect(within(list).getByText("iPhone 13 128 GB")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Pedido rápido por seriales" })).toBeTruthy();
    expect(screen.queryByText("NEXORA / FLUJO DE ALTA VELOCIDAD")).toBeNull();
    for (const serial of seriales) {
      expect(within(list).getByText(serial)).toBeTruthy();
    }
    expect(screen.getByText("5", { selector: ".nx-quick-summary strong" })).toBeTruthy();
    expect(screen.queryByText("Borrador guardado en este dispositivo")).toBeNull();
    expect(screen.queryByText("Al confirmar se crea el pedido y queda preparado, pendiente de despacho.")).toBeNull();
    expect(screen.getByRole("button", { name: "Descartar borrador" })).toBeTruthy();
    expect(screen.getByText("1", { selector: ".nx-quick-summary strong" })).toBeTruthy();

    await user.click(within(list).getByRole("button", { name: "Quitar serial " + seriales[0] }));
    expect(within(list).queryByText(seriales[0])).toBeNull();
    expect(within(list).getAllByRole("button", { name: /Quitar serial/ })).toHaveLength(4);
    expect(screen.getByText("4", { selector: ".nx-quick-summary strong" })).toBeTruthy();
  });

  it("solicita color y cantidad una vez, completa el lote y pregunta de nuevo", async () => {
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><Almacen withColors /></I18nextProvider>);
    // Abrir el select real por teclado: evita la captura de puntero simulada de jsdom.
    const clienteSelect = screen.getByRole("combobox");
    clienteSelect.focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Iphone America" }));
    await user.type(screen.getByPlaceholderText("Escanea IMEI y presiona Enter"), seriales[0] + "{Enter}");
    const config = screen.getByLabelText("Configurar lote de color");
    within(config).getByRole("combobox").focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Negro" }));
    const qty = within(config).getByRole("spinbutton");
    await user.clear(qty);
    await user.type(qty, "2");
    await user.click(within(config).getByRole("button", { name: "Iniciar lote" }));
    expect(screen.getByText("Faltan 1 IMEI de este color.")).toBeTruthy();
    await user.type(screen.getByPlaceholderText("Escanea IMEI y presiona Enter"), seriales[1] + "{Enter}");
    expect(screen.queryByLabelText("Lote de color activo")).toBeNull();
    expect(readCapture().quick.serials).toEqual(
      seriales.slice(0, 2).map(serial => ({ serial, color: "Negro" })));
    await user.type(screen.getByPlaceholderText("Escanea IMEI y presiona Enter"), seriales[2] + "{Enter}");
    const next = screen.getByLabelText("Configurar lote de color");
    within(next).getByRole("combobox").focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Azul" }));
    await user.click(within(next).getByRole("button", { name: "Iniciar lote" }));
    expect(readCapture().quick.serials[2]).toEqual({ serial: seriales[2], color: "Azul" });
  });
});

describe("Pedido rápido · autoguardado", () => {
  it("recupera cliente, IMEI y color tras desmontar y volver a abrir la pantalla", async () => {
    const user = userEvent.setup();
    const first = render(<I18nextProvider i18n={i18n}><Almacen withColors /></I18nextProvider>);
    // Abrir el select real por teclado: evita la captura de puntero simulada de jsdom.
    const clienteSelect = screen.getByRole("combobox");
    clienteSelect.focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Iphone America" }));
    await user.type(screen.getByPlaceholderText("Escanea IMEI y presiona Enter"), seriales[0] + "{Enter}");
    const config = screen.getByLabelText("Configurar lote de color");
    within(config).getByRole("combobox").focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", { name: "Negro" }));
    const qty = within(config).getByRole("spinbutton");
    await user.clear(qty);
    await user.type(qty, "3");
    await user.click(within(config).getByRole("button", { name: "Iniciar lote" }));
    expect(readCapture().quick.serials).toEqual([{ serial: seriales[0], color: "Negro" }]);
    first.unmount();
    render(<I18nextProvider i18n={i18n}><Almacen withColors /></I18nextProvider>);
    expect(screen.queryByText("Borrador recuperado")).toBeNull();
    expect(screen.getByRole("button", { name: "Descartar borrador" })).toBeTruthy();
    expect(screen.getByText(seriales[0])).toBeTruthy();
    expect(readCapture().quick.customerId).toBe("buyer");
    expect(screen.getByText("Faltan 2 IMEI de este color.")).toBeTruthy();
    await user.type(screen.getByPlaceholderText("Escanea IMEI y presiona Enter"), seriales[1] + "{Enter}");
    expect(screen.getByText("Faltan 1 IMEI de este color.")).toBeTruthy();
  });

  it("aísla usuarios y espacios Next, y solo elimina la captura confirmada", () => {
    const k1 = quickOrderDraftKey("admin", 1);
    const k2 = quickOrderDraftKey("admin", 2);
    const draft = { version: 1 as const, customerId: "buyer", serials: [{ serial: seriales[0], color: "Azul" }] };
    const newer = { ...draft, serials: [...draft.serials, { serial: seriales[1], color: "Negro" }] };
    expect(writeQuickOrderDraft(k1, draft)).toBe(true);
    expect(writeQuickOrderDraft(k2, newer)).toBe(true);
    expect(readQuickOrderDraft(quickOrderDraftKey("otro", 1)).status).toBe("empty");
    expect(clearConfirmedQuickOrderDraft(k2, draft)).toBe(false);
    expect(clearConfirmedQuickOrderDraft(k1, draft)).toBe(true);
    expect(readQuickOrderDraft(k1).status).toBe("empty");
    expect(readQuickOrderDraft(k2).draft).toEqual(newer);
  });

  it("no borra el borrador si el navegador bloquea su almacenamiento", () => {
    const blocked = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: vi.fn() };
    const key = quickOrderDraftKey("admin", 1);
    const draft = { version: 1 as const, customerId: "buyer", serials: [{ serial: seriales[0] }] };
    expect(readQuickOrderDraft(key, blocked).status).toBe("unavailable");
    expect(writeQuickOrderDraft(key, draft, blocked)).toBe(false);
    expect(clearConfirmedQuickOrderDraft(key, draft, blocked)).toBe(false);
    expect(blocked.removeItem).not.toHaveBeenCalled();
  });
});

describe("Pedido desde Excel · recepción automática", () => {
  it("valida un IMEI ausente como listo para recibir sin cambiar de modo y exige confirmación física", async () => {
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><Almacen excel /></I18nextProvider>);
    expect(screen.getByLabelText("Recepción automática activada")).toBeTruthy();
    expect(screen.queryByRole("button", {name:/Tradicional/})).toBeNull();
    // Abrir el select real por teclado: evita la captura de puntero simulada de jsdom.
    const clienteSelect = screen.getByRole("combobox");
    clienteSelect.focus();
    await user.keyboard("{ArrowDown}");
    await user.click(await screen.findByRole("option", {name:"Iphone America"}));
    const missing=Array.from({length:10},(_,digit)=>"35600000000001"+digit).find(luhnValido)!;
    const workbook=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([
      ["Referencia","IMEI","Condición"],["IP13-128",missing,"Seminuevo"],["IP13-128",seriales[0],"Seminuevo"]
    ]),"Pedido");
    const bytes=XLSX.write(workbook,{bookType:"xlsx",type:"array"}) as ArrayBuffer;
    const file=new File([bytes],"pedido-prueba.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes});
    await user.upload(screen.getByLabelText("Archivo Excel"),file);
    expect(await screen.findByText("Listo para recibir")).toBeTruthy();
    expect(screen.getByText("Disponible")).toBeTruthy();
    expect(pullSerialSnapshot).toHaveBeenCalledWith(missing);
    expect(screen.queryByText(/IMEI no encontrado en el inventario disponible/)).toBeNull();
    const confirm=screen.getByRole("button",{name:"Confirmar recepción y pedido"}) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await user.click(screen.getByRole("checkbox",{name:/Confirmo que los equipos están físicamente/}));
    expect(confirm.disabled).toBe(false);
    expect(readCapture().excel.rows).toHaveLength(2);
    cleanup();
    render(<I18nextProvider i18n={i18n}><Almacen excel /></I18nextProvider>);
    expect(await screen.findByText("pedido-prueba.xlsx")).toBeTruthy();
    expect(screen.queryByRole("checkbox",{name:/Confirmo que los equipos están físicamente/})).toBeNull();
    expect(readCapture().excel.rows.map(r=>r.serial)).toEqual([missing,seriales[0]]);
  });
  it("no limita la comprobación de equipos ausentes a 40",()=>{
    const source=readFileSync("src/pages/pedidos/rapido/index.tsx","utf8");
    expect(source).toContain("const batch = missing;");
    expect(source).not.toContain("missing.slice(0,40)");
  });
});

describe("Pedido rápido · Emerald",()=>{
  it("activa la capa visual y mantiene los accesos de captura e importación", async()=>{
    const user=userEvent.setup();
    const {container}=render(<I18nextProvider i18n={i18n}><Almacen /></I18nextProvider>);
    expect(container.querySelector(".nx-quick-emerald")).toBeTruthy();
    expect(screen.getByRole("heading",{name:"Pedido rápido por seriales"})).toBeTruthy();
    expect(screen.getByPlaceholderText("Escanea IMEI y presiona Enter")).toBeTruthy();
    const toggle=screen.getByRole("button",{name:"Abrir importación"});
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle);
    expect(screen.getByLabelText("Recepción automática activada")).toBeTruthy();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });
  it("reutiliza la paleta y conserva el listado y el pie sin superposición",()=>{
    const css=readFileSync("src/pages/pedidos/rapido/quick-emerald.css","utf8");
    expect(css).toContain("#176b40");
    expect(css).toContain("#79d99a");
    expect(css).toContain("linear-gradient(115deg,#258044,#115e3a)");
    expect(css).toContain("position:static");
  });
});
