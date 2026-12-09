// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { readFileSync } from "node:fs";
import { PlatformGuide } from "./platform-guide";

beforeAll(async()=> {
  await i18n.use(initReactI18next).init({lng:"es",resources:{es:{translation:JSON.parse(readFileSync("public/locales/es.json","utf8"))}},keySeparator:false,nsSeparator:false,interpolation:{escapeValue:false}});
});
afterEach(cleanup);

describe("Guía Nexora compacta",()=>{
  it("muestra los pedidos Excel y rápido y permite buscar sin tildes",async()=>{
    const user=userEvent.setup();
    render(<I18nextProvider i18n={i18n}><PlatformGuide/></I18nextProvider>);
    await user.click(screen.getByRole("button",{name:"Guía de Nexora"}));
    const dialog=screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading",{name:"Pedido desde Excel"})).toBeTruthy();
    expect(within(dialog).getByRole("heading",{name:"Pedido rápido"})).toBeTruthy();
    const search=within(dialog).getByRole("searchbox",{name:"Buscar en la guía"});
    await user.type(search,"garantias");
    expect(within(dialog).getByRole("heading",{name:"Garantías"})).toBeTruthy();
    expect(within(dialog).queryByRole("heading",{name:"Pedido desde Excel"})).toBeNull();
    await user.clear(search);
    await user.click(within(dialog).getByRole("button",{name:"Operación"}));
    expect(within(dialog).getByRole("heading",{name:"Inventario"})).toBeTruthy();
    expect(within(dialog).queryByRole("heading",{name:"Pedido desde Excel"})).toBeNull();
  });
});

describe("Guía Emerald responsive", () => {
  it("conserva los 16 temas, el filtro y el cierre que restablece la búsqueda", async () => {
    const user = userEvent.setup();
    render(<I18nextProvider i18n={i18n}><PlatformGuide variant="sidebar" /></I18nextProvider>);
    await user.click(screen.getByRole("button", { name: "Guía de Nexora" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.classList.contains("nx-guide-emerald")).toBe(true);
    expect(within(dialog).getAllByRole("heading", { level: 4 })).toHaveLength(16);
    await user.click(within(dialog).getByRole("button", { name: "Operación" }));
    expect(within(dialog).getAllByRole("heading", { level: 4 })).toHaveLength(5);
    await user.type(within(dialog).getByRole("searchbox"), "garantias");
    expect(within(dialog).getByRole("heading", { name: "Garantías" })).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cerrar", exact: true }));
    await user.click(screen.getByRole("button", { name: "Guía de Nexora" }));
    expect(within(screen.getByRole("dialog")).getAllByRole("heading", { level: 4 })).toHaveLength(16);
    const css = readFileSync("src/components/shared/platform-guide-emerald.css", "utf8");
    expect(css).toContain("#176b40");
    expect(css).toContain("#79d99a");
    expect(css).toContain("grid-template-columns:repeat(2,minmax(0,1fr))");
    expect(css).toContain("height:100dvh");
  });
});
