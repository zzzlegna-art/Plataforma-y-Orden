// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LoadingScreen } from "./loading-screen";
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe("Pantalla de carga Emerald", () => {
  it("muestra un solo indicador circular y estados reales sin barra de progreso", () => {
    const { container, rerender, unmount } = render(<LoadingScreen message="Cargando inventario…" phase="connection" />);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelectorAll(".nx-loading-premium__loader")).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(container.querySelectorAll(".nx-loading-motion__arc")).toHaveLength(1);
    expect(screen.getByText("Conectando con NEXORA…")).toBeTruthy();
    const stages = within(screen.getByRole("list", { name: "Etapas de inicio" })).getAllByRole("listitem");
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["current", "pending", "pending", "pending"]);
    rerender(<LoadingScreen message="Cargando inventario…" phase="inventory" />);
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["done", "current", "pending", "pending"]);
    expect(screen.getByText("Cargando inventario…")).toBeTruthy();
    rerender(<LoadingScreen message="Cargando inventario…" phase="modules" />);
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["done", "done", "current", "pending"]);
    expect(screen.getByText("Preparando módulos…")).toBeTruthy();
    rerender(<LoadingScreen message="Cargando inventario…" phase="finish" />);
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["done", "done", "done", "current"]);
    expect(screen.getByText("Finalizando inicio…")).toBeTruthy();
    unmount();
  });
});

describe("Progreso observado de inventario", () => {
  it("muestra grupos y registros reales y actualiza el mismo círculo", () => {
    const progress = { completed: 3, total: 17, receivedRows: 1234, readingSettings: false };
    const { container, rerender } = render(<LoadingScreen message="Cargando inventario…" phase="inventory" inventoryProgress={progress} />);
    expect(screen.getByText("3 de 17 grupos preparados")).toBeTruthy();
    expect(screen.getByText(/registros recibidos/)).toBeTruthy();
    expect(screen.getByText("En curso")).toBeTruthy();
    expect(screen.getByText("Completado")).toBeTruthy();
    const arc = container.querySelector<SVGCircleElement>(".nx-loading-motion__arc")!;
    expect(arc.style.strokeDasharray).toContain(String(100 * 3 / 17));
    rerender(<LoadingScreen message="Cargando inventario…" phase="inventory" inventoryProgress={{ ...progress, completed: 17, readingSettings: true }} />);
    expect(screen.getByText("17 de 17 grupos preparados")).toBeTruthy();
    expect(screen.getByText("Consultando configuración del sistema…")).toBeTruthy();
    expect(arc.style.strokeDasharray).toBe("100 0");
    rerender(<LoadingScreen message="Cargando inventario…" phase="modules" inventoryProgress={progress} />);
    expect(screen.queryByText(/grupos preparados/)).toBeNull();
    expect(screen.getByText("Preparando módulos…")).toBeTruthy();
  });
});
