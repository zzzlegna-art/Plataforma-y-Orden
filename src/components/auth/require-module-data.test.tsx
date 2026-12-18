// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModuleDataContext } from "@/store/contexts";
import { RequireModuleData } from "./require-module-data";

afterEach(cleanup);
describe("barrera de datos del módulo", () => {
  it("no monta operaciones sobre datos parciales y permite recuperar una carga fallida", async () => {
    const load = vi.fn().mockResolvedValue(false);
    const view = render(<ModuleDataContext.Provider value={{coverage:"panel",ensureOperational:load}}>
      <RequireModuleData><p>Operación privada</p></RequireModuleData>
    </ModuleDataContext.Provider>);
    expect(screen.queryByText("Operación privada")).toBeNull();
    await waitFor(()=>expect(screen.getByRole("alert")).toBeTruthy());
    load.mockResolvedValue(true);
    fireEvent.click(screen.getByRole("button",{name:"Reintentar carga"}));
    await waitFor(()=>expect(load).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Operación privada")).toBeNull();
    view.rerender(<ModuleDataContext.Provider value={{coverage:"full",ensureOperational:load}}>
      <RequireModuleData><p>Operación privada</p></RequireModuleData>
    </ModuleDataContext.Provider>);
    expect(screen.getByText("Operación privada")).toBeTruthy();
  });
  it("monta el panel sin pedir el inventario diferido", () => {
    const load = vi.fn();
    render(<ModuleDataContext.Provider value={{coverage:"panel",ensureOperational:load}}>
      <RequireModuleData panel><p>Panel</p></RequireModuleData>
    </ModuleDataContext.Provider>);
    expect(screen.getByText("Panel")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  });
});
