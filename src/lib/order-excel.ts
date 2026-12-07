import * as XLSX from "xlsx-js-style";

export const MAX_ORDER_EXCEL_ROWS = 500;
export const MAX_ORDER_EXCEL_BYTES = 2 * 1024 * 1024;
export type OrderExcelRow = { row: number; serial: string; reference: string; color?: string };
export const normalizeOrderReference = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

/** Match only equivalent names/SKUs; condition suffix must agree with the physical unit. */
export const matchesOrderReference = (reference: string, name: string, sku: string, condition: string): boolean => {
  const raw = normalizeOrderReference(reference);
  if (!raw) return true;
  const suffix = raw.match(/\s+(semi\s*nuevo|nuevo)$/);
  if (suffix && suffix[1].replace(/\s/g, "") !== condition) return false;
  const canonical = (value: string) => normalizeOrderReference(value).replace(/(\d)\s*gb\b/g, "$1").replace(/(\d)\s*tb\b/g, "$1tb").replace(/\s+/g, " ").trim();
  const base = suffix ? raw.slice(0, suffix.index).trim() : raw;
  return [name, sku].some(value => normalizeOrderReference(value) === raw || canonical(value) === canonical(base));
};

const serialHeaders = new Set(["serial", "seriales", "imei", "numero de serie", "sn"]);
const referenceHeaders = new Set(["referencia", "modelo", "producto", "sku"]);
const cellText = (sheet: XLSX.WorkSheet, row: number, col: number, serial = false): string => {
  const address = XLSX.utils.encode_cell({ r: row, c: col });
  const cell = sheet[address];
  if (!cell) return "";
  if (cell.f || cell.t === "e" || cell.t === "b" || cell.t === "d") throw new Error("Celda " + address + ": usa valores de texto, no fórmulas ni errores.");
  if (cell.v === undefined || cell.v === null) return "";
  if (typeof cell.v === "number") {
    if (serial && (!Number.isSafeInteger(cell.v) || cell.v < 0 || cell.v >= 1e15)) throw new Error("Celda " + address + ": serial numérico sin precisión. Usa formato Texto.");
    if (serial && typeof cell.w === "string" && /^\d+$/.test(cell.w) && Number(cell.w) === cell.v) return cell.w;
    return String(cell.v);
  }
  return String(cell.v).trim();
};

/** A single explicit table, or columns named by reference. No guessing or silently skipping data. */
export const parseOrderExcel = (data: ArrayBuffer): OrderExcelRow[] => {
  if (data.byteLength > MAX_ORDER_EXCEL_BYTES) throw new Error("El Excel supera 2 MB.");
  const book = XLSX.read(data, { type: "array", cellDates: false });
  const dataSheets = book.SheetNames.filter(name => !["guía nexora", "catalogo nexora"].includes(name.toLowerCase()));
  if (dataSheets.length !== 1) throw new Error("Usa una sola hoja de datos; se permiten las pestañas Guía NEXORA y Catalogo NEXORA.");
  const sheet = book.Sheets[dataSheets[0]];
  if (!sheet?.["!ref"]) throw new Error("El Excel está vacío.");
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  if (range.e.r - range.s.r > MAX_ORDER_EXCEL_ROWS || range.e.c - range.s.c >= 50) throw new Error("Máximo 500 filas de datos y 50 columnas.");
  const columns = Array.from({length: range.e.c - range.s.c + 1}, (_, i) => range.s.c + i);
  const headers = columns.map(col => cellText(sheet, range.s.r, col));
  const normalized = headers.map(normalizeOrderReference);
  const serialCols = columns.filter((_, i) => serialHeaders.has(normalized[i]));
  const refCols = columns.filter((_, i) => referenceHeaders.has(normalized[i]));
  const colorCols = columns.filter((_, i) => normalized[i] === "color");
  if (serialCols.length > 1 || refCols.length > 1 || colorCols.length > 1) throw new Error("Hay encabezados repetidos. Usa una columna Serial, Referencia y Color.");
  if (!serialCols.length && (!headers.every(Boolean) || refCols.length || colorCols.length)) throw new Error("Encabezados inválidos. Usa la plantilla o una columna por referencia.");
  const rows: OrderExcelRow[] = [];
  const seen = new Set<string>();
  const add = (row: number, serial: string, reference: string, color?: string) => {
    const key = serial.toLocaleLowerCase("es");
    if (seen.has(key)) throw new Error("Fila " + row + ": serial duplicado " + serial + ".");
    if (serial.length > 100 || /\s/.test(serial)) throw new Error("Fila " + row + ": serial inválido.");
    seen.add(key);
    rows.push({ row, serial, reference, color: color || undefined });
    if (rows.length > MAX_ORDER_EXCEL_ROWS) throw new Error("Máximo 500 seriales por pedido.");
  };
  for (let row = range.s.r + 1; row <= range.e.r; row++) {
    if (serialCols.length) {
      const serial = cellText(sheet, row, serialCols[0], true);
      const reference = refCols.length ? cellText(sheet, row, refCols[0]) : "";
      const color = colorCols.length ? cellText(sheet, row, colorCols[0]) : "";
      const extra = columns.filter(col => ![...serialCols, ...refCols, ...colorCols].includes(col));
      if (extra.some(col => cellText(sheet, row, col))) throw new Error("Fila " + (row + 1) + ": hay datos en columnas no reconocidas. Usa la plantilla.");
      if (!serial && (reference || color)) throw new Error("Fila " + (row + 1) + ": falta el serial.");
      if (serial) add(row + 1, serial, reference, color);
    } else {
      columns.forEach((col, i) => {
        const serial = cellText(sheet, row, col, true);
        if (serial) add(row + 1, serial, headers[i]);
      });
    }
  }
  if (!rows.length) throw new Error("No hay seriales para importar.");
  return rows;
};

