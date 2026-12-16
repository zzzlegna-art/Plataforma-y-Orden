/**
 * Durable metadata only: no customer, IMEI, credentials or write payload.
 * One pending save per authenticated user / Next workspace / backend.
 */
import { NEXT_SESSION_KEY, slotFromString } from "./next-workspaces";

export type OperationStatus = "pending" | "confirmed" | "cancelled";
export type OperationReceipt = { version: 1; operationId: string; createdAt: number; status: OperationStatus };
export type ReceiptStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type RpcReply = { data: unknown; error: { message: string; code?: string } | null };
export type ReceiptRpc = (name: string, args: Record<string, unknown>) => PromiseLike<RpcReply>;
export type ReceiptOutcome = { status: "confirmed" } | { status: "cancelled"; error: NonNullable<RpcReply["error"]> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class PendingOperationError extends Error {
  constructor(message = "Hay una operación pendiente de verificar. Revisa su resultado antes de repetirla.") {
    super(message);
    this.name = "PendingOperationError";
  }
}

export const operationJournalKey = (actorId: string, backend: string, slot: string | null) =>
  "nexora:operation:v1:" + encodeURIComponent(backend) + ":" + encodeURIComponent(actorId) + ":next-" + (slotFromString(slot) ?? "sin-next");

export const currentOperationJournal = (actorId: string) => ({
  key: operationJournalKey(actorId, String(import.meta.env.VITE_SUPABASE_URL ?? "local"), window.sessionStorage.getItem(NEXT_SESSION_KEY)),
  storage: window.localStorage,
});

export const readOperationReceipt = (storage: ReceiptStorage, key: string): OperationReceipt | null => {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OperationReceipt>;
    if (parsed.version === 1 && typeof parsed.operationId === "string" && uuid.test(parsed.operationId) &&
        typeof parsed.createdAt === "number" && Number.isFinite(parsed.createdAt) &&
        (parsed.status === "pending" || parsed.status === "confirmed" || parsed.status === "cancelled")) {
      return parsed as OperationReceipt;
    }
  } catch { /* Corrupt metadata must not silently enable a new operation. */ }
  throw new PendingOperationError("No se pudo leer el comprobante local. Revisa la operación antes de volver a guardarla.");
};

const storeReceipt = (storage: ReceiptStorage, key: string, receipt: OperationReceipt) => {
  storage.setItem(key, JSON.stringify(receipt));
  const saved = readOperationReceipt(storage, key);
  if (saved?.operationId !== receipt.operationId || saved.status !== receipt.status) {
    throw new PendingOperationError("No se pudo conservar el comprobante local; no se envió el guardado.");
  }
};

const removeMatchingReceipt = (storage: ReceiptStorage, key: string, receipt: OperationReceipt) => {
  const current = readOperationReceipt(storage, key);
  if (current?.operationId === receipt.operationId && current.status === receipt.status) {
    storage.removeItem(key);
    return true;
  }
  return false;
};

const safeRpc = async (rpc: ReceiptRpc, name: string, args: Record<string, unknown>): Promise<RpcReply> => {
  try { return await rpc(name, args); }
  catch (error) { return { data: null, error: { message: error instanceof Error ? error.message : String(error) } }; }
};

const confirmed = (value: unknown, id: string) => {
  const reply = value as { ok?: unknown; operation_id?: unknown; status?: unknown } | null;
  return reply?.ok === true && reply.operation_id === id && reply.status === "confirmed";
};

const transportFailure = (error: RpcReply["error"]) => !error || !error.code ||
  /failed to fetch|networkerror|network request failed|load failed|fetch failed|network unavailable|timeout|gateway/i.test(error.message);

const resolveReceipt = async (rpc: ReceiptRpc, actorId: string, operationId: string) => {
  const reply = await safeRpc(rpc, "nexora_resolver_operacion", { p_actor: actorId, p_operacion: operationId });
  const data = reply.data as { operation_id?: unknown; status?: unknown } | null;
  if (reply.error || data?.operation_id !== operationId || (data.status !== "confirmed" && data.status !== "cancelled")) {
    throw new PendingOperationError();
  }
  return data.status;
};

/** Recovery on explicit review, never blindly execute a new payload. */
export const recoverOperationReceipt = async (rpc: ReceiptRpc, actorId: string, storage: ReceiptStorage, key: string): Promise<OperationReceipt | null> => {
  const previous = readOperationReceipt(storage, key);
  if (!previous || previous.status !== "pending") return previous;
  const status = await resolveReceipt(rpc, actorId, previous.operationId);
  const current = readOperationReceipt(storage, key);
  if (current?.operationId !== previous.operationId || current.status !== "pending") throw new PendingOperationError();
  const resolved = { ...previous, status };
  storeReceipt(storage, key, resolved);
  return resolved;
};

/** Clear only an explicitly reviewed terminal receipt; unresolved records cannot be discarded. */
export const acknowledgeOperationReceipt = (storage: ReceiptStorage, key: string, operationId: string): boolean => {
  const previous = readOperationReceipt(storage, key);
  return Boolean(previous && previous.operationId === operationId && previous.status !== "pending" &&
    removeMatchingReceipt(storage, key, previous));
};

export const saveWithOperationReceipt = async (
  rpc: ReceiptRpc, actorId: string, cambios: unknown, storage: ReceiptStorage, key: string,
  options: { id?: () => string; wait?: () => Promise<void> } = {},
): Promise<ReceiptOutcome> => {
  if (readOperationReceipt(storage, key)) throw new PendingOperationError();
  const operationId = (options.id ?? (() => crypto.randomUUID()))();
  if (!uuid.test(operationId)) throw new PendingOperationError("No se pudo generar un identificador de operación seguro.");
  const receipt: OperationReceipt = { version: 1, operationId, createdAt: Date.now(), status: "pending" };
  storeReceipt(storage, key, receipt);
  const args = { p_actor: actorId, p_operacion: operationId, p_cambios: cambios };
  let reply = await safeRpc(rpc, "nexora_guardar_operacion", args);
  if (!reply.error && confirmed(reply.data, operationId)) {
    removeMatchingReceipt(storage, key, receipt);
    return { status: "confirmed" };
  }
  if (transportFailure(reply.error)) {
    await (options.wait ?? (() => new Promise(resolve => setTimeout(resolve, 600))))();
    reply = await safeRpc(rpc, "nexora_guardar_operacion", args);
    if (!reply.error && confirmed(reply.data, operationId)) {
      removeMatchingReceipt(storage, key, receipt);
      return { status: "confirmed" };
    }
  }
  // Never accept a receipt for a different payload (even in the unlikely UUID collision case).
  if (/NEXORA_OPERACION_ID_REUTILIZADO/.test(reply.error?.message ?? "")) throw new PendingOperationError("El identificador de operación no coincide con la captura.");
  // A definitive cancel seals the ID against delayed requests. If even this
  // response is lost, the durable record remains and the next save is blocked.
  const status = await resolveReceipt(rpc, actorId, operationId);
  removeMatchingReceipt(storage, key, receipt);
  if (status === "confirmed") return { status };
  return { status, error: reply.error ?? { message: "El servidor no confirmó el guardado; la operación quedó cancelada." } };
};
