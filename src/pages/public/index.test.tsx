// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import PublicLanding from "./index";

let desktop = false;
beforeEach(() => {
  desktop = false;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(min-width: 761px)" ? desktop : false,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
});
afterEach(cleanup);
const show = () => render(<ThemeProvider attribute="class"><MemoryRouter><PublicLanding/></MemoryRouter></ThemeProvider>);

describe("portada pública Emerald", () => {
  it("presenta la marca horizontal, seis módulos conectados, cuatro beneficios y un único acceso móvil", () => {
    const {container}=show();
    expect(screen.getByRole("heading",{name:"Gestión operativa en un solo lugar.",level:1})).toBeTruthy();
    expect(screen.getAllByRole("link",{name:"Iniciar sesión"})).toHaveLength(1);
    expect(screen.getByRole("link",{name:"Iniciar sesión"}).getAttribute("href")).toBe("/login");
    expect(container.querySelectorAll(".nx-mobile-brand-art")).toHaveLength(1);
    expect(container.querySelector(".nx-mobile-brand-art source")?.getAttribute("srcset")).toBe("/branding/nexora-horizontal-light.svg?v=ribbon-hd-20261211");
    expect(container.querySelectorAll(".nx-mobile-node")).toHaveLength(6);
    expect(container.querySelectorAll(".nx-mobile-core")).toHaveLength(1);
    expect(container.querySelectorAll(".nx-mobile-features article")).toHaveLength(4);
    for (const label of ["Eficiencia","Control","Seguridad","Trazabilidad"]) expect(screen.getByRole("heading",{name:label})).toBeTruthy();
    expect(screen.getByText("Acceso exclusivo para personal autorizado.")).toBeTruthy();
    expect(container.querySelector(".nx-desktop-home")).toBeNull();
  });
  it("abre el menú compacto, conserva navegación y permite cerrarlo con Escape", () => {
    const {container}=show();
    const root=container.querySelector(".nx-mobile-home") as HTMLDivElement;
    root.scrollTo=vi.fn();
    const button=screen.getByRole("button",{name:"Abrir menú"});
    expect(screen.queryByRole("navigation",{name:"Navegación de Inicio"})).toBeNull();
    fireEvent.click(button);
    const nav=screen.getByRole("navigation",{name:"Navegación de Inicio"});
    expect(button.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(within(nav).getByRole("link",{name:"Módulos"}));
    expect(root.scrollTo).toHaveBeenCalledOnce();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(container.querySelector("#modulos"));
    fireEvent.click(button);
    fireEvent.keyDown(button,{key:"Escape"});
    expect(screen.queryByRole("navigation",{name:"Navegación de Inicio"})).toBeNull();
    expect(document.activeElement).toBe(button);
  });
  it("preserva el componente de escritorio desde 761px y su navegación original", () => {
    desktop=true;
    const {container}=show();
    expect(container.querySelector(".nx-mobile-home")).toBeNull();
    expect(container.querySelector(".nx-desktop-home")).toBeTruthy();
    expect(container.querySelectorAll(".nx-desk-node")).toHaveLength(6);
    expect(container.querySelectorAll(".nx-desk-features article")).toHaveLength(4);
    expect(screen.getByRole("navigation",{name:"Navegación de Inicio"})).toBeTruthy();
    expect(screen.queryByRole("button",{name:"Abrir menú"})).toBeNull();
    expect(screen.getByRole("link",{name:"Iniciar sesión"}).getAttribute("href")).toBe("/login");
  });
  it("no publica datos ni campos de autenticación antes de abrir el acceso", () => {
    const {container}=show();
    expect(screen.queryByText(/GAR-\d+|\d{15}|@gmail\.com/)).toBeNull();
    expect(container.querySelector("input[type=password]")).toBeNull();
    expect(container.querySelector("table")).toBeNull();
  });
});
