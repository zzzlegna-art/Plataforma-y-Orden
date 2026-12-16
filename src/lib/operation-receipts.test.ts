import { describe, expect, it, vi } from "vitest";
import {
  acknowledgeOperationReceipt, operationJournalKey, PendingOperationError, readOperationReceipt,
  recoverOperationReceipt, saveWithOperationReceipt, type ReceiptStorage,
} from "./operation-receipts";

const actor = "a0000000-0000-4000-8000-000000000001";
const id = "a0000000-0000-4000-8000-000000000002";
const key = operationJournalKey(actor, "backend-a", "1");
const cambios = { version: 1, pasos: [{ op: "upsert", tabla: "bodega_orders", filas: [{ id: "test" }] }] };
const storage = (): ReceiptStorage => {
  const values = new Map<string, string>();
  return { getItem: k => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: k => { values.delete(k); } };
};
const opts = { id: () => id, wait: async () => undefined };
const confirmation = { data: { ok: true, operation_id: id, status: "confirmed" }, error: null };
const transport = { data: null, error: { message: "Failed to fetch" } };
const resolution = (status: "confirmed" | "cancelled") => ({ data: { operation_id: id, status }, error: null });

describe("comprobantes de operaciones atómicas", () => {
  it("guarda el ID antes del primer envío y elimina solo el comprobante confirmado", async () => {
    const local = storage();
    const rpc = vi.fn(async () => {
      expect(readOperationReceipt(local, key)).toMatchObject({ operationId: id, status: "pending" });
      expect(local.getItem(key)).not.toContain("bodega_orders");
      return confirmation;
    });
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).resolves.toEqual({ status: "confirmed" });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("nexora_guardar_operacion", { p_actor: actor, p_operacion: id, p_cambios: cambios });
    expect(local.getItem(key)).toBeNull();
  });
  it("reenvía exactamente el mismo ID y paquete cuando se pierde la respuesta", async () => {
    const local = storage();
    const rpc = vi.fn().mockResolvedValueOnce(transport).mockResolvedValueOnce(confirmation);
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).resolves.toEqual({ status: "confirmed" });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  });
  it("recupera confirmación de modificaciones o bajas sin depender de un UUID nuevo de inventario", async () => {
    const local = storage();
    const rpc = vi.fn().mockResolvedValueOnce(transport).mockResolvedValueOnce(transport).mockResolvedValueOnce(resolution("confirmed"));
    await expect(saveWithOperationReceipt(rpc, actor, { version: 1, pasos: [{ op: "borrar" }] }, local, key, opts)).resolves.toEqual({ status: "confirmed" });
    expect(rpc).toHaveBeenLastCalledWith("nexora_resolver_operacion", { p_actor: actor, p_operacion: id });
    expect(local.getItem(key)).toBeNull();
  });
  it("una cancelación terminal permite volver a capturar, sin afirmar que se guardó", async () => {
    const local = storage();
    const rpc = vi.fn().mockResolvedValueOnce(transport).mockResolvedValueOnce(transport).mockResolvedValueOnce(resolution("cancelled"));
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).resolves.toMatchObject({ status: "cancelled" });
    expect(local.getItem(key)).toBeNull();
  });
  it("conserva incertidumbre tras cerrar la app y exige revisar antes de repetir", async () => {
    const local = storage();
    const rpc = vi.fn().mockResolvedValue(transport);
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).rejects.toBeInstanceOf(PendingOperationError);
    expect(readOperationReceipt(local, key)).toMatchObject({ operationId: id, status: "pending" });
    expect(acknowledgeOperationReceipt(local, key, id)).toBe(false);
    const reopened = vi.fn().mockResolvedValue(resolution("confirmed"));
    await expect(saveWithOperationReceipt(reopened, actor, cambios, local, key, opts)).rejects.toBeInstanceOf(PendingOperationError);
    expect(reopened).not.toHaveBeenCalled();
    await expect(recoverOperationReceipt(reopened, actor, local, key)).resolves.toMatchObject({ operationId: id, status: "confirmed" });
    expect(reopened).toHaveBeenCalledExactlyOnceWith("nexora_resolver_operacion", { p_actor: actor, p_operacion: id });
    await expect(saveWithOperationReceipt(reopened, actor, cambios, local, key, opts)).rejects.toBeInstanceOf(PendingOperationError);
    expect(acknowledgeOperationReceipt(local, key, "otro-id")).toBe(false);
    expect(acknowledgeOperationReceipt(local, key, id)).toBe(true);
  });
  it("si falla el almacenamiento no envía nada", async () => {
    const local = storage();
    local.setItem = () => { throw new Error("Quota exceeded"); };
    const rpc = vi.fn();
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).rejects.toThrow("Quota exceeded");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("no confunde otro ID ni una respuesta incompleta con una confirmación", async () => {
    const local = storage();
    const rpc = vi.fn().mockResolvedValue({ data: { ok: true, operation_id: "otro", status: "confirmed" }, error: null });
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).rejects.toBeInstanceOf(PendingOperationError);
    expect(readOperationReceipt(local, key)?.status).toBe("pending");
  });
  it("no acepta un ID reutilizado para otro payload", async () => {
    const local = storage();
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "P0001", message: "NEXORA_OPERACION_ID_REUTILIZADO" } });
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).rejects.toBeInstanceOf(PendingOperationError);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("respeta rechazos de negocio sin reenviar el guardado", async () => {
    const local = storage();
    const error = { code: "P0001", message: "BODEGA_CONFLICTO_CONCURRENCIA" };
    const rpc = vi.fn().mockResolvedValueOnce({ data: null, error }).mockResolvedValueOnce(resolution("cancelled"));
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).resolves.toEqual({ status: "cancelled", error });
    expect(rpc.mock.calls.map(c => c[0])).toEqual(["nexora_guardar_operacion", "nexora_resolver_operacion"]);
  });
  it("separa usuarios, proyecto y espacios Next", () => {
    const local = storage();
    local.setItem(key, JSON.stringify({ version: 1, operationId: id, createdAt: 1, status: "pending" }));
    expect(readOperationReceipt(local, operationJournalKey("otro", "backend-a", "1"))).toBeNull();
    expect(readOperationReceipt(local, operationJournalKey(actor, "backend-b", "1"))).toBeNull();
    expect(readOperationReceipt(local, operationJournalKey(actor, "backend-a", "2"))).toBeNull();
  });
  it("no sobrescribe un comprobante corrupto", async () => {
    const local = storage(); local.setItem(key, "{");
    const rpc = vi.fn();
    await expect(saveWithOperationReceipt(rpc, actor, cambios, local, key, opts)).rejects.toBeInstanceOf(PendingOperationError);
    expect(rpc).not.toHaveBeenCalled();
  });
});
