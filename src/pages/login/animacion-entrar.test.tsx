// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { ThemeProvider } from "next-themes";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/backend", () => ({}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/pwa", () => ({
  instalacionPWA: {
    suscribir: () => () => {},
    getInstalada: () => false,
    getEnModoApp: () => false,
    getEvento: () => null,
    instalar: vi.fn(),
  },
}));

import { AppContext, type AppValue } from "@/store/contexts";
import Login from "./index";

const armarValue = (login: AppValue["login"]): AppValue => ({
  db: {} as AppValue["db"], ready: true, role: undefined, run: vi.fn(),
  aplicarCambios: vi.fn(), login, logout: vi.fn(), user: null,
});

const dibujar = (login: AppValue["login"]) =>
  render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider attribute="class" defaultTheme="light">
        <AppContext.Provider value={armarValue(login)}>
          <MemoryRouter initialEntries={["/login"]}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/panel" element={<p>Pantalla del panel</p>} />
            </Routes>
          </MemoryRouter>
        </AppContext.Provider>
      </ThemeProvider>
    </I18nextProvider>,
  );

beforeAll(async () => {
  const es = JSON.parse(readFileSync("public/locales/es.json", "utf8")) as Record<string, string>;
  await i18n.use(initReactI18next).init({ lng: "es", resources: { es: { translation: es } }, keySeparator: false, nsSeparator: false, interpolation: { escapeValue: false } });
  window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
});
afterEach(cleanup);

