import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/pages/inventario/inventory-product-zoom.css", "utf8");
const editor = readFileSync("src/pages/inventario/product-editor-premium.css", "utf8");

describe("Visores premium · protección de distribución", () => {
  it("el recuadro limita la foto vertical y nunca la recorta", () => {
    const frame = css.match(/\.nx-inventory-zoom-stage\s*\{([^}]+)\}/)?.[1] ?? "";
    const img = css.match(/\.nx-inventory-zoom-stage img\s*\{([^}]+)\}/)?.[1] ?? "";
    expect(frame).toContain("position: relative");
    expect(frame).toContain("min-height: 0");
    expect(img).toContain("position: absolute");
    expect(img).toContain("object-fit: contain");
    expect(img).not.toContain("object-fit: cover");
  });

  it("el visor mantiene separación para colores y desplazamiento en móviles", () => {
    expect(css).toContain(".nx-inventory-zoom-colors");
    expect(css).toContain("@media (max-width: 690px)");
    expect(css).toContain("overflow-y: auto");
    expect(css).toContain("hsl(var(--card))");
    expect(css).toContain("hsl(var(--primary)");
  });

  it("Editar producto mantiene contenido desplazable y pie visible", () => {
    const scroll = editor.match(/\.nx-product-editor \.nx-editor-scroll\s*\{([^}]+)\}/)?.[1] ?? "";
    expect(scroll).toContain("overflow-y:scroll");
    expect(editor).toContain(".nx-editor-footer");
    expect(editor).toContain(".nx-editor-variant-photo-field");
  });
});

describe("Inventario Emerald · listado y detalle", () => {
  it("conserva las tres cantidades de stock y las adapta al catálogo", () => {
    const source = readFileSync("src/pages/inventario/index.tsx","utf8");
    expect(source).toContain('key: "stock"');
    expect(source).toContain("stock.disponible.toLocaleString");
    expect(source).toContain("stock.enPedidos.toLocaleString");
    expect(source).toContain("stock.enSedeFisica.toLocaleString");
  });
  it("mantiene control físico y seriales en el mismo flujo con temas separados", () => {
    const source = readFileSync("src/pages/inventario/detalle/seriales-section.tsx","utf8");
    const styles = readFileSync("src/pages/inventario/inventory-premium.css","utf8");
    expect(source.match(/<ControlFisicoPanel/g)).toHaveLength(1);
    expect(source.match(/<PrintLabelsDialog/g)).toHaveLength(1);
    expect(source).toContain("data-control-active={estado.activo}");
    expect(styles).toContain("html.dark .nx-inventory-emerald");
  });
});

describe("Editor de producto Emerald", () => {
  it("hereda la paleta en el diálogo y en los selectores portaled", () => {
    const source=readFileSync("src/pages/inventario/ProductFormDialog.tsx","utf8");
    expect(source).toContain("nx-product-editor nx-emerald-dialog nx-editor-emerald");
    expect(source.match(/className="nx-emerald-dialog nx-editor-select-menu"/g)).toHaveLength(2);
    expect(editor).toContain("--ed-green:#176b40");
    expect(editor).toContain("--ed-green:#79d99a");
    expect(editor).toContain("linear-gradient(115deg,#258044,#115e3a)");
    expect(source.match(/onClick=\{\(\) => void save\(\)\}/g)).toHaveLength(1);
    expect(source).toContain("!hasVariantCover");
  });
});
