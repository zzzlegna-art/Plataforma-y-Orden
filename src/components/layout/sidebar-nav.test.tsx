// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
const permissions = vi.hoisted(() => ({ can: vi.fn((_permission: string) => true) }));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => permissions }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/shared/platform-guide", () => ({ PlatformGuide: () => <button>Guía de Nexora</button> }));
vi.mock("@/components/shared/install-app-button", () => ({ InstallAppButton: () => <button>Instalar aplicación</button> }));
import { SidebarNav } from "./sidebar-nav";
afterEach(() => {cleanup(); permissions.can.mockImplementation(() => true);});
describe("Barra lateral esmeralda compartida", () => {
  it("conserva todas las rutas, selección y herramientas", () => {
    const {container} = render(<MemoryRouter initialEntries={["/panel"]}><SidebarNav/></MemoryRouter>);
    const nav = screen.getByRole("navigation", {name:"Navegación principal"});
    expect(within(nav).getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/panel","/recepcion","/inventario","/seriales","/pedidos","/clientes","/garantias","/administracion"]);
    expect(screen.getByRole("link", {name:"nav.dashboard"}).getAttribute("aria-current")).toBe("page");
    expect(container.querySelector(".nx-sidebar-emerald")).toBeTruthy();
    expect(screen.getByRole("button",{name:"Guía de Nexora"})).toBeTruthy();
    expect(screen.getByRole("button",{name:"Instalar aplicación"})).toBeTruthy();
  });
  it("conserva permisos y cierra el menú móvil al navegar", () => {
    permissions.can.mockImplementation(permission => permission !== "receptions.manage");
    const close = vi.fn();
    render(<MemoryRouter><SidebarNav onNavigate={close}/></MemoryRouter>);
    expect(screen.queryByRole("link",{name:"nav.receptions"})).toBeNull();
    expect(screen.queryByRole("link",{name:"nav.admin"})).toBeNull();
    fireEvent.click(screen.getByRole("link",{name:"nav.inventory"}));
    expect(close).toHaveBeenCalledTimes(1);
  });
});
