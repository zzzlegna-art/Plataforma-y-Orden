// @vitest-environment jsdom
import { Suspense } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

let isAdmin = false;
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ isAdmin, can: (permission: string) => isAdmin || permission === "receptions.manage" }),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/components/shared/page-header", () => ({
  PageHeader: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock("../proveedores", () => ({
  default: () => <div>Directorio real de proveedores</div>,
}));
vi.mock("./UsersTab", () => ({ UsersTab: () => <div>Panel de usuarios</div> }));
vi.mock("./RolesTab", () => ({ RolesTab: () => <div>Matriz real de cuatro perfiles</div> }));
vi.mock("./CatalogsTab", () => ({ CatalogsTab: () => <div>Panel de catálogos</div> }));
vi.mock("./AuditTab", () => ({ AuditTab: () => <div>Bitácora privada</div> }));
vi.mock("./DataTab", () => ({ DataTab: () => <div>Datos privados</div> }));

import Administracion from "./index";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { can } from "@/lib/permissions";

const Admin = () => <Suspense fallback={<div>Cargando</div>}><Administracion /></Suspense>;

afterEach(() => { cleanup(); isAdmin = false; });

describe("Administración unifica el directorio de proveedores", () => {
  it("no duplica Proveedores en el menú y permite al bodeguero abrir Administración", async () => {
    expect(NAV_ITEMS.filter((item) => item.to === "/proveedores")).toHaveLength(0);
    expect(NAV_ITEMS.filter((item) => item.to === "/administracion")).toHaveLength(1);
    expect(can("bodeguero", NAV_ITEMS.find((item) => item.to === "/administracion")!.permission)).toBe(true);
    expect(can("bodeguero", "users.manage")).toBe(false);
  });

  it("un bodeguero ve solo proveedores, sin pestañas de usuarios ni auditoría", async () => {
    isAdmin = false;
    render(<MemoryRouter initialEntries={["/administracion?tab=users"]}><Admin /></MemoryRouter>);
    await screen.findByText("Directorio real de proveedores");
    expect(screen.getByRole("tab", { name: "admin.tabSuppliers" }).getAttribute("data-state")).toBe("active");
    expect(await screen.findByText("Directorio real de proveedores")).toBeTruthy();
    for (const tab of ["admin.tabUsers", "Roles y permisos", "Ciudades y sedes", "admin.tabCatalogs", "admin.tabAudit", "admin.tabData", "Monitoreo"]) {
      expect(screen.queryByRole("tab", { name: tab })).toBeNull();
    }
    expect(screen.queryByText("Panel de usuarios")).toBeNull();
    expect(screen.queryByText("Bitácora privada")).toBeNull();
  });

  it("un administrador puede abrir proveedores mediante enlace y volver a catálogos", async () => {
    isAdmin = true;
    render(<MemoryRouter initialEntries={["/administracion?tab=suppliers"]}><Admin /></MemoryRouter>);
    await screen.findByText("Directorio real de proveedores");
    expect(screen.getByRole("tab", { name: "admin.tabSuppliers" }).getAttribute("data-state")).toBe("active");
    expect(await screen.findByText("Directorio real de proveedores")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "admin.tabUsers" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Roles y permisos" })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("tab", { name: "admin.tabCatalogs" }));
    await screen.findByText("Panel de catálogos");
    expect(screen.getByRole("tab", { name: "admin.tabCatalogs" }).getAttribute("data-state")).toBe("active");
    expect(screen.getByText("Panel de catálogos")).toBeTruthy();
  });
});

describe("Matriz multisede informativa", () => {
  it("solamente Administrador accede a la pestaña Roles y permisos", async () => {
    isAdmin = true;
    const adminView = render(
      <MemoryRouter initialEntries={["/administracion?tab=roles"]}><Admin /></MemoryRouter>,
    );
    await screen.findByText("Matriz real de cuatro perfiles");
    expect(screen.getByText("Matriz real de cuatro perfiles")).toBeTruthy();
    adminView.unmount();

    isAdmin = false;
    render(<MemoryRouter initialEntries={["/administracion?tab=roles"]}><Admin /></MemoryRouter>);
    expect(screen.queryByRole("tab", { name: "Roles y permisos" })).toBeNull();
    expect(screen.queryByText("Matriz real de cuatro perfiles")).toBeNull();
    expect(await screen.findByText("Directorio real de proveedores")).toBeTruthy();
  });
});


describe("Administración Emerald", () => {
  it("conserva las siete secciones administrativas y elimina el encabezado repetido", async () => {
    isAdmin = true;
    const { container } = render(<MemoryRouter initialEntries={["/administracion"]}><Admin /></MemoryRouter>);
    await screen.findByText("Panel de usuarios");
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    expect(container.querySelector(".nx-admin-emerald")).toBeTruthy();
    expect(container.querySelector(".nx-admin-masthead-rail")).toBeNull();
    expect(container.querySelector(".nx-admin-masthead-footer")).toBeNull();
    const css = readFileSync("src/pages/administracion/administracion-emerald.css", "utf8");
    expect(css).toContain("#176b40");
    expect(css).toContain("#79d99a");
    expect(css).toContain("overflow-x:auto");
  });
});

describe("Centro de monitoreo", () => {
  it("permite al administrador abrir Monitoreo desde su enlace", async () => {
    isAdmin = true;
    render(<MemoryRouter initialEntries={["/administracion?tab=monitoring"]}><Admin /></MemoryRouter>);
    await screen.findByRole("region", { name: "Presupuesto mensual de tráfico" });
    expect(screen.getByRole("tab", { name: "Monitoreo" }).getAttribute("data-state")).toBe("active");
    expect(screen.getByRole("region", { name: "Presupuesto mensual de tráfico" })).toBeTruthy();
  });
  it("no admite el enlace de monitoreo para el bodeguero", async () => {
    render(<MemoryRouter initialEntries={["/administracion?tab=monitoring"]}><Admin /></MemoryRouter>);
    await screen.findByText("Directorio real de proveedores");
    expect(screen.queryByRole("tab", { name: "Monitoreo" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Presupuesto mensual de tráfico" })).toBeNull();
    expect(await screen.findByText("Directorio real de proveedores")).toBeTruthy();
  });
});

describe("Revocación de acceso a monitoreo", () => {
  it("desmonta inmediatamente las métricas cuando el administrador pierde el rol", async () => {
    isAdmin = true;
    const browser = <MemoryRouter initialEntries={["/administracion?tab=monitoring"]}><Admin /></MemoryRouter>;
    const view = render(browser);
    await screen.findByRole("region", { name: "Presupuesto mensual de tráfico" });
    expect(screen.getByRole("region", {name:"Presupuesto mensual de tráfico"})).toBeTruthy();
    isAdmin = false;
    view.rerender(<MemoryRouter initialEntries={["/administracion?tab=monitoring"]}><Admin /></MemoryRouter>);
    expect(screen.queryByRole("region", {name:"Presupuesto mensual de tráfico"})).toBeNull();
    expect(screen.queryByRole("tab", {name:"Monitoreo"})).toBeNull();
    expect(await screen.findByText("Directorio real de proveedores")).toBeTruthy();
  });
});
