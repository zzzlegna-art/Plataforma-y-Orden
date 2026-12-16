import type { UnitCondition } from "./types";
import type { OrderExcelRow } from "./order-excel";
import type { ImageOrderRow } from "./image-order";

export type NormalOrderCapture = { customerId: string; lines: { productId: string; quantity: number; condition: UnitCondition; color?: string }[] };
export type ExcelOrderCapture = { customerId: string; name: string; rows: OrderExcelRow[] };
export type ImageOrderCapture = { rows: ImageOrderRow[]; customerId: string; hint: string; expected: number|null; warnings: string[]; raw: string; hash: string };
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown): x is string => typeof x === "string";
const condition = (x: unknown) => x === "nuevo" || x === "seminuevo";
const optionalString = (x: unknown) => x === undefined || str(x);
const integer = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x);
export const isNormalOrderCapture = (x: unknown): x is NormalOrderCapture =>
  record(x) && str(x.customerId) && Array.isArray(x.lines) && x.lines.every(r =>
    record(r) && str(r.productId) && !!r.productId && integer(r.quantity) && r.quantity > 0 && condition(r.condition) && optionalString(r.color));
export const isExcelOrderCapture = (x: unknown): x is ExcelOrderCapture =>
  record(x) && str(x.customerId) && str(x.name) && Array.isArray(x.rows) && x.rows.length <= 500 &&
  x.rows.every(r => record(r) && integer(r.row) && r.row > 0 && str(r.serial) && /^\d{15}$/.test(r.serial) &&
    str(r.reference) && optionalString(r.color) && (r.condition === undefined || condition(r.condition))) &&
  new Set(x.rows.map(r => r.serial)).size === x.rows.length;
export const isImageOrderCapture = (x: unknown): x is ImageOrderCapture =>
  record(x) && str(x.customerId) && str(x.hint) && str(x.raw) && str(x.hash) &&
  (x.expected === null || integer(x.expected)) && Array.isArray(x.warnings) && x.warnings.every(str) &&
  Array.isArray(x.rows) && x.rows.every(r => record(r) && ["source","reference","productId","color","colorHint"].every(k => str(r[k])) &&
    typeof r.quantity === "number" && Number.isFinite(r.quantity) && (r.condition === "" || condition(r.condition)));

/** The rapid and Excel routes share a single editor and one atomic local capture. */
export type RapidExcelCapture = { quick: import("./quick-order-draft").QuickOrderDraft; excel: ExcelOrderCapture };
export const isRapidExcelCapture = (x: unknown): x is RapidExcelCapture => {
  if (!record(x) || !record(x.quick) || !isExcelOrderCapture(x.excel)) return false;
  const q=x.quick;
  if(q.version!==1 || !str(q.customerId) || q.customerId!==x.excel.customerId || !Array.isArray(q.serials) ||
    !q.serials.every(r=>record(r)&&str(r.serial)&&!!r.serial.trim()&&optionalString(r.color))) return false;
  const seen=new Set(q.serials.map(r=>r.serial.trim().toLowerCase()));
  if(seen.size!==q.serials.length || (q.pendingSerial!==undefined && (!str(q.pendingSerial)||!q.pendingSerial.trim()||seen.has(q.pendingSerial.trim().toLowerCase()))))return false;
  if(q.colorBatch!==undefined){
    const b=q.colorBatch;
    if(!record(b)||!str(b.productId)||!condition(b.condition)||!str(b.color)||!b.color.trim()||
      !integer(b.quantity)||!Array.isArray(b.serials)||b.quantity<=b.serials.length||q.pendingSerial!==undefined||
      !b.serials.every(s=>str(s)&&(q.serials as {serial:string;color?:string}[]).some(r=>r.serial===s&&r.color===b.color))||
      new Set(b.serials).size!==b.serials.length)return false;
  }
  return true;
};
