// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import PublicLanding from "./index";

window.matchMedia = vi.fn().mockImplementation(() => ({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn(),addListener:vi.fn(),removeListener:vi.fn()}));
afterEach(cleanup);
const show = () => render(<ThemeProvider attribute="class"><MemoryRouter><PublicLanding/></MemoryRouter></ThemeProvider>);
describe("portada pública Emerald", () => {
  it("presenta un solo símbolo, seis módulos y un acceso", () => {
    show();
    expect(screen.getByRole("heading",{name:"Gestión operativa en un solo lugar.",level:1})).toBeTruthy();
    expect(screen.getByRole("link",{name:"Iniciar sesión"}).getAttribute("href")).toBe("/login");
    expect(document.querySelectorAll(".nx-public-symbol")).toHaveLength(1);
    expect(document.querySelector(".nx-public-symbol img")?.getAttribute("src")).toBe("/branding/nexora-access-symbol-light.svg?v=ribbon-hd-20261211");
    expect(document.querySelectorAll(".nx-public-modules article")).toHaveLength(6);
    expect(screen.getByText("Acceso exclusivo para personal autorizado.")).toBeTruthy();
  });
  it("no publica datos ni campos de autenticación antes de abrir el acceso", () => {
    const {container}=show();
    expect(screen.queryByText(/GAR-\d+|\d{15}|@gmail\.com/)).toBeNull();
    expect(container.querySelector("input[type=password]")).toBeNull();
    expect(container.querySelector("table")).toBeNull();
  });
});
