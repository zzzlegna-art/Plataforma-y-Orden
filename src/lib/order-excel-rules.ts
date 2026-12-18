export const MAX_ORDER_EXCEL_ROWS = 500;
export const MAX_ORDER_EXCEL_BYTES = 2 * 1024 * 1024;
export type OrderExcelRow = { row: number; serial: string; reference: string; color?: string; condition?: "nuevo" | "seminuevo" };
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

export const conditionFromReference = (value: string): OrderExcelRow["condition"] => {
  const suffix = normalizeOrderReference(value).match(/\s+(semi\s*nuevo|nuevo)$/);
  return suffix ? (suffix[1].replace(/\s/g,"") as OrderExcelRow["condition"]) : undefined;
};
