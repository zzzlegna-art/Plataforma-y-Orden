import { createId, DomainError } from "./db";
import { addReceptionItem, createReception, updateReception } from "./actions/receptions";
import { normalizarImei } from "./imei";
import { esProductoRepuesto } from "./products";
import type { Actor, Db, Reception, UnitCondition } from "./types";

export type ReceptionHeader = { supplierId: string; reference: string; receivedAt: string; notes: string };
export type ReceptionReading = { serial: string; productId: string; condition: UnitCondition };
export type ReceptionJob = {
  id: string;
  productId: string;
  condition: UnitCondition;
  serial?: string;
  itemIds: string[];
};
export type ReceptionDraft = {
  receptionId: string | null;
  created: boolean;
  header: ReceptionHeader;
  productId: string;
  category: string;
  condition: UnitCondition;
  quantity: string;
  jobs: ReceptionJob[];
};
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
const nonempty = (v: unknown): v is string => str(v) && v.trim().length > 0;
const condition = (v: unknown): v is UnitCondition => v === "nuevo" || v === "seminuevo";
export const isReceptionDraft = (v: unknown): v is ReceptionDraft => {
  if (!record(v) || !(v.receptionId === null || nonempty(v.receptionId)) ||
      typeof v.created !== "boolean" || (v.created && !v.receptionId) ||
      !record(v.header) || !["supplierId","reference","receivedAt","notes"].every(k => str((v.header as Record<string,unknown>)[k])) ||
      !str(v.productId) || !str(v.category) || !condition(v.condition) || !str(v.quantity) || !Array.isArray(v.jobs)) return false;
  if (v.jobs.length && !v.receptionId) return false;
  const jobs = new Set<string>(), ids = new Set<string>();
  for (const job of v.jobs) {
    if (!record(job) || !nonempty(job.id) || jobs.has(job.id) || !nonempty(job.productId) ||
        !condition(job.condition) || !Array.isArray(job.itemIds) || !job.itemIds.length ||
        job.itemIds.length > 500 || (job.serial !== undefined && (!nonempty(job.serial) || job.itemIds.length !== 1))) return false;
    jobs.add(job.id);
    for (const id of job.itemIds) {
      if (!nonempty(id) || ids.has(id)) return false;
      ids.add(id);
    }
  }
  return true;
};
export const receptionHeader = (r: Reception | undefined, date: string): ReceptionHeader => ({
  supplierId: r?.supplierId ?? "", reference: r?.reference ?? "", receivedAt: r?.receivedAt.slice(0,10) ?? date, notes: r?.notes ?? "",
});
export const emptyReceptionDraft = (r: Reception | undefined, date: string, routeId?: string): ReceptionDraft => ({
  receptionId: routeId ?? r?.id ?? null, created: Boolean(routeId ?? r?.id),
  header: receptionHeader(r,date), productId: "", category: "", condition: "nuevo", quantity: "1", jobs: [],
});
export const receptionJob = (reading: ReceptionReading): ReceptionJob => ({
  id: createId(), productId: reading.productId, condition: reading.condition, serial: reading.serial.trim(), itemIds: [createId()],
});
export const receptionPartsJob = (productId: string, condition: UnitCondition, quantity: number): ReceptionJob => ({
  id: createId(), productId, condition, itemIds: Array.from({length: Math.min(500, Math.max(1, Math.trunc(quantity) || 1))}, () => createId()),
});
const headerInput = (header: ReceptionHeader) => ({ ...header, receivedAt: header.receivedAt + "T09:00:00.000Z" });

/** Existing domain validation remains authoritative. Stable local IDs distinguish
 * a lost reply from a new scan, including quantities without physical serials. */
export const applyReceptionJob = (db: Db, actor: Actor, draft: ReceptionDraft, job: ReceptionJob): Reception => {
  if (!draft.receptionId || !isReceptionDraft(draft) || !draft.jobs.some(j => j.id === job.id)) throw new DomainError("errors.notFound");
  const product = db.products.find(p => p.id === job.productId && p.isActive);
  if (!product) throw new DomainError("errors.productRequired");
  const parts = esProductoRepuesto(db, product);
  if (parts !== (job.serial === undefined)) throw new DomainError("errors.productRequired");
  let reception = db.receptions.find(r => r.id === draft.receptionId);
  const existing = job.itemIds.map(id => db.receptionItems.find(i => i.id === id));
  if (existing.some(Boolean)) {
    const expectedSerial = product.categoria === "celular" && job.serial ? normalizarImei(job.serial) : job.serial;
    if (!reception || reception.status !== "captura" || !existing.every(i => i &&
      i.receptionId === reception!.id && i.productId === job.productId && i.condition === job.condition &&
      (expectedSerial === undefined || i.serial.trim().toUpperCase() === expectedSerial.trim().toUpperCase()))) {
      throw new DomainError("errors.saveFailed");
    }
    // Enforce permissions even if nothing needs to be written.
    return updateReception(db, actor, { id: reception.id, supplierId: reception.supplierId,
      reference: reception.reference, receivedAt: reception.receivedAt, notes: reception.notes });
  }
  if (!reception) {
    if (draft.created) throw new DomainError("errors.notFound");
    reception = createReception(db, actor, headerInput(draft.header));
    reception.id = draft.receptionId;
  }
  const rows = addReceptionItem(db, actor, { receptionId: reception.id, productId: job.productId,
    condition: job.condition, serial: job.serial, quantity: job.itemIds.length });
  if (rows.length !== job.itemIds.length) throw new DomainError("errors.saveFailed");
  rows.forEach((row, i) => { row.id = job.itemIds[i]; });
  return reception;
};