describe("Login · identidad premium y desplazamiento vertical", () => {
  it("conserva el formulario funcional y permite scroll sin cortar la pantalla de acceso", () => {
    dibujar(vi.fn().mockResolvedValue({ ok: false }));
    const scroll = document.querySelector(".nx-login-scroll");
    expect(scroll).toBeTruthy();
    expect(scroll?.classList.contains("overflow-hidden")).toBe(false);
    expect(document.querySelector(".nx-login-stage")).toBeTruthy();
    expect(document.querySelector(".nx-login-story")).toBeTruthy();
    expect(screen.getByLabelText("Módulos conectados en Nexora")).toBeTruthy();
    expect(document.querySelectorAll(".nx-login-module")).toHaveLength(4);
    expect(screen.getByRole("heading", { name: "Inicia sesión", level: 1 })).toBeTruthy();
    expect(screen.queryByText("guide.firstTime")).toBeNull();
    expect(screen.getByRole("button", { name: /Guía de Nexora/i })).toBeTruthy();
    expect(screen.getByLabelText(/correo/i)).toBeTruthy();
    expect(screen.getByLabelText(/contraseña/i, { selector: "input" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cambiar tema" })).toBeTruthy();
    const styles = readFileSync("src/pages/login/login-premium.css", "utf8");
    expect(styles).toMatch(/height:\s*100dvh/);
    expect(styles).toMatch(/overflow-y:\s*auto\s*!important/);
    expect(styles).toMatch(/@media\s*\(max-height:\s*680px\)/);
    expect(styles).toContain("html.dark .nx-login-premium.nx-login-emerald");
    expect(styles).toContain("--nx-hero-ink:#14251d");
    expect(styles).toContain("--nx-hero-ink:#edf6ef");
    expect(styles).toMatch(/@media\s*\(min-width:821px\)/);
  });
});

describe("Login · al entrar bien, pasa a la app (con la animación cuando el navegador la soporta)", () => {
  it("con credenciales correctas, termina mostrando el panel", async () => {
    const user = userEvent.setup();
    dibujar(vi.fn().mockResolvedValue({ ok: true }));

    await user.type(screen.getByLabelText(/correo/i), "bod@x.com");
    await user.type(screen.getByLabelText(/contraseña/i, { selector: "input" }), "secreta123");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByText("Pantalla del panel")).toBeTruthy();
  });

  it("con credenciales incorrectas, se queda en el login (no navega)", async () => {
    const user = userEvent.setup();
    dibujar(vi.fn().mockResolvedValue({ ok: false, error: "errors.invalidCredentials" }));

    await user.type(screen.getByLabelText(/correo/i), "bod@x.com");
    await user.type(screen.getByLabelText(/contraseña/i, { selector: "input" }), "mala");
    await user.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByText(/inválid|incorrect/i)).toBeTruthy();
    expect(screen.queryByText("Pantalla del panel")).toBeNull();
  });
});

describe("Login · referencia visual de escritorio",()=>{
  it("conserva solo el lema aprobado y usa los recursos oficiales",()=>{
    dibujar(vi.fn().mockResolvedValue({ok:false}));
    expect(screen.getByRole("heading",{name:"Todo conectado."})).toBeTruthy();
    expect(screen.queryByText("Todo en orden.")).toBeNull();
    expect(document.querySelector('.nx-login-desktop-logo img')?.getAttribute("src")).toContain("/branding/nexora-horizontal-light.png");
    expect(document.querySelector(".nx-login-pedestal")).toBeNull();
    expect(document.querySelector(".nx-login-network-orbit")).toBeNull();
    expect(document.querySelector(".nx-login-network-core")).toBeNull();
    expect(document.querySelector(".nx-login-desktop-headline")?.textContent).toBe("Gestión operativa todo en un solo lugar");
    const css=readFileSync("src/pages/login/login-premium.css","utf8");
    expect(css).toContain(".nx-login-mobile-brand {display:none;}");
    expect(css).toContain(".nx-login-footnote {display:none;}");
    expect(css).toContain("#176b40");
    expect(css).toContain("#79d99a");
  });
  it("permite mostrar y ocultar contraseña sin enviar el formulario",async()=>{
    const login=vi.fn().mockResolvedValue({ok:false});
    dibujar(login);
    const user=userEvent.setup();
    const field=screen.getByLabelText("Contraseña",{selector:"input"});
    await user.type(field,"prueba");
    await user.click(screen.getByRole("button",{name:"Mostrar contraseña"}));
    expect(field.getAttribute("type")).toBe("text");
    await user.click(screen.getByRole("button",{name:"Ocultar contraseña"}));
    expect(field.getAttribute("type")).toBe("password");
    expect(login).not.toHaveBeenCalled();
  });
});

describe("Login · referencia visual móvil",()=>{
  it("reutiliza un solo logotipo, una sola ilustración y un único formulario",()=>{
    dibujar(vi.fn().mockResolvedValue({ok:false}));
    expect(document.querySelectorAll(".nx-login-toolbar > .nx-login-mobile-brand")).toHaveLength(1);
    expect(document.querySelectorAll(".nx-login-network")).toHaveLength(1);
    expect(document.querySelectorAll(".nx-login-form")).toHaveLength(1);
    expect(document.querySelector(".nx-login-waves-mobile")).toBeTruthy();
    const styles=readFileSync("src/pages/login/login-premium.css","utf8");
    const mobile=styles.slice(styles.indexOf("/* Mobile reference:"));
    expect(mobile).toContain("@media (max-width:820px)");
    expect(mobile).toContain(".nx-login-desktop-brand,.nx-login-desktop-headline {display:none;}");
    expect(mobile).toContain("repeat(4,minmax(0,1fr))");
    expect(mobile).toContain(".nx-login-mobile-brand {display:flex");
    expect(mobile).toContain("font-size:16px");
  });
});

describe("Login · Studio Emerald",()=>{
 it("elimina la decoración anterior y conserva un formulario y cuatro módulos",()=>{
   dibujar(vi.fn().mockResolvedValue({ok:false}));
   expect(document.querySelector(".nx-login-studio")).toBeTruthy();
   expect(document.querySelectorAll(".nx-login-pedestal")).toHaveLength(0);
   expect(document.querySelectorAll(".nx-login-module-icon")).toHaveLength(4);
   expect(document.querySelectorAll(".nx-login-form")).toHaveLength(1);
   const styles=readFileSync("src/pages/login/login-premium.css","utf8");
   expect(styles).toContain(".nx-login-studio .nx-login-network {display:grid;grid-template-columns:repeat(4,minmax(0,1fr))");
   expect(styles).not.toContain("nx-luxe-levitate");
   expect(styles).toContain("color-scheme:dark;");
   expect(styles).toContain("-webkit-box-shadow:0 0 0 1000px var(--nx-field-bg) inset !important");
 });
});
