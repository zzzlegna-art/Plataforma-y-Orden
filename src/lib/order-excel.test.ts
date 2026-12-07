import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import { parseOrderExcel, matchesOrderReference } from "./order-excel";
const workbook = (rows: string[][]) => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Pedido");
  return XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
};
describe("pedido Excel", () => {
  it("preserva ceros y referencia", () => {
    expect(parseOrderExcel(workbook([["Referencia", "Serial", "Color"], ["A10", "000123", "Negro"]]))).toEqual([{row: 2, serial: "000123", reference: "A10", color: "Negro"}]);
  });
  it("rechaza duplicados incluso entre columnas", () => {
    expect(() => parseOrderExcel(workbook([["A10", "A20"], ["ABC123", "abc123"]]))).toThrow(/duplicado/);
  });
  it("rechaza filas parciales", () => {
    expect(() => parseOrderExcel(workbook([["Referencia", "Serial"], ["A10", ""]]))).toThrow(/falta el serial/);
  });
  it("acepta columnas por referencia", () => {
    expect(parseOrderExcel(workbook([["A10", "A20"], ["0001", "0002"]])).map(row => row.reference)).toEqual(["A10", "A20"]);
  });
});

describe("referencias de pedido Excel", () => {
  it("acepta GB omitido y condición correcta", () => {
    expect(matchesOrderReference("iPhone 16 128 Nuevo", "iPhone 16 128 GB", "IP16-128", "nuevo")).toBe(true);
    expect(matchesOrderReference("iPhone 16 128 Nuevo", "iPhone 16 128 GB", "IP16-128", "seminuevo")).toBe(false);
    expect(matchesOrderReference("iPhone 16 Pro 128 Nuevo", "iPhone 16 128 GB", "IP16-128", "nuevo")).toBe(false);
    expect(matchesOrderReference("", "iPhone 16 128 GB", "IP16-128", "nuevo")).toBe(true);
  });
  it("ignora únicamente hojas auxiliares de la plantilla", () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Serial"],["0001"]]),"Pedido");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Guía"]]),"Guía NEXORA");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["SKU"]]),"Catalogo NEXORA");
    expect(parseOrderExcel(XLSX.write(book,{type:"array",bookType:"xlsx"}) as ArrayBuffer)[0].serial).toBe("0001");
  });
});
