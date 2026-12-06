import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import { parseOrderExcel } from "./order-excel";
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