export type OrderTemplateReference = { name: string; sku: string; colors: string[] };
export const downloadOrderExcelTemplate = (catalog: OrderTemplateReference[] = []) => {
  const book = XLSX.utils.book_new();
  const styleHeader = (sheet: XLSX.WorkSheet, columns: number) => {
    for (let col = 0; col < columns; col++) {
      const cell = sheet[XLSX.utils.encode_cell({r:0,c:col})];
      if (cell) cell.s = { font: { bold: true, color: { rgb: "FFFFFF" }, sz: 12 }, fill: { fgColor: { rgb: "164E63" } }, alignment: { horizontal: "center", vertical: "center" } };
    }
    sheet["!rows"] = [{ hpt: 32 }];
  };
  const sheet = XLSX.utils.aoa_to_sheet([["Referencia", "Serial", "Color"]]);
  sheet["!cols"] = [{ wch: 44 }, { wch: 32 }, { wch: 25 }];
  for (let r = 1; r <= MAX_ORDER_EXCEL_ROWS; r++) {
    for (let col = 0; col < 3; col++) sheet[XLSX.utils.encode_cell({ r, c: col })] = { t: "s", v: "", z: "@", s: { numFmt: "@", fill: { fgColor: { rgb: r % 2 ? "F0F9FA" : "FFFFFF" } }, border: { bottom: { style: "hair", color: { rgb: "D6E5EA" } } }, alignment: { vertical: "center" } } };
    (sheet["!rows"] ??= [])[r] = { hpt: 21 };
  }
  sheet["!ref"] = "A1:C501";
  sheet["!autofilter"] = { ref: "A1:C501" };
  styleHeader(sheet, 3);
  sheet["!rows"] = [{hpt:32}, ...Array.from({length:MAX_ORDER_EXCEL_ROWS}, () => ({hpt:21}))];
  XLSX.utils.book_append_sheet(book, sheet, "Pedido");
  const guide = XLSX.utils.aoa_to_sheet([
    ["NEXORA | Guía de importación", "Cómo completar tu pedido"],
    ["01 · Serial / IMEI", "Obligatorio. Una unidad por fila. Pega solo valores; conserva formato Texto."],
    ["02 · Referencia", "Opcional. Si la dejas vacía, NEXORA identifica la referencia por IMEI."],
    ["03 · Color", "Opcional si está registrado en inventario. Si falta, elígelo en la plataforma."],
    ["04 · Catálogo", "Copia el nombre exacto o SKU desde Catalogo NEXORA. No cambies los encabezados."],
    ["05 · Condición", "Se obtiene del inventario. Puedes escribir Nuevo o Seminuevo al final de la referencia."],
    ["06 · Validación", "Hasta 500 seriales únicos. No incluyas fórmulas, totales ni filas incompletas."],
    ["07 · Confirmación", "Selecciona el cliente, revisa los errores y confirma en NEXORA."],
    ["Importante", "No rellenes las otras hojas. Los datos del pedido van únicamente en Pedido."]
  ]);
  guide["!cols"] = [{wch:32},{wch:105}]; styleHeader(guide,2);
  XLSX.utils.book_append_sheet(book, guide, "Guía NEXORA");
  const references = XLSX.utils.aoa_to_sheet([["Referencia oficial", "SKU", "Colores registrados"], ...catalog.map(item => [item.name,item.sku,item.colors.join(", ")])]);
  references["!cols"] = [{wch:45},{wch:30},{wch:65}]; styleHeader(references,3);
  if (catalog.length) references["!autofilter"] = {ref:"A1:C"+(catalog.length+1)};
  XLSX.utils.book_append_sheet(book,references,"Catalogo NEXORA");
  XLSX.writeFile(book, "NEXORA-Plantilla-Pedido.xlsx");
};
