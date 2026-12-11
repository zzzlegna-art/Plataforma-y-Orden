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
import PublicLanding from "../public";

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
              <Route path="/" element={<PublicLanding />} />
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

describe("Inicio de sesión en ventana Emerald", () => {
  it("mantiene el fondo y un único formulario accesible",()=>{
    dibujar(vi.fn().mockResolvedValue({ok:false}));
    expect(screen.getByRole("dialog",{name:"Inicia sesión"})).toBeTruthy();
    expect(document.querySelectorAll(".nx-access-form")).toHaveLength(1);
    expect(document.querySelectorAll(".nx-access-logo")).toHaveLength(1);
    expect(document.querySelector(".nx-access-logo img")?.getAttribute("src")).toBe("/branding/nexora-access-stacked-light.svg?v=ribbon-hd-20261211");
    expect(document.querySelector(".nx-public-emerald")).toBeTruthy();
    expect(document.querySelector(".nx-access-overlay")).toBeTruthy();
    expect(screen.getByRole("button",{name:/Guía de Nexora/i})).toBeTruthy();
    expect(screen.getByLabelText(/correo/i)).toBeTruthy();
    const css=readFileSync("src/pages/login/access-emerald.css","utf8");
    expect(css).toContain("backdrop-filter:blur(9px)");
    expect(css).toContain("100dvh");
    expect(css).toContain("@media(max-width:640px)");
  });
  it("regresa a Inicio sin enviar datos",async()=>{
    const login=vi.fn().mockResolvedValue({ok:false});
    dibujar(login);
    await userEvent.setup().click(screen.getByRole("button",{name:"Volver al Inicio"}));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("link",{name:"Iniciar sesión"})).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });
  it("permite mostrar y ocultar la contraseña sin enviarla",async()=>{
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

