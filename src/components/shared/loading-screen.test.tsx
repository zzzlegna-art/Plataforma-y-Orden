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
    const stages = within(screen.getByRole("list", { name: "Etapas de inicio" })).getAllByRole("listitem");
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["current", "pending", "pending", "pending"]);
    rerender(<LoadingScreen message="Cargando inventario…" phase="inventory" />);
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["done", "current", "pending", "pending"]);
    rerender(<LoadingScreen message="Cargando inventario…" phase="finish" />);
    expect(stages.map(s => s.getAttribute("data-state"))).toEqual(["done", "done", "done", "current"]);
    unmount();
  });
});
