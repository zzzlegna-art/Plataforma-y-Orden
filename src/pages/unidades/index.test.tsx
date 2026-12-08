// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { emptyDb } from "@/lib/db";
import type { Db } from "@/lib/types";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/hooks/use-store", () => ({ useStore: () => ({ db: state.db }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/shared/serial-scan-input", () => ({
  SerialScanInput: ({ onScan }: { onScan: (serial: string) => void }) =>
    <button onClick={() => onScan("SERIAL-002")}>Simular escaneo</button>,
}));
vi.mock("./UnitDetailSheet", () => ({
  UnitDetailSheet: ({ unitId }: { unitId: string | null }) =>
    unitId ? <p>Ficha seleccionada: {unitId}</p> : null,
}));

import Unidades from "./index";

beforeAll(async () => {
  const es = JSON.parse(readFileSync("public/locales/es.json", "utf8"));
  await i18n.use(initReactI18next).init({
    lng: "es", resources: { es: { translation: es } },
    keySeparator: false, nsSeparator: false, interpolation: { escapeValue: false },
  });
  window.matchMedia = vi.fn().mockImplementation(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
});
afterEach(cleanup);

const renderUnits = () => {
  const db: Db = emptyDb();
  const date = "2026-01-01T00:00:00.000Z";
  db.products.push({ id: "p1", sku: "IP13-128", name: "iPhone 13", minStock: 0, isActive: true, createdAt: date, updatedAt: date });
  db.units.push(
    { id: "u1", productId: "p1", serial: "SERIAL-001", status: "en_bodega", condition: "nuevo", receivedAt: date, createdBy: "user" },
    { id: "u2", productId: "p1", serial: "SERIAL-002", status: "vendido", condition: "seminuevo", receivedAt: date, createdBy: "user" },
    { id: "u3", productId: "p1", serial: "SERIAL-001", status: "en_bodega", condition: "seminuevo", receivedAt: date, createdBy: "user" },
  );
  state.db = db;
  render(<I18nextProvider i18n={i18n}><MemoryRouter><Unidades embedded /></MemoryRouter></I18nextProvider>);
  return db;
};

describe("Seriales · listado compacto", () => {
  it("elimina el panel de control, conserva todos los estados y deja los filtros adicionales cerrados", () => {
    renderUnits();
    expect(screen.queryByText("Control inteligente de inventario")).toBeNull();
    expect(screen.queryByLabelText("Consulta adicional")).toBeNull();
    expect(screen.getByRole("button", { name: /Más filtros/ }).getAttribute("aria-expanded")).toBe("false");
    expect(within(screen.getByLabelText(i18n.t("common.status"))).getAllByRole("option")).toHaveLength(9);
    expect(within(screen.getByRole("table")).getAllByText("SERIAL-001")).toHaveLength(2);
  });

  it("filtra duplicados sin modificar datos, y escanear restablece filtros y abre la ficha", () => {
    const db = renderUnits();
    fireEvent.click(screen.getByRole("button", { name: /Más filtros/ }));
    fireEvent.change(screen.getByLabelText("Consulta adicional"), { target: { value: "duplicados" } });
    expect(within(screen.getByRole("table")).queryByText("SERIAL-002")).toBeNull();
    expect(within(screen.getByRole("table")).getAllByText("SERIAL-001")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText(i18n.t("common.status")), { target: { value: "en_bodega" } });
    fireEvent.click(screen.getByRole("button", { name: "Simular escaneo" }));
    expect(screen.getByText("Ficha seleccionada: u2")).toBeTruthy();
    expect(within(screen.getByRole("table")).getByText("SERIAL-002")).toBeTruthy();
    expect(within(screen.getByRole("table")).queryByText("SERIAL-001")).toBeNull();
    expect(db.units.map(u => u.status)).toEqual(["en_bodega", "vendido", "en_bodega"]);
  });
});

describe("Seriales Emerald", () => {
  it("conserva una ficha, los filtros y el historial con estilos propios de ambos temas", () => {
    const list = readFileSync("src/pages/unidades/index.tsx","utf8");
    const detail = readFileSync("src/pages/unidades/UnitDetailSheet.tsx","utf8");
    const styles = readFileSync("src/pages/unidades/serial-emerald.css","utf8");
    expect(list.match(/<UnitDetailSheet /g)).toHaveLength(1);
    expect(list.match(/<SerialScanInput /g)).toHaveLength(1);
    expect(detail).toContain("nx-emerald-dialog nx-unit-emerald-sheet");
    expect(detail).toContain('aria-label="Historial del serial"');
    expect(styles).toContain("--ser-accent:#176b40");
    expect(styles).toContain("--ser-accent:#79d99a");
  });
});
