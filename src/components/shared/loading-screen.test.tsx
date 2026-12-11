// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LoadingScreen } from "./loading-screen";
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("Pantalla de carga Ribbon", () => {
  it("muestra un único círculo y la etapa real, sin una segunda barra o lista de indicadores", () => {
    const { container, rerender } = render(<LoadingScreen message="Cargando inventario…" phase="connection" />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelectorAll(".nx-loading-premium__loader")).toHaveLength(1);
    expect(container.querySelectorAll(".nx-loading-motion__arc")).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("list", { name: "Etapas de inicio" })).toBeNull();
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(screen.getByText("Conectando con NEXORA…")).toBeTruthy();
    rerender(<LoadingScreen message="Cargando inventario…" phase="inventory" />);
    expect(screen.getByText("Cargando inventario…")).toBeTruthy();
    expect(status.getAttribute("data-measured")).toBe("false");
    rerender(<LoadingScreen message="Cargando inventario…" phase="modules" />);
    expect(screen.getByText("Preparando módulos…")).toBeTruthy();
    rerender(<LoadingScreen message="Cargando inventario…" phase="finish" />);
    expect(screen.getByText("Finalizando inicio…")).toBeTruthy();
    expect(screen.queryByText(/%$/)).toBeNull();
  });
  it("calcula el porcentaje de grupos reales y conserva los contadores", () => {
    const progress = { completed: 16, total: 17, receivedRows: 49976, readingSettings: false };
    const { container, rerender } = render(<LoadingScreen message="Cargando inventario…" phase="inventory" inventoryProgress={progress} />);
    expect(screen.getByText("94%")).toBeTruthy();
    expect(screen.getByText("16 de 17")).toBeTruthy();
    expect(screen.getByText("grupos preparados")).toBeTruthy();
    expect(screen.getByText((49976).toLocaleString("es-CO"))).toBeTruthy();
    expect(screen.getByText("registros recibidos")).toBeTruthy();
    const arc = container.querySelector<SVGCircleElement>(".nx-loading-motion__arc")!;
    expect(arc.style.strokeDasharray).toContain(String(100 * 16 / 17));
    rerender(<LoadingScreen message="Cargando inventario…" phase="inventory" inventoryProgress={{ ...progress, completed: 17, readingSettings: true }} />);
    expect(screen.getByText("100%")).toBeTruthy();
    expect(screen.getByText("Consultando configuración del sistema…")).toBeTruthy();
    expect(arc.style.strokeDasharray).toBe("100 0");
    rerender(<LoadingScreen message="Cargando inventario…" phase="modules" inventoryProgress={progress} />);
    expect(screen.queryByText("grupos preparados")).toBeNull();
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(screen.getByText("Preparando módulos…")).toBeTruthy();
  });
  it("no inventa porcentaje cuando no se conoce el total", () => {
    const { rerender } = render(<LoadingScreen message="Cargando inventario…" phase="inventory" inventoryProgress={{ completed: 0, total: 0, receivedRows: 0, readingSettings: false }} />);
    expect(screen.queryByText(/%$/)).toBeNull();
    rerender(<LoadingScreen message="Cargando inventario…" phase="inventory" inventoryProgress={{ completed: 0, total: 17, receivedRows: 0, readingSettings: false }} />);
    expect(screen.getByText("0%")).toBeTruthy();
  });
});
