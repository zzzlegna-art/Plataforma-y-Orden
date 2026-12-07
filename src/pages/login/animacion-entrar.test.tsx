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
    expect(styles).toContain(".dark .nx-login-story");
    expect(styles).toContain(".dark .nx-login-premium");
    expect(styles).toContain("--nx-hero-ink:#071d42");
    expect(styles).toContain("--nx-hero-ink:#edf6ff");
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
    expect(document.querySelector('.nx-login-wordmark img')?.getAttribute("src")).toBe("/branding/nexora-wordmark-light.png");
    expect(document.querySelector('.nx-login-core-logo img')?.getAttribute("src")).toBe("/branding/nexora-symbol.png");
    expect(document.querySelectorAll(".nx-login-toolbar > .nx-login-wordmark")).toHaveLength(1);
    expect(document.querySelector(".nx-login-toolbar > .nx-login-mobile-brand")).toBeNull();
    const css=readFileSync("src/pages/login/login-premium.css","utf8");
    expect(css).toContain(".nx-login-toolbar > .nx-login-wordmark {display:block;width:clamp(160px,14.7vw,228px);flex:none;}");
    expect(css).toContain(".dark .nx-login-wordmark > .nx-login-wordmark-light {display:none;}");
    expect(css).toContain("max-width:448px;justify-self:center");
    expect(css).toContain(".nx-login-access-inner {max-width:360px;}");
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
    expect(document.querySelectorAll(".nx-login-toolbar > .nx-login-wordmark")).toHaveLength(1);
    expect(document.querySelectorAll(".nx-login-network")).toHaveLength(1);
    expect(document.querySelectorAll(".nx-login-form")).toHaveLength(1);
    expect(document.querySelector(".nx-login-waves-mobile")).toBeTruthy();
    const styles=readFileSync("src/pages/login/login-premium.css","utf8");
    const mobile=styles.slice(styles.indexOf("/* Mobile reference:"));
    expect(mobile).toContain("@media (max-width:820px)");
    expect(mobile).toContain(".nx-login-story,.dark .nx-login-story {display:flex");
    expect(mobile).toContain(".nx-login-password-toggle {display:grid");
    expect(mobile).toContain(".dark .nx-login-premium");
    expect(mobile).toContain("font-size:16px;padding-left:39px");
  });
});
