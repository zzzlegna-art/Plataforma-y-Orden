import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Exportación de inventario (PDF y Excel)", () => {
  it("define un icono válido para cada categoría antes de renderizar el diálogo", () => {
    const source = readFileSync("src/pages/inventario/index.tsx", "utf8");
    const start = source.indexOf("<ExportDialog\n        open={exportOpen}");
    expect(start).toBeGreaterThanOrEqual(0);
    const dialog = source.slice(start, source.indexOf("</ExportDialog>", start));
    expect(dialog).toContain("<option.icon");
    const options = [
      ["","allInventory","Boxes"],
      ["celular","onlyCelulares","Smartphone"],
      ["tablet","onlyTablets","Tablet"],
      ["reloj","onlyRelojes","Watch"],
      ["audifono","onlyAudifonos","Headphones"],
      ["repuesto","onlyRepuestos","Wrench"]
    ];
    for (const [value, label, icon] of options) {
      expect(dialog).toContain(`{ value: "${value}", label: t("export.${label}"), icon: ${icon} }`);
      expect(source).toMatch(new RegExp("\\b" + icon + ","));
    }
  });
});
