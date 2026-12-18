import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  registro: [] as { tabla: string; op: string; n: number; opciones?: unknown }[],
  errorEnTabla: null as { message: string; code?: string } | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from, channel: vi.fn(), removeChannel: vi.fn() },
}));

import { createStartupDiagnostics } from "./startup-diagnostics";
import { createOrder } from "./actions/orders";
import {
  calcularPasos,
  controlFinalizar,
  controlIniciar,
  controlMarcarSerial,
  controlMarcarUnidad,
  consultarPerfilSesion,
  importarSerialesPreviosEnLote,
  pullDb,
  pullSerialSnapshot,
  pullSerialSnapshots,
  SERIAL_SNAPSHOT_BATCH_LIMIT,
  pushDb,
  reiniciarModoDeGuardado,
} from "./backend";
import { cloneDb, DomainError, emptyDb } from "./db";
import type { Db } from "./types";
import { readOperationReceipt, recoverOperationReceipt, type ReceiptStorage } from "./operation-receipts";

const ahora = "2026-09-21T12:00:00.000Z";

/** Inventario con un pedido en preparación que tiene un IMEI asignado. */
const antesDeDespachar = (): Db => {
  const db = emptyDb();
  db.orders.push({ id: "o1", code: "PED-260921-001", customerId: "", status: "en_preparacion", orderDate: ahora, total: 100, createdBy: "", createdAt: ahora, updatedAt: ahora });
  db.orderItems.push({ id: "oi1", orderId: "o1", productId: "", quantity: 1, unitPrice: 100, subtotal: 100 });
  db.orderItemUnits.push({ id: "oiu1", orderItemId: "oi1", unitId: "u1", createdAt: ahora });
  db.units.push({ id: "u1", productId: "", serial: "350000000000001", condition: "nuevo", status: "en_bodega", receivedAt: ahora, createdBy: "" });
  return db;
};

/** El mismo inventario después de despachar: cambia el pedido y la unidad, y se suman rastros. */
const despachado = (db: Db): Db => {
  const sig = cloneDb(db);
  sig.orders[0].status = "despachado";
  sig.units[0].status = "vendido";
  sig.movements.unshift({ id: "m1", productId: "", unitId: "u1", type: "salida", quantity: 1, referenceType: "pedido", referenceId: "o1", createdBy: "", createdAt: ahora });
  sig.auditLogs.unshift({ id: "a1", userId: "", userEmail: "a@x.com", action: "status", entity: "order", entityId: "o1", createdAt: ahora });
  return sig;
};

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.registro.length = 0;
  mocks.errorEnTabla = null;
  reiniciarModoDeGuardado();
  mocks.from.mockImplementation((tabla: string) => ({
    upsert: async (filas: unknown[], opciones: unknown) => {
      mocks.registro.push({ tabla, op: "upsert", n: filas.length, opciones });
      return { error: mocks.errorEnTabla };
    },
    insert: async (filas: unknown[]) => {
      mocks.registro.push({ tabla, op: "insert", n: filas.length });
      return { error: mocks.errorEnTabla };
    },
    delete: () => ({
      in: async (_columna: string, ids: string[]) => {
        mocks.registro.push({ tabla, op: "delete", n: ids.length });
        return { error: mocks.errorEnTabla };
      },
    }),
  }));
});

describe("importarSerialesPreviosEnLote", () => {
  it("envía el lote al RPC y devuelve filas nuevas y auditoría", async () => {
    const auditoria = {
      id: "22345678-1234-1234-1234-123456789012",
      userId: "admin-1",
      userEmail: "admin@example.com",
      action: "create",
      entity: "serial_previo",
      entityId: null,
      details: "1 seriales previos importados (lote)",
      createdAt: ahora,
    };
    mocks.rpc.mockResolvedValue({
      data: { importados: 1, duplicados: 1, auditoria },
      error: null,
    });

    const resultado = await importarSerialesPreviosEnLote(["SP-001", "sp-001"]);

    expect(mocks.rpc).toHaveBeenCalledWith("nexora_importar_seriales_previos", {
      p_seriales: ["SP-001", "sp-001"],
      p_notas: null,
    });
    expect(resultado.importados).toBe(1);
    expect(resultado.duplicados).toBe(1);
    expect(resultado.auditoria).toMatchObject({
      userId: "admin-1",
      entity: "serial_previo",
      entityId: undefined,
    });
  });

  it("rechaza lotes mayores de 20.000 antes de llamar al servidor", async () => {
    await expect(
      importarSerialesPreviosEnLote(Array.from({ length: 20_001 }, (_, i) => `SP-${i}`)),
    ).rejects.toMatchObject({ key: "serialesPrevios.excelErrorTooMany" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("traduce el rechazo del servidor para un usuario sin permiso", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "BODEGA_FORBIDDEN" },
    });

    await expect(importarSerialesPreviosEnLote(["SP-001"])).rejects.toMatchObject({
      key: "errors.forbidden",
    });
  });
});

describe("consultarPerfilSesion", () => {
  it("vincula la consulta a la sesión para abortarla sin reintentos", async () => {
    const controller = new AbortController();
    const maybeSingle = vi.fn().mockImplementation(async () => { controller.abort(); return {data:null,error:null}; });
    const abortSignal = vi.fn().mockReturnValue({maybeSingle});
    const eq = vi.fn().mockReturnValue({abortSignal});
    const select = vi.fn().mockReturnValue({eq});
    mocks.from.mockReturnValue({select} as never);
    await expect(consultarPerfilSesion("worker-1",controller.signal)).rejects.toThrow("Verificación de sesión cancelada");
    expect(abortSignal).toHaveBeenCalledWith(controller.signal);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });
  it("lee el perfil actual de la cuenta autenticada", async () => {
    const perfil = {
      id: "worker-1",
      email: "worker@example.com",
      full_name: "Trabajador",
      role: "bodeguero",
      is_active: true,
    };
    const maybeSingle = vi.fn().mockResolvedValue({ data: perfil, error: null });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ select } as never);

    await expect(consultarPerfilSesion("worker-1")).resolves.toEqual(perfil);
    expect(mocks.from).toHaveBeenCalledWith("bodega_profiles");
    expect(select).toHaveBeenCalledWith("id,email,full_name,role,is_active,created_at");
    expect(eq).toHaveBeenCalledWith("id", "worker-1");
  });

  it("propaga errores de red para no confundirlos con una cuenta desactivada", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "network unavailable" },
    });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    const select = vi.fn().mockReturnValue({ eq });
    mocks.from.mockReturnValue({ select } as never);

    await expect(consultarPerfilSesion("worker-1")).rejects.toThrow(
      "No se pudo verificar el perfil: network unavailable",
    );
  });
});

/** Model a committed RPC whose first response is lost. SQL locking is tested separately. */
const receiptFixture = () => {
  const actorId = "10000000-0000-4000-8000-000000000001";
  const key = "test:operation:next-1";
  const values = new Map<string, string>();
  const storage: ReceiptStorage = { getItem: k => values.get(k) ?? null,
    setItem: (k,v) => { values.set(k,v); }, removeItem: k => { values.delete(k); } };
  const committed = new Map<string,string>();
  let connected = true;
  let dropResponses = 1;
  mocks.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    expect(args.p_actor).toBe(actorId);
    const id = String(args.p_operacion);
    if (!connected) return { data: null, error: { message: "Failed to fetch" } };
    if (name === "nexora_resolver_operacion") return {
      data: { operation_id: id, status: committed.has(id) ? "confirmed" : "cancelled" }, error: null,
    };
    expect(name).toBe("nexora_guardar_operacion");
    const payload = JSON.stringify(args.p_cambios);
    const previous = committed.get(id);
    if (previous !== undefined) expect(payload).toBe(previous);
    else committed.set(id, payload);
    if (dropResponses > 0) {
      dropResponses -= 1;
      return { data: null, error: { message: "Failed to fetch" } };
    }
    return { data: { ok: true, operation_id: id, status: "confirmed", replayed: previous !== undefined }, error: null };
  });
  return { actorId, key, storage, committed,
    disconnectAfterCommit: () => {
      const original = mocks.rpc.getMockImplementation()!;
      mocks.rpc.mockImplementationOnce(async (name: string,args: Record<string,unknown>) => {
        const result = await original(name,args);
        connected = false;
        return result;
      });
    },
    reconnect: () => { connected = true; },
  };
};

describe("recepción de 1.350 seriales sin guardados parciales", () => {
  const fixture = (cantidad = 1350) => {
    const previo = emptyDb();
    previo.receptions.push({
      id: "r-1350", code: "REC-00001", status: "captura",
      receivedAt: ahora, createdBy: "u1", createdAt: ahora,
    });
    for (let i = 0; i < cantidad; i++) {
      previo.receptionItems.push({
        id: "ri-" + i, receptionId: "r-1350", productId: "p1",
        serial: "REP-" + String(i + 1).padStart(4, "0"), condition: "nuevo",
        createdAt: ahora,
      });
    }
    const siguiente = cloneDb(previo);
    siguiente.receptions[0].status = "confirmada";
    siguiente.receptions[0].confirmedAt = ahora;
    siguiente.receptionItems = [];
    for (let i = 0; i < cantidad; i++) {
      siguiente.units.push({
        id: "u-" + i, productId: "p1",
        serial: "REP-" + String(i + 1).padStart(4, "0"),
        condition: "nuevo", status: "en_bodega", receptionId: "r-1350",
        receivedAt: ahora, createdBy: "u1",
      });
      siguiente.movements.push({
        id: "m-" + i, productId: "p1", unitId: "u-" + i, type: "entrada",
        quantity: 1, referenceType: "recepcion", referenceId: "r-1350",
        createdBy: "u1", createdAt: ahora,
      });
    }
    return { previo, siguiente };
  };

  it("envía todo en UNA transacción sin dividir los lotes de unidades", async () => {
    const { previo, siguiente } = fixture();
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await pushDb(previo, siguiente);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const [funcion, params] = mocks.rpc.mock.calls[0];
    expect(funcion).toBe("nexora_guardar_con_version");
    const pasos = params.p_cambios.pasos as Array<{
      op: string; tabla: string; filas?: unknown[]; nuevos?: string[];
      ids?: string[]; esperados?: unknown[];
    }>;
    expect(pasos.find((p) => p.tabla === "bodega_units")?.filas).toHaveLength(1350);
    expect(pasos.find((p) => p.tabla === "bodega_units")?.nuevos).toHaveLength(1350);
    expect(pasos.find((p) => p.tabla === "bodega_movements")?.filas).toHaveLength(1350);
    expect(pasos.find((p) => p.tabla === "bodega_reception_items")?.ids).toHaveLength(1350);
    expect(pasos.find((p) => p.tabla === "bodega_reception_items")?.esperados).toHaveLength(1350);
    expect(pasos.find((p) => p.tabla === "bodega_receptions")?.filas).toHaveLength(1);
  });

  it("envía 8.573 unidades en una única transacción aun superando el límite normal", async () => {
    const { previo, siguiente } = fixture(8573);
    const cambios = { version: 1, pasos: calcularPasos(previo, siguiente) };
    expect(JSON.stringify(cambios).length).toBeGreaterThan(3_000_000);
    expect(JSON.stringify(cambios).length).toBeLessThan(16_000_000);
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await pushDb(previo, siguiente);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.registro).toEqual([]);
    expect(mocks.rpc.mock.calls[0][1].p_cambios.pasos.find(
      (p: { tabla: string }) => p.tabla === "bodega_units").filas).toHaveLength(8573);
  });

  it("una recepción de 1.350 equipos conserva el paquete completo y su ID al perder la respuesta", async () => {
    const { previo, siguiente } = fixture();
    const journal = receiptFixture();
    await pushDb(previo, siguiente, journal);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.mock.calls[0]).toEqual(mocks.rpc.mock.calls[1]);
    const pasos = mocks.rpc.mock.calls[0][1].p_cambios.pasos as ReturnType<typeof calcularPasos>;
    expect(pasos.find(p => p.tabla === "bodega_units")).toMatchObject({ nuevos: expect.any(Array) });
    expect(pasos.find(p => p.tabla === "bodega_units" && p.op === "upsert")?.op).toBe("upsert");
    const units = pasos.find(p => p.tabla === "bodega_units");
    const items = pasos.find(p => p.tabla === "bodega_reception_items");
    expect(units?.op === "upsert" && units.filas.length).toBe(1350);
    expect(items?.op === "borrar" && items.ids.length).toBe(1350);
    expect(journal.committed.size).toBe(1);
    expect(readOperationReceipt(journal.storage, journal.key)).toBeNull();
    expect(mocks.registro).toEqual([]);
    expect(previo.receptionItems).toHaveLength(1350);
  });

  it("no amplía el límite para una recepción con cambios ajenos", async () => {
    const { previo, siguiente } = fixture(8573);
    siguiente.settings.companyName = "Otra empresa";
    await expect(pushDb(previo, siguiente)).rejects.toBeInstanceOf(DomainError);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("si el servidor rechaza el lote no realiza guardados por tabla", async () => {
    const { previo, siguiente } = fixture();
    mocks.rpc.mockResolvedValue({
      data: null, error: { code: "57014", message: "canceling statement due to statement timeout" },
    });
    await expect(pushDb(previo, siguiente)).rejects.toBeInstanceOf(DomainError);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.registro).toEqual([]);
    expect(previo.receptions[0].status).toBe("captura");
    expect(previo.receptionItems).toHaveLength(1350);
  });
});

describe("recepciones · recuperación segura de errores de red", () => {
  const recepcionNueva = () => {
    const previo = emptyDb();
    const siguiente = cloneDb(previo);
    siguiente.receptions.push({
      id: "r-nueva", code: "REC-00090", status: "captura",
      receivedAt: ahora, createdBy: "user-1", createdAt: ahora,
    });
    return { previo, siguiente };
  };

  const servidorConfirma = (respuestas: (string | null)[]) => {
    const maybeSingle = vi.fn();
    for (const id of respuestas) maybeSingle.mockResolvedValueOnce({
      data: id ? { id } : null, error: null,
    });
    mocks.from.mockImplementation(() => ({
      select: () => ({ eq: () => ({ maybeSingle }) }),
    }));
    return maybeSingle;
  };

  it("si se perdió la respuesta pero ya se creó la recepción NO la envía dos veces", async () => {
    const { previo, siguiente } = recepcionNueva();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "TypeError: Failed to fetch" } });
    const read = servidorConfirma(["r-nueva"]);

    await expect(pushDb(previo, siguiente)).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("si la primera petición no llegó, reintenta una vez con el mismo UUID", async () => {
    const { previo, siguiente } = recepcionNueva();
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } })
      .mockResolvedValueOnce({ data: { ok: true }, error: null });
    servidorConfirma([null]);

    await expect(pushDb(previo, siguiente)).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.mock.calls[0][1]).toEqual(mocks.rpc.mock.calls[1][1]);
  });

  it("si la primera petición terminó mientras se reintentaba, reconoce el resultado real", async () => {
    const { previo, siguiente } = recepcionNueva();
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } })
      .mockResolvedValueOnce({
        data: null,
        error: { message: "BODEGA_CONFLICTO_CONCURRENCIA" },
      });
    servidorConfirma([null, "r-nueva"]);

    await expect(pushDb(previo, siguiente)).resolves.toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });

  it("si la red sigue caída, informa incertidumbre y nunca guarda tabla por tabla", async () => {
    const { previo, siguiente } = recepcionNueva();
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "TypeError: Failed to fetch" } });
    servidorConfirma([null, null]);
    await expect(pushDb(previo, siguiente)).rejects.toMatchObject({
      key: "errors.saveFailed",
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.registro).toEqual([]);
  });

  it("los rechazos de negocio no se reintentan y mantienen la protección atómica", async () => {
    const { previo, siguiente } = recepcionNueva();
    mocks.rpc.mockResolvedValue({
      data: null, error: { code: "42501", message: "BODEGA_FORBIDDEN" },
    });
    await expect(pushDb(previo, siguiente)).rejects.toBeInstanceOf(DomainError);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("persistencia del proveedor elegido en recepción", () => {
  it("incluye supplier_id en altas y modificaciones sin perder la referencia", () => {
    const previo = emptyDb();
    const siguiente = cloneDb(previo);
    siguiente.receptions.push({
      id: "recepcion-1",
      code: "REC-00001",
      supplierId: "proveedor-1",
      reference: "REM-4471",
      status: "captura",
      receivedAt: ahora,
      createdBy: "staff-1",
      createdAt: ahora,
    });
    const alta = calcularPasos(previo, siguiente).find((step) => step.tabla === "bodega_receptions");
    expect(alta?.op).toBe("upsert");
    if (alta?.op === "upsert") {
      expect(alta.filas[0]).toEqual(expect.objectContaining({
        supplier_id: "proveedor-1",
        reference: "REM-4471",
      }));
    }

    const modificado = cloneDb(siguiente);
    modificado.receptions[0].supplierId = "proveedor-2";
    const cambio = calcularPasos(siguiente, modificado).find((step) => step.tabla === "bodega_receptions");
    expect(cambio?.op).toBe("upsert");
    if (cambio?.op === "upsert") {
      expect(cambio.filas[0].supplier_id).toBe("proveedor-2");
      expect(cambio.esperados?.[0].supplier_id).toBe("proveedor-1");
    }
  });

  it("mantiene compatibilidad con recepciones antiguas sin proveedor", () => {
    const previo = emptyDb();
    const nuevo = cloneDb(previo);
    nuevo.receptions.push({
      id: "recepcion-antigua", code: "REC-00002", status: "captura",
      receivedAt: ahora, createdBy: "staff-1", createdAt: ahora,
    });
    const result = calcularPasos(previo, nuevo).find((step) => step.tabla === "bodega_receptions");
    expect(result?.op).toBe("upsert");
    if (result?.op === "upsert") expect(result.filas[0].supplier_id).toBeNull();
  });
});

describe("calcularPasos", () => {
  it("serializa la entidad de tipo de producto con el identificador SQL normalizado", () => {
    const previo = emptyDb();
    const siguiente = cloneDb(previo);
    siguiente.auditLogs.push({
      id: "audit-product-type",
      userId: "u1",
      userEmail: "admin@nexora.test",
      action: "create",
      entity: "productType",
      entityId: "pt1",
      details: "Parlantes",
      createdAt: ahora,
    });

    const paso = calcularPasos(previo, siguiente).find((item) => item.tabla === "bodega_audit_logs");
    expect(paso?.op === "upsert" ? paso.filas[0].entity : undefined).toBe("product_type");
  });

  it("no genera nada si no hay cambios", () => {
    const db = antesDeDespachar();
    expect(calcularPasos(db, cloneDb(db))).toEqual([]);
  });

  it("agrega/modifica en orden de referencias, borra al revés y deja los ajustes al final", () => {
    const previo = antesDeDespachar();
    const sig = despachado(previo);
    sig.orderItemUnits = [];
    sig.orderItems = [];
    sig.settings = { currency: "COP", companyName: "Bodega 6A" };

    const pasos = calcularPasos(previo, sig);
    expect(pasos.map((p) => `${p.op}:${p.tabla}`)).toEqual([
      "upsert:bodega_orders",
      "upsert:bodega_units",
      "upsert:bodega_movements",
      "upsert:bodega_audit_logs",
      "borrar:bodega_order_item_units", // se borra primero lo que depende de otra tabla
      "borrar:bodega_order_items",
      "upsert:bodega_settings",
    ]);
  });

  it("inserta eventos de garantía sin usar upsert", () => {
    const previo = emptyDb();
    const siguiente = cloneDb(previo);
    siguiente.warrantyEvents.push({
      id: "we1", warrantyId: "w1", status: "recibido",
      createdBy: "u1", createdAt: ahora,
    });
    expect(calcularPasos(previo, siguiente)).toContainEqual(
      expect.objectContaining({
        op: "upsert", tabla: "bodega_warranty_events", solo_alta: true,
      }),
    );
  });

  it("rechaza modificaciones de eventos históricos", () => {
    const previo = emptyDb();
    previo.warrantyEvents.push({
      id: "we1", warrantyId: "w1", status: "recibido",
      createdBy: "u1", createdAt: ahora,
    });
    const siguiente = cloneDb(previo);
    siguiente.warrantyEvents[0].notes = "alterado";
    expect(() => calcularPasos(previo, siguiente)).toThrow(DomainError);
  });

  it("rechaza la eliminación de eventos históricos", () => {
    const previo = emptyDb();
    previo.warrantyEvents.push({
      id: "we1", warrantyId: "w1", status: "recibido",
      createdBy: "u1", createdAt: ahora,
    });
    const siguiente = cloneDb(previo);
    siguiente.warrantyEvents = [];
    expect(() => calcularPasos(previo, siguiente)).toThrow(DomainError);
  });

  it("una garantía sin reemplazo no envía la columna replacement_unit_id (no depende de la migración 0012)", () => {
    const previo = emptyDb();
    const sig = cloneDb(previo);
    sig.warranties.push({
      id: "w1", code: "GAR-1", unitId: "u1", productId: "", reason: "no enciende",
      status: "recibido", receivedAt: ahora, createdBy: "",
    });
    const paso = calcularPasos(previo, sig).find((p) => p.tabla === "bodega_warranties");
    expect(paso?.op).toBe("upsert");
    if (paso?.op === "upsert") {
      expect(Object.keys(paso.filas[0])).not.toContain("replacement_unit_id");
    }
  });

  it("una garantía con reemplazo elegido sí envía replacement_unit_id", () => {
    const previo = emptyDb();
    const sig = cloneDb(previo);
    sig.warranties.push({
      id: "w1", code: "GAR-1", unitId: "u1", productId: "", reason: "no enciende",
      status: "reenvio_pendiente", resolucion: "cambio", replacementUnitId: "u2",
      receivedAt: ahora, createdBy: "",
    });
    const paso = calcularPasos(previo, sig).find((p) => p.tabla === "bodega_warranties");
    expect(paso?.op === "upsert" && paso.filas[0].replacement_unit_id).toBe("u2");
  });

  it("marca como 'solo alta' las bitácoras y no el resto", () => {
    const previo = antesDeDespachar();
    const pasos = calcularPasos(previo, despachado(previo));
    const soloAlta = Object.fromEntries(pasos.map((p) => [p.tabla, p.op === "upsert" ? p.solo_alta : null]));
    expect(soloAlta).toMatchObject({ bodega_orders: false, bodega_units: false, bodega_movements: true, bodega_audit_logs: true });
  });

  it("convierte los identificadores vacíos en null (la base espera uuid)", () => {
    const previo = antesDeDespachar();
    const pasos = calcularPasos(previo, despachado(previo));
    const unidades = pasos.find((p) => p.tabla === "bodega_units");
    expect(unidades?.op === "upsert" && unidades.filas[0].created_by).toBeNull();
    expect(unidades?.op === "upsert" && unidades.filas[0].product_id).toBeNull();
  });
});

describe("pushDb · guardado atómico", () => {
  it("con la función disponible: UNA sola llamada, sin tocar tabla por tabla", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const previo = antesDeDespachar();
    await pushDb(previo, despachado(previo));

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const [nombre, args] = mocks.rpc.mock.calls[0];
    expect(nombre).toBe("nexora_guardar_con_version");
    expect(args.p_cambios.version).toBe(1);
    expect(args.p_cambios.pasos.map((p: { tabla: string }) => p.tabla)).toEqual(["bodega_orders", "bodega_units", "bodega_movements", "bodega_audit_logs"]);
    expect(mocks.registro).toEqual([]);
  });

  it("conserva foto y ficha técnica en la instantánea esperada al editar otro campo", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });

    const previo = emptyDb();
    previo.products.push({
      id: "p1",
      sku: "IPHONE-13-128",
      name: "iPhone 13",
      description: "Equipo usado",
      imageUrl: "https://example.test/iphone.png",
      technicalSpecs: {
        storage: "128 GB",
        ram: "4 GB",
        customFields: [{ id: "color-1", name: "Color", value: "Azul" }],
      },
      price: 500,
      cost: 300,
      minStock: 1,
      isActive: true,
      createdAt: ahora,
      updatedAt: ahora,
    });
    const siguiente = cloneDb(previo);
    siguiente.products[0].name = "iPhone 13 reacondicionado";
    siguiente.products[0].updatedAt = "2026-09-22T12:00:00.000Z";

    await pushDb(previo, siguiente);

    const [nombre, args] = mocks.rpc.mock.calls[0];
    expect(nombre).toBe("nexora_guardar_con_version");
    const paso = args.p_cambios.pasos.find((item: { tabla: string }) => item.tabla === "bodega_products");
    expect(paso.esperados[0]).toMatchObject({
      id: "p1",
      image_url: "https://example.test/iphone.png",
      technical_specs: {
        storage: "128 GB",
        ram: "4 GB",
        customFields: [{ id: "color-1", name: "Color", value: "Azul" }],
      },
    });
    expect(paso.filas[0]).toMatchObject({
      id: "p1",
      name: "iPhone 13 reacondicionado",
      image_url: "https://example.test/iphone.png",
      technical_specs: {
        storage: "128 GB",
        ram: "4 GB",
        customFields: [{ id: "color-1", name: "Color", value: "Azul" }],
      },
    });
  });

  it("no llama a nada si no hay cambios", async () => {
    const db = antesDeDespachar();
    await pushDb(db, cloneDb(db));
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.registro).toEqual([]);
  });
});

describe("pushDb  guardado atomico obligatorio", () => {
  const sinFuncion = {
    data: null,
    error: {
      code: "PGRST202",
      message: "Could not find the function public.bodega_aplicar_cambios(p_cambios)",
    },
  };

  it("rechaza el guardado si la funcion RPC no existe", async () => {
    mocks.rpc.mockResolvedValue(sinFuncion);
    const previo = antesDeDespachar();
    await expect(pushDb(previo, despachado(previo))).rejects.toMatchObject({ key: "errors.saveFailed" });
    expect(mocks.registro).toEqual([]);
  });

  it("comprueba la RPC de nuevo en cada intento", async () => {
    mocks.rpc.mockResolvedValue(sinFuncion);
    const previo = antesDeDespachar();
    await expect(pushDb(previo, despachado(previo))).rejects.toBeInstanceOf(DomainError);
    await expect(pushDb(previo, despachado(previo))).rejects.toBeInstanceOf(DomainError);
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.registro).toEqual([]);
  });

  it("rechaza formatos incompatibles sin guardar por tablas", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "BODEGA_CAMBIOS_VERSION:2" } });
    const previo = antesDeDespachar();
    await expect(pushDb(previo, despachado(previo))).rejects.toMatchObject({ key: "errors.saveFailed" });
    expect(mocks.registro).toEqual([]);
  });

  it("no divide operaciones de 450 filas en guardados parciales", async () => {
    mocks.rpc.mockResolvedValue(sinFuncion);
    const sig = emptyDb();
    for (let i = 0; i < 450; i += 1) {
      sig.units.push({ id: `u${i}`, productId: "", serial: `S${i}`, condition: "nuevo", status: "en_bodega", receivedAt: ahora, createdBy: "" });
    }
    await expect(pushDb(emptyDb(), sig)).rejects.toBeInstanceOf(DomainError);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.registro).toEqual([]);
  });

  it("rechaza paquetes demasiado grandes sin escribir parcialmente", async () => {
    const sig = emptyDb();
    const relleno = "x".repeat(1500);
    for (let i = 0; i < 2500; i += 1) {
      sig.units.push({ id: `u${i}`, productId: "", serial: `S${i}`, condition: "nuevo", status: "en_bodega", notes: relleno, receivedAt: ahora, createdBy: "" });
    }
    await expect(pushDb(emptyDb(), sig)).rejects.toMatchObject({ key: "errors.saveFailed" });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.registro).toEqual([]);
  });

  it("rechaza respuestas RPC sin confirmacion explicita", async () => {
    const previo = antesDeDespachar();
    for (const data of [null, {}, { ok: false }, { ok: "true" }]) {
      mocks.rpc.mockResolvedValue({ data, error: null });
      await expect(pushDb(previo, despachado(previo))).rejects.toMatchObject({ key: "errors.saveFailed" });
    }
    expect(mocks.registro).toEqual([]);
  });
});
describe("pushDb · rechazos del servidor (NO se reintentan por tablas)", () => {
  const rechazo = async (error: { message: string; code?: string }) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    const previo = antesDeDespachar();
    let capturado: unknown;
    try {
      await pushDb(previo, despachado(previo));
    } catch (e) {
      capturado = e;
    }
    expect(mocks.registro).toEqual([]); // no hubo un segundo intento parcial
    expect(capturado).toBeInstanceOf(DomainError);
    return capturado as DomainError;
  };

  it("IMEI ya asignado a otro pedido", async () => {
    const e = await rechazo({ message: "BODEGA_UNIDAD_YA_ASIGNADA:350000000000001", code: "P0001" });
    expect(e.key).toBe("errors.unitAlreadyAssigned");
  });

  it("unidad no disponible, con su serial", async () => {
    const e = await rechazo({ message: "BODEGA_UNIDAD_NO_DISPONIBLE:350000000000009", code: "P0001" });
    expect(e.key).toBe("errors.unitNotAvailable");
    expect(e.params).toEqual({ serial: "350000000000009" });
  });

  it("dato duplicado o cruce de dos guardados: 'inténtalo de nuevo'", async () => {
    expect((await rechazo({ message: 'duplicate key value violates unique constraint "x"', code: "23505" })).key).toBe("errors.saveConflict");
    expect((await rechazo({ message: "deadlock detected", code: "40P01" })).key).toBe("errors.saveConflict");
  });

  it("un SKU duplicado en la base muestra el error específico de catálogo", async () => {
    expect(
      (
        await rechazo({
          message: 'duplicate key value violates unique constraint "bodega_products_sku_normalized_uniq"',
          code: "23505",
        })
      ).key,
    ).toBe("errors.skuDuplicated");
  });

  it("permisos (RLS) o corte de red: aviso genérico, sin reintento", async () => {
    expect((await rechazo({ message: "new row violates row-level security policy", code: "42501" })).key).toBe("errors.saveFailed");
    expect((await rechazo({ message: "TypeError: Failed to fetch" })).key).toBe("errors.saveFailed");
  });

  it("un rechazo NO desactiva el guardado atómico para los siguientes", async () => {
    await rechazo({ message: "BODEGA_UNIDAD_YA_ASIGNADA:x", code: "P0001" });
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    const previo = antesDeDespachar();
    await pushDb(previo, despachado(previo));
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.registro).toEqual([]);
  });
});

describe("control físico · las escrituras normales NO tocan las marcas", () => {
  it("una unidad con marca de control no envía checked_at ni checked_by", () => {
    const previo = antesDeDespachar();
    const sig = cloneDb(previo);
    sig.units[0].status = "vendido";
    sig.units[0].checkedAt = "2026-09-21T16:00:00.123456+00:00";
    sig.units[0].checkedBy = "u9";
    const paso = calcularPasos(previo, sig).find((p) => p.tabla === "bodega_units");
    expect(paso?.op).toBe("upsert");
    const filaEnviada = paso?.op === "upsert" ? paso.filas[0] : {};
    expect(filaEnviada).not.toHaveProperty("checked_at");
    expect(filaEnviada).not.toHaveProperty("checked_by");
    expect(filaEnviada.status).toBe("vendido");
  });

  it("un producto con control en curso no envía control_started_at", () => {
    const previo = antesDeDespachar();
    previo.products.push({ id: "p1", sku: "S", name: "iPhone", price: 1, cost: 1, minStock: 0, isActive: true, createdAt: ahora, updatedAt: ahora });
    const sig = cloneDb(previo);
    sig.products[0].name = "iPhone 14";
    sig.products[0].controlStartedAt = "2026-09-21T15:00:00+00:00";
    const paso = calcularPasos(previo, sig).find((p) => p.tabla === "bodega_products");
    const filaEnviada = paso?.op === "upsert" ? paso.filas[0] : {};
    expect(filaEnviada).not.toHaveProperty("control_started_at");
    expect(filaEnviada).not.toHaveProperty("control_started_by");
    expect(filaEnviada.name).toBe("iPhone 14");
  });
});

describe("control físico · llamadas al servidor", () => {
  const filaUnidad = { id: "u1", product_id: "p1", serial: "350000000000001", unit_condition: "nuevo", status: "en_bodega", received_at: ahora, checked_at: "2026-09-21T16:00:00.123456+00:00", checked_by: "b1" };
  const filaProducto = { id: "p1", sku: "S", name: "iPhone 14", price: 1, cost: 1, min_stock: 0, is_active: true, created_at: ahora, updated_at: ahora, control_started_at: "2026-09-21T15:00:00.5+00:00", control_started_by: "b1" };

  it("iniciar: llama a la función con el producto y devuelve el producto con su inicio", async () => {
    mocks.rpc.mockResolvedValue({ data: filaProducto, error: null });
    const producto = await controlIniciar("p1");
    expect(mocks.rpc).toHaveBeenCalledWith("bodega_control_iniciar", { p_product_id: "p1" });
    expect(producto.controlStartedAt).toBe("2026-09-21T15:00:00.5+00:00");
    expect(producto.controlStartedBy).toBe("b1");
  });

  it("marcar serial: entiende cada resultado del servidor", async () => {
    mocks.rpc.mockResolvedValue({ data: { resultado: "verificada", unidad: filaUnidad }, error: null });
    const ok = await controlMarcarSerial("p1", " 350000000000001 ");
    expect(mocks.rpc).toHaveBeenCalledWith("bodega_control_marcar_serial", { p_product_id: "p1", p_serial: " 350000000000001 " });
    expect(ok.resultado).toBe("verificada");
    expect("unidad" in ok && ok.unidad.checkedAt).toBe("2026-09-21T16:00:00.123456+00:00");

    mocks.rpc.mockResolvedValue({ data: { resultado: "fuera_de_estado", unidad: { ...filaUnidad, status: "vendido" } }, error: null });
    const fuera = await controlMarcarSerial("p1", "x");
    expect("unidad" in fuera && fuera.unidad.status).toBe("vendido");

    mocks.rpc.mockResolvedValue({ data: { resultado: "otro_producto", serial: "360", producto: "Otro" }, error: null });
    expect(await controlMarcarSerial("p1", "360")).toEqual({ resultado: "otro_producto", serial: "360", producto: "Otro" });

    mocks.rpc.mockResolvedValue({ data: { resultado: "no_existe", serial: "999" }, error: null });
    expect(await controlMarcarSerial("p1", "999")).toEqual({ resultado: "no_existe", serial: "999" });

    mocks.rpc.mockResolvedValue({ data: { resultado: "liberada", serial: "111" }, error: null });
    expect((await controlMarcarSerial("p1", "111")).resultado).toBe("liberada");
  });

  it("marcar/desmarcar a mano y finalizar usan sus funciones", async () => {
    mocks.rpc.mockResolvedValue({ data: filaUnidad, error: null });
    const unidad = await controlMarcarUnidad("u1", true);
    expect(mocks.rpc).toHaveBeenCalledWith("bodega_control_marcar_unidad", { p_unit_id: "u1", p_verificada: true });
    expect(unidad.checkedBy).toBe("b1");

    mocks.rpc.mockResolvedValue({ data: { ...filaProducto, control_started_at: null, control_started_by: null }, error: null });
    const cerrado = await controlFinalizar("p1", "resumen");
    expect(mocks.rpc).toHaveBeenCalledWith("bodega_control_finalizar", { p_product_id: "p1", p_resumen: "resumen" });
    expect(cerrado.controlStartedAt).toBeUndefined();
  });

  it("traduce los errores del servidor a avisos entendibles", async () => {
    const claveDe = async (error: { message: string; code?: string }) => {
      mocks.rpc.mockResolvedValue({ data: null, error });
      return controlIniciar("p1").then(() => "", (e: DomainError) => e.key);
    };
    expect(await claveDe({ code: "PGRST202", message: "Could not find the function public.bodega_control_iniciar" })).toBe("control.notAvailable");
    expect(await claveDe({ message: "BODEGA_CONTROL_NO_ACTIVO", code: "P0001" })).toBe("control.notActive");
    expect(await claveDe({ message: "BODEGA_CONTROL_PRODUCTO_NO_EXISTE", code: "P0001" })).toBe("errors.notFound");
    expect(await claveDe({ message: "TypeError: Failed to fetch" })).toBe("errors.saveFailed");
  });
});

describe("orderDate / deliveryDate · fecha del pedido no se corre un día por la zona horaria", () => {
  /** Simula lo que responde Supabase: una sola tabla con filas fijas; el resto, vacías. */
  const servidorCon = (filasOrders: Record<string, unknown>[]) => {
    mocks.from.mockImplementation((tabla: string) => {
      const encadenable = {
        order: () => encadenable,
        eq: () => encadenable,
        abortSignal: () => encadenable,
        range: async () => ({ data: tabla === "bodega_orders" ? filasOrders : [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return { select: () => encadenable };
    });
  };

  it("una fila del servidor con la medianoche en UTC (como quedó en producción) se lee como ese mismo día", async () => {
    // Exactamente lo que devolvió Supabase para PED-260921-001/002 antes de esta corrección.
    servidorCon([
      { id: "o1", code: "PED-260921-001", status: "despachado", order_date: "2026-09-21T00:00:00+00:00", delivery_date: "2026-09-21T00:00:00+00:00", total: 0 },
    ]);
    const db = await pullDb();
    expect(db.orders[0].orderDate).toBe("2026-09-21");
    expect(db.orders[0].deliveryDate).toBe("2026-09-21");
  });

  it("sin fecha de entrega, sigue sin fecha (no inventa una)", async () => {
    servidorCon([
      { id: "o1", code: "PED-1", status: "en_preparacion", order_date: "2026-09-21T00:00:00+00:00", delivery_date: null, total: 0 },
    ]);
    const db = await pullDb();
    expect(db.orders[0].deliveryDate).toBeUndefined();
  });

  it("al escribir, orderDate usa el día en Bogotá aunque en UTC ya sea el día siguiente", () => {
    // 23:30 en Bogotá (día 20) es 04:30 UTC del día 21: con la hora UTC habría quedado "21".
    vi.setSystemTime(new Date("2026-09-21T04:30:00Z"));
    const db = emptyDb();
    db.customers.push({ id: "c1", name: "Cliente", isActive: true, createdAt: ahora });
    db.products.push({ id: "p1", sku: "S1", name: "iPhone", price: 100, cost: 50, minStock: 0, isActive: true, createdAt: ahora, updatedAt: ahora });
    const order = createOrder(
      db,
      { id: "u1", email: "b@x.com", fullName: "Bodeguero", role: "bodeguero" },
      { customerId: "c1", lineas: [{ productId: "p1", quantity: 1 }] },
    );
    expect(order.orderDate).toBe("2026-09-20");
    vi.useRealTimers();
  });
});

describe("traducirErrorServidor · duplicado dentro de una recepción", () => {
  it("un choque de duplicado en bodega_reception_items usa el mismo aviso que la validación al escanear (no el genérico de 'otro dispositivo')", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "bodega_reception_items_serial_unico_por_recepcion"',
      },
    });
    const previo = antesDeDespachar();
    const sig = cloneDb(previo);
    sig.receptionItems.push({
      id: "ri1", receptionId: "r1", productId: "p1", serial: "1", condition: "nuevo", createdAt: ahora,
    });
    const clave = await pushDb(previo, sig).then(
      () => "",
      (e: DomainError) => e.key,
    );
    expect(clave).toBe("errors.serialDuplicateInReception");
  });

  it("un duplicado en otra tabla sigue usando el aviso genérico de conflicto", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "23505", message: 'duplicate key value violates unique constraint "bodega_units_serial_key"' },
    });
    const previo = antesDeDespachar();
    const sig = cloneDb(previo);
    sig.units[0].notes = "cambio cualquiera";
    const clave = await pushDb(previo, sig).then(
      () => "",
      (e: DomainError) => e.key,
    );
    expect(clave).toBe("errors.saveConflict");
  });
});

describe("orden de seriales al recibir o serializar (no por un id interno al azar)", () => {
  it("usa el UUID para las colecciones completas y conserva el orden SQL de la bitácora acotada", async () => {
    const ordenesPedidos: Record<string, unknown[]> = {};
    mocks.from.mockImplementation((tabla: string) => {
      const llamadasTabla: unknown[] = [];
      ordenesPedidos[tabla] = llamadasTabla;
      const encadenable = {
        order: (columna: string, opciones: unknown) => {
          llamadasTabla.push({ columna, opciones });
          return encadenable;
        },
        eq: () => encadenable,
        abortSignal: () => encadenable,
        range: async () => ({ data: [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return { select: () => encadenable };
    });

    await pullDb();

    for (const table of ["bodega_reception_items", "bodega_order_item_units", "bodega_movements", "bodega_units"])
      expect(ordenesPedidos[table]).toEqual([{ columna: "id", opciones: { ascending: true } }]);
    expect(ordenesPedidos["bodega_audit_logs"]).toEqual([
      { columna: "created_at", opciones: { ascending: false } },
      { columna: "id", opciones: { ascending: true } },
    ]);
  });
});

describe("recepción inteligente y pedido Excel en una sola transacción", () => {
  it("inserta la recepción y unidades nuevas antes de asignarlas al pedido", async () => {
    const previo = antesDeDespachar();
    const siguiente = cloneDb(previo);
    siguiente.receptions.push({ id: "r-excel", code: "REC-00002", status: "confirmada", receivedAt: ahora, confirmedAt: ahora, createdBy: "", createdAt: ahora });
    siguiente.units.push({ id: "u-nueva", productId: "", serial: "350000000000002", condition: "nuevo", status: "en_bodega", receptionId: "r-excel", receivedAt: ahora, createdBy: "" });
    siguiente.orders.push({ id: "o-excel", code: "PED-00002", customerId: "", status: "preparado", orderDate: ahora, createdBy: "", createdAt: ahora, updatedAt: ahora });
    siguiente.orderItems.push({ id: "oi-excel", orderId: "o-excel", productId: "", condition: "nuevo", quantity: 1 });
    siguiente.orderItemUnits.push({ id: "a-excel", orderItemId: "oi-excel", unitId: "u-nueva", createdAt: ahora });
    siguiente.movements.push({ id: "m-excel", productId: "", unitId: "u-nueva", type: "entrada", referenceType: "recepcion", referenceId: "r-excel", quantity: 1, createdAt: ahora, createdBy: "" });
    mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null });
    await pushDb(previo, siguiente);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const pasos = mocks.rpc.mock.calls[0][1].p_cambios.pasos as ReturnType<typeof calcularPasos>;
    const index = (table: string) => pasos.findIndex(paso => paso.tabla === table);
    expect(index("bodega_receptions")).toBeGreaterThanOrEqual(0);
    expect(index("bodega_receptions")).toBeLessThan(index("bodega_units"));
    expect(index("bodega_units")).toBeLessThan(index("bodega_order_item_units"));
    expect(index("bodega_orders")).toBeLessThan(index("bodega_order_items"));
    expect(index("bodega_order_items")).toBeLessThan(index("bodega_order_item_units"));
    expect(index("bodega_units")).toBeLessThan(index("bodega_movements"));
    expect(mocks.registro).toEqual([]);
  });
});

describe("pullDb · progreso real de descarga", () => {
  it("lee solo las 13 colecciones del panel y después las 4 diferidas, sin repetir tablas ni ajustes", async () => {
    const requests: string[] = [];
    mocks.from.mockImplementation((table: string) => {
      requests.push(table);
      const q = { select: () => q, order: () => q, eq: () => q, abortSignal: () => q,
        range: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: null, error: null }) };
      return q;
    });
    const progress = vi.fn();
    await pullDb(progress, undefined, undefined, "panel");
    const panel = [...requests];
    expect(panel).toHaveLength(14);
    expect(progress.mock.calls.at(-1)?.[0]).toMatchObject({completed:13,total:13,readingSettings:true});
    expect(panel).toContain("bodega_settings");
    requests.length = 0; progress.mockClear();
    await pullDb(progress, undefined, undefined, "deferred");
    expect(requests).toHaveLength(4);
    expect(requests.every(table => !panel.includes(table))).toBe(true);
    expect(progress.mock.calls.at(-1)?.[0]).toMatchObject({completed:4,total:4,readingSettings:false});
    const union = [...panel, ...requests].sort();
    requests.length = 0;
    await pullDb();
    expect([...requests].sort()).toEqual(union);
  });
  it("registra las 17 colecciones sin cambiar consultas, resultados ni progreso", async () => {
    const requests: string[] = [];
    mocks.from.mockImplementation((tabla: string) => {
      requests.push(tabla);
      const query = { select: () => query, order: () => query, eq: () => query, abortSignal: () => query,
        range: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: null, error: null }) };
      return query;
    });
    const progress = vi.fn();
    const original = await pullDb(progress);
    const originalRequests = [...requests];
    const originalProgress = [...progress.mock.calls];
    requests.length = 0;
    progress.mockClear();
    const diagnostic = createStartupDiagnostics();
    expect(await pullDb(progress, undefined, diagnostic.recorder())).toEqual(original);
    expect(requests).toEqual(originalRequests);
    expect(progress.mock.calls).toEqual(originalProgress);
    expect(diagnostic.summary().filter(s => s.stage.startsWith("collection:"))).toHaveLength(17);
    expect(diagnostic.summary().find(s=>s.stage==="collection:units")).toMatchObject({pages:1,rows:0,outcome:"success"});
  });
  it("publica grupos completados y filas recibidas solo al resolver consultas", async () => {
    let release!: (value: { data: unknown[]; error: null }) => void;
    const delayed = new Promise<{ data: unknown[]; error: null }>(resolve => { release = resolve; });
    mocks.from.mockImplementation((tabla: string) => {
      const query = {
        select: () => query,
        order: () => query,
        eq: () => query,
        abortSignal: () => query,
        range: () => tabla === "bodega_units" ? delayed : Promise.resolve({ data: [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return query;
    });
    const progress = vi.fn();
    const loading = pullDb(progress);
    await Promise.resolve();
    await Promise.resolve();
    expect(progress.mock.calls[0][0]).toMatchObject({ completed: 0, receivedRows: 0, readingSettings: false });
    expect(progress.mock.calls.every(([p]) => p.completed < p.total)).toBe(true);
    release({ data: [], error: null });
    await loading;
    const final = progress.mock.calls.at(-1)![0];
    expect(final.completed).toBe(final.total);
    expect(final.readingSettings).toBe(true);
    expect(final.receivedRows).toBe(0);
  });
});

describe("pullDb · cancelación de descargas", () => {
  it("no inicia consultas si la sesión ya terminó", async () => {
    const controller = new AbortController();
    controller.abort();
    mocks.from.mockClear();
    await expect(pullDb(undefined, controller.signal)).rejects.toThrow("Descarga de inventario cancelada");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("cancela las otras peticiones si una tabla falla", async () => {
    const signals: AbortSignal[] = [];
    const canceladas = vi.fn();
    mocks.from.mockImplementation((tabla: string) => {
      let signal: AbortSignal;
      const query = {
        select: () => query,
        order: () => query,
        abortSignal: (value: AbortSignal) => { signal = value; signals.push(value); return query; },
        range: () => tabla === "bodega_units"
          ? Promise.resolve({ data: null, error: { message: "fallo de prueba" } })
          : new Promise(resolve => signal.addEventListener("abort", () => {
              canceladas();
              resolve({ data: null, error: { message: "cancelada" } });
            }, { once: true })),
      };
      return query;
    });
    await expect(pullDb()).rejects.toThrow("No se pudo leer bodega_units: fallo de prueba");
    expect(signals.length).toBeGreaterThan(1);
    expect(signals.every(signal => signal.aborted)).toBe(true);
    expect(canceladas).toHaveBeenCalledTimes(signals.length - 1);
  });

  it("propaga el cierre de sesión a las solicitudes y no carga ajustes", async () => {
    const controller = new AbortController();
    const progress = vi.fn();
    const signals: AbortSignal[] = [];
    mocks.from.mockImplementation(() => {
      let signal: AbortSignal;
      const query = {
        select: () => query,
        order: () => query,
        abortSignal: (value: AbortSignal) => { signal = value; signals.push(value); return query; },
        range: () => new Promise(resolve => signal.addEventListener("abort", () =>
          resolve({ data: null, error: { message: "cancelada" } }), { once: true })),
      };
      return query;
    });
    mocks.from.mockClear();
    const loading = pullDb(progress, controller.signal);
    // Las tablas independientes comienzan mientras se comprueban las versiones.
    await Promise.resolve();
    await Promise.resolve();
    expect(signals.length).toBeGreaterThan(1);
    controller.abort();
    await expect(loading).rejects.toThrow("Descarga de inventario cancelada");
    expect(signals.length).toBeGreaterThan(1);
    expect(signals.every(signal => signal.aborted)).toBe(true);
    expect(mocks.from).not.toHaveBeenCalledWith("bodega_settings");
    expect(progress).toHaveBeenCalledTimes(1);
  });
});

describe("consulta agrupada de IMEI", () => {
  const row = (serial: string) => ({
    id: "unit-" + serial, serial, product_id: "p1", status: "liberado",
    received_at: ahora,
    product: { id: "p1", sku: "S1", name: "Referencia", created_at: ahora, updated_at: ahora },
    assignments: [],
  });
  const mockBatch = (data: unknown, error: { message: string } | null = null) => {
    const inFilter = vi.fn().mockResolvedValue({ data, error });
    const select = vi.fn().mockReturnValue({ in: inFilter });
    mocks.from.mockClear();
    mocks.from.mockReturnValue({ select });
    return { inFilter, select };
  };

  it("lee varios IMEI con una sola solicitud y conserva el orden solicitado", async () => {
    const { inFilter } = mockBatch([row("002"), row("001")]);
    const result = await pullSerialSnapshots(["001", "002", "001"]);
    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.from).toHaveBeenCalledWith("bodega_units");
    expect(inFilter).toHaveBeenCalledWith("serial", ["001", "002"]);
    expect(result?.map(item => item.unit.serial)).toEqual(["001", "002"]);
  });
  it("rechaza todo el lote si falta un IMEI o hay duplicados inesperados", async () => {
    mockBatch([row("001")]);
    expect(await pullSerialSnapshots(["001", "002"])).toBeNull();
    mockBatch([row("001"), row("001")]);
    expect(await pullSerialSnapshots(["001", "002"])).toBeNull();
    mockBatch([row("001"), row("003")]);
    expect(await pullSerialSnapshots(["001", "002"])).toBeNull();
  });
  it("no acepta una ficha sin vínculos completos", async () => {
    mockBatch([row("001"), { ...row("002"), product: null }]);
    await expect(pullSerialSnapshots(["001", "002"])).rejects.toThrow("Respuesta incompleta del IMEI");
  });
  it("conserva los vínculos de pedidos y rechaza errores del servidor", async () => {
    const order = { id: "o1", code: "PED-1", created_at: ahora, updated_at: ahora, order_date: ahora };
    const line = { id: "l1", order_id: "o1", product_id: "p1", quantity: 1, order };
    const assignment = { id: "a1", order_item_id: "l1", unit_id: "unit-001", created_at: ahora, line };
    mockBatch([{ ...row("001"), assignments: [assignment] }, row("002")]);
    const result = await pullSerialSnapshots(["001", "002"]);
    expect(result?.[0].assignments[0].unitId).toBe("unit-001");
    expect(result?.[0].lines[0].orderId).toBe("o1");
    expect(result?.[0].orders[0].id).toBe("o1");
    mockBatch(null, { message: "red no disponible" });
    await expect(pullSerialSnapshots(["001", "002"])).rejects.toThrow("red no disponible");
  });
  it("no consulta lotes fuera del límite o vacíos", async () => {
    mocks.from.mockClear();
    expect(await pullSerialSnapshots([])).toBeNull();
    expect(await pullSerialSnapshots([""])).toBeNull();
    expect(await pullSerialSnapshots(Array.from({ length: SERIAL_SNAPSHOT_BATCH_LIMIT + 1 }, (_, i) => String(i)))).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("mantiene la consulta exacta de un solo IMEI", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: row("001"), error: null });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    mocks.from.mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    expect((await pullSerialSnapshot("001"))?.unit.serial).toBe("001");
    expect((await pullSerialSnapshots(["001"]))?.[0].unit.serial).toBe("001");
    expect(eq).toHaveBeenCalledWith("serial", "001");
  });
});

describe("pullDb · reutilización de historiales verificados", () => {
  const fingerprint = (movement = "a", serial = "b") => ({
    movements: { count: 1, token: movement.repeat(64) },
    serialesPrevios: { count: 1, token: serial.repeat(64) },
  });
  const mockHistory = () => {
    const reads: Record<string, number> = {};
    mocks.from.mockImplementation((table: string) => {
      const query = {
        order: () => query,
        eq: () => query,
        abortSignal: () => query,
        range: async () => {
          reads[table] = (reads[table] ?? 0) + 1;
          const data = table === "bodega_movements"
            ? [{ id: "m1", product_id: "p1", type: "entrada", quantity: 1, created_at: ahora }]
            : table === "bodega_previous_serials"
              ? [{ id: "s1", serial: "001", created_at: ahora }]
              : [];
          return { data, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return { select: () => query };
    });
    return reads;
  };
  const response = (data: unknown) => ({ data, error: null });

  it("reutiliza ambos historiales sin compartir objetos mutables y vuelve a leer unidades", async () => {
    const reads = mockHistory();
    mocks.rpc.mockResolvedValue(response(fingerprint()));
    const session = new AbortController();
    const first = await pullDb(undefined, session.signal);
    first.movements[0].notes = "mutación local";
    const second = await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(1);
    expect(reads.bodega_previous_serials).toBe(1);
    expect(reads.bodega_units).toBe(2);
    expect(second.movements[0].notes).toBeUndefined();
    expect(second.serialesPrevios[0].serial).toBe("001");
  });
  it("descarga solo el historial que cambió y aísla otra sesión", async () => {
    const reads = mockHistory();
    const session = new AbortController();
    mocks.rpc.mockResolvedValue(response(fingerprint()));
    await pullDb(undefined, session.signal);
    mocks.rpc.mockResolvedValue(response(fingerprint("c")));
    await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(2);
    expect(reads.bodega_previous_serials).toBe(1);
    await pullDb(undefined, new AbortController().signal);
    expect(reads.bodega_movements).toBe(3);
    expect(reads.bodega_previous_serials).toBe(2);
  });
  it("vuelve a descargar si la huella cambia durante una reutilización", async () => {
    const reads = mockHistory();
    const session = new AbortController();
    mocks.rpc.mockResolvedValue(response(fingerprint()));
    await pullDb(undefined, session.signal);
    mocks.rpc.mockResolvedValueOnce(response(fingerprint())).mockResolvedValueOnce(response(fingerprint("c")));
    await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(2);
    expect(reads.bodega_previous_serials).toBe(1);
  });
  it("cae a lecturas completas si el RPC falla o devuelve una respuesta inválida", async () => {
    const reads = mockHistory();
    const session = new AbortController();
    mocks.rpc.mockResolvedValue(response(fingerprint()));
    await pullDb(undefined, session.signal);
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "no disponible" } });
    await pullDb(undefined, session.signal);
    mocks.rpc.mockResolvedValue(response({ movements: { count: 1, token: "incorrecto" } }));
    await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(3);
    expect(reads.bodega_previous_serials).toBe(3);
  });
  it("no almacena una lectura cuyo total no coincide con el servidor", async () => {
    const reads = mockHistory();
    const session = new AbortController();
    mocks.rpc.mockResolvedValue(response({ ...fingerprint(), movements: { count: 2, token: "a".repeat(64) } }));
    await pullDb(undefined, session.signal);
    await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(2);
    expect(reads.bodega_previous_serials).toBe(1);
  });
  it("prepara la caché desde la apertura inicial sin omitir filas ni falsear el progreso", async () => {
    const reads = mockHistory();
    mocks.rpc.mockResolvedValue(response(fingerprint()));
    const progress = vi.fn();
    const session = new AbortController();
    const first = await pullDb(progress, session.signal);
    expect(first.movements).toHaveLength(1);
    expect(first.serialesPrevios).toHaveLength(1);
    expect(progress.mock.calls.at(-1)?.[0]).toMatchObject({ receivedRows: 2, readingSettings: true });
    const second = await pullDb(undefined, session.signal);
    expect(second.movements).toEqual(first.movements);
    expect(second.serialesPrevios).toEqual(first.serialesPrevios);
    expect(reads.bodega_movements).toBe(1);
    expect(reads.bodega_previous_serials).toBe(1);
    expect(reads.bodega_units).toBe(2);
  });
  it("no reutiliza caché si se solicita expresamente una apertura completa con progreso", async () => {
    const reads = mockHistory();
    mocks.rpc.mockResolvedValue(response(fingerprint()));
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    await pullDb(vi.fn(), session.signal);
    expect(reads.bodega_movements).toBe(2);
    expect(reads.bodega_previous_serials).toBe(2);
  });
  it("no guarda una colección que cambia durante el inicio", async () => {
    const reads = mockHistory();
    mocks.rpc.mockResolvedValueOnce(response(fingerprint())).mockResolvedValueOnce(response(fingerprint("c")));
    mocks.rpc.mockResolvedValue(response(fingerprint("c")));
    const session = new AbortController();
    await pullDb(vi.fn(), session.signal);
    await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(2);
    expect(reads.bodega_previous_serials).toBe(1);
  });
  it("mantiene la apertura completa si las versiones no están disponibles", async () => {
    const reads = mockHistory();
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "no disponible" } });
    const session = new AbortController();
    const result = await pullDb(vi.fn(), session.signal);
    expect(result.movements).toHaveLength(1);
    expect(result.serialesPrevios).toHaveLength(1);
    await pullDb(undefined, session.signal);
    expect(reads.bodega_movements).toBe(2);
    expect(reads.bodega_previous_serials).toBe(2);
  });
  it("sin sesión explícita no consulta versiones", async () => {
    mockHistory();
    await pullDb(vi.fn());
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("pullDb · delta de seriales previos por partición", () => {
  const idA = "aa000000-0000-4000-8000-000000000001";
  const idB = "bb000000-0000-4000-8000-000000000002";
  const idC = "cc000000-0000-4000-8000-000000000003";
  const row = (id: string, serial: string) => ({ id, serial, created_at: ahora });
  const version = (token: string, count = 1) => ({ count, token: token.repeat(64) });
  const buckets = { aa: version("a"), bb: version("b") };
  const changed = { aa: version("c"), cc: version("d") };
  const setup = () => {
    let fullReads = 0;
    let currentRows = [row(idA, "001"), row(idB, "002")];
    let current = version("e", 2);
    let manifest = buckets as Record<string, ReturnType<typeof version>>;
    let deltaRows: unknown[] | null = null;
    mocks.from.mockImplementation((table: string) => {
      const query = {
        order: () => query, eq: () => query, abortSignal: () => query,
        range: async () => {
          if (table === "bodega_previous_serials") fullReads++;
          return { data: table === "bodega_previous_serials" ? currentRows : [], error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return { select: () => query };
    });
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === "nexora_history_fingerprints"
        ? { movements: version("f", 0), serialesPrevios: current }
        : { ...current, buckets: manifest, rows: deltaRows },
      error: null,
    }));
    return {
      reads: () => fullReads,
      change: (rows: unknown[] | null) => {
        current = version("1", 2); manifest = changed; deltaRows = rows;
        currentRows = [row(idA, "001-editado"), row(idC, "003")];
      },
    };
  };
  it("reemplaza particiones modificadas y elimina las ausentes sin descargar todo", async () => {
    const fixture = setup();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    fixture.change([row(idC, "003"), row(idA, "001-editado")]);
    const result = await pullDb(undefined, session.signal);
    expect(fixture.reads()).toBe(1);
    expect(result.serialesPrevios.map(s => s.serial)).toEqual(["001-editado", "003"]);
    expect(mocks.rpc).toHaveBeenCalledWith("nexora_previous_serials_delta", { p_known: { aa: "a".repeat(64), bb: "b".repeat(64) } });
  });
  it("vuelve a la descarga completa si el delta no contiene todas las filas", async () => {
    const fixture = setup();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    fixture.change([row(idA, "001-editado")]);
    const result = await pullDb(undefined, session.signal);
    expect(fixture.reads()).toBe(2);
    expect(result.serialesPrevios.map(s => s.serial)).toEqual(["001-editado", "003"]);
  });
  it("vuelve a la descarga completa cuando el servidor limita un delta grande", async () => {
    const fixture = setup();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    fixture.change(null);
    await pullDb(undefined, session.signal);
    expect(fixture.reads()).toBe(2);
  });
});

describe("pullDb · delta de movimientos por partición", () => {
  const idA = "aa000000-0000-4000-8000-000000000001";
  const idB = "bb000000-0000-4000-8000-000000000002";
  const idC = "cc000000-0000-4000-8000-000000000003";
  const idD = "dd000000-0000-4000-8000-000000000004";
  const row = (id: string, created_at: string) => ({ id, product_id: "p1", type: "entrada", quantity: 1, created_at });
  const version = (token: string, count = 1) => ({ count, token: token.repeat(64) });
  const setup = () => {
    let fullReads = 0;
    let currentRows = [row(idB, "2026-09-21T12:00:00.000200+00:00"), row(idA, "2026-09-21T12:00:00.000100+00:00")];
    let current = version("e", 2);
    let manifest: Record<string, ReturnType<typeof version>> = { aa: version("a"), bb: version("b") };
    let deltaRows: unknown[] | null = null;
    mocks.from.mockImplementation((table: string) => {
      const query = {
        order: () => query, eq: () => query, abortSignal: () => query,
        range: async () => {
          if (table === "bodega_movements") fullReads++;
          return { data: table === "bodega_movements" ? currentRows : [], error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return { select: () => query };
    });
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === "nexora_history_fingerprints"
        ? { movements: current, serialesPrevios: version("f", 0) }
        : name === "nexora_movements_delta" ? { ...current, buckets: manifest, rows: deltaRows } : null,
      error: null,
    }));
    return {
      reads: () => fullReads,
      change: (kind: "valid" | "incomplete" | "invalidDate" | "tooLarge") => {
        current = version("1", 3);
        manifest = { bb: version("b"), cc: version("c"), dd: version("d") };
        const c = row(idC, "2026-09-21T07:00:00.000200-05:00");
        const d = row(idD, "2026-09-21T12:00:00.000300+00:00");
        currentRows = [d, currentRows[0], c];
        deltaRows = kind === "valid" ? [c, d] : kind === "incomplete" ? [c] :
          kind === "invalidDate" ? [{ ...c, created_at: "invalid" }, d] : null;
      },
    };
  };
  it("mantiene orden descendente, microsegundos, empate UUID y bajas", async () => {
    const fixture = setup();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    fixture.change("valid");
    const result = await pullDb(undefined, session.signal);
    expect(fixture.reads()).toBe(1);
    expect(result.movements.map(m => m.id)).toEqual([idD, idB, idC]);
    expect(mocks.rpc).toHaveBeenCalledWith("nexora_movements_delta", { p_known: { aa: "a".repeat(64), bb: "b".repeat(64) } });
  });
  it.each(["incomplete", "invalidDate", "tooLarge"] as const)("recupera historial completo ante %s", async kind => {
    const fixture = setup();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    fixture.change(kind);
    const result = await pullDb(undefined, session.signal);
    expect(fixture.reads()).toBe(2);
    expect(result.movements.map(m => m.id)).toEqual([idD, idB, idC]);
  });
});

describe("guardados de negocio con comprobante persistente", () => {
  it("el despacho de un pedido no duplica movimientos si la respuesta se pierde", async () => {
    const previo = antesDeDespachar();
    const siguiente = despachado(previo);
    const journal = receiptFixture();
    await pushDb(previo, siguiente, journal);
    expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0]);
    const pasos = mocks.rpc.mock.calls[0][1].p_cambios.pasos as ReturnType<typeof calcularPasos>;
    expect(pasos.map(p => p.tabla)).toEqual(["bodega_orders","bodega_units","bodega_movements","bodega_audit_logs"]);
    expect(journal.committed.size).toBe(1);
    expect(mocks.registro).toEqual([]);
  });

  it("una garantía confirmada se recupera después de perder la red y no se vuelve a enviar", async () => {
    const previo = antesDeDespachar();
    const siguiente = cloneDb(previo);
    siguiente.warranties.push({ id: "w1", code: "GAR-1", unitId: "u1", productId: "", reason: "no enciende", status: "recibido", receivedAt: ahora, createdBy: "" });
    siguiente.warrantyEvents.push({ id: "we1", warrantyId: "w1", status: "recibido", createdBy: "", createdAt: ahora });
    const journal = receiptFixture();
    journal.disconnectAfterCommit();
    await expect(pushDb(previo, siguiente, journal)).rejects.toMatchObject({ key: "errors.saveFailed" });
    const receipt = readOperationReceipt(journal.storage, journal.key);
    expect(receipt?.status).toBe("pending");
    expect(journal.committed.size).toBe(1);
    const requests = mocks.rpc.mock.calls.length;
    journal.reconnect();
    await expect(pushDb(previo, siguiente, journal)).rejects.toMatchObject({ key: "errors.saveFailed" });
    expect(mocks.rpc).toHaveBeenCalledTimes(requests);
    await expect(recoverOperationReceipt(mocks.rpc, journal.actorId, journal.storage, journal.key))
      .resolves.toMatchObject({ operationId: receipt?.operationId, status: "confirmed" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("nexora_resolver_operacion", { p_actor: journal.actorId, p_operacion: receipt?.operationId });
    expect(journal.committed.size).toBe(1);
    expect(mocks.registro).toEqual([]);
  });

  it("la eliminación de una asignación conserva el mismo comprobante y no reenvía por tablas", async () => {
    const previo = antesDeDespachar();
    const siguiente = cloneDb(previo);
    siguiente.orderItemUnits = [];
    const journal = receiptFixture();
    await pushDb(previo, siguiente, journal);
    expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0]);
    expect(mocks.rpc.mock.calls[0][1].p_cambios.pasos).toEqual([
      expect.objectContaining({ op: "borrar", tabla: "bodega_order_item_units", ids: ["oiu1"] }),
    ]);
    expect(journal.committed.size).toBe(1);
    expect(mocks.registro).toEqual([]);
  });

  it("no crea comprobantes ni llamadas al servidor cuando no hay cambios", async () => {
    const db = antesDeDespachar();
    const journal = receiptFixture();
    await pushDb(db, cloneDb(db), journal);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(readOperationReceipt(journal.storage, journal.key)).toBeNull();
  });
});

describe("pullDb · caché selectiva de catálogos (4.4)", () => {
  const tables = {
    productTypes: "bodega_product_types", brands: "bodega_brands", products: "bodega_products",
    customers: "bodega_customers", tecnicos: "bodega_technicians",
  } as const;
  const version = (token = "a", count = 1) => ({ count, token: token.repeat(64) });
  const fingerprints = () => ({
    movements: version("b", 0), serialesPrevios: version("c", 0),
    productTypes: version(), brands: version(), products: version(),
    customers: version(), tecnicos: version(),
  });
  const fixture = () => {
    const reads: Record<string, number> = {};
    const rows: Record<string, unknown[]> = Object.fromEntries(Object.values(tables).map(table => [
      table, [{ id: table, name: "Original", created_at: ahora, updated_at: ahora }],
    ]));
    rows.bodega_products = [{ id: "p1", name: "Original", sku: "P1", created_at: ahora, updated_at: ahora,
      color_variants: [{ color: "Azul" }] }];
    mocks.from.mockImplementation((table: string) => {
      const query = {
        order: () => query, eq: () => query, abortSignal: () => query,
        range: async (start: number, end: number) => {
          reads[table] = (reads[table] ?? 0) + 1;
          return { data: (rows[table] ?? []).slice(start, end + 1), error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return { select: () => query };
    });
    mocks.rpc.mockResolvedValue({ data: fingerprints(), error: null });
    return { reads, rows };
  };
  const serve = (data: unknown) => mocks.rpc.mockResolvedValue({ data, error: null });

  it("evita cinco lecturas repetidas sin añadir solicitudes de huellas", async () => {
    const { reads } = fixture();
    const session = new AbortController();
    await pullDb(vi.fn(), session.signal);
    const result = await pullDb(undefined, session.signal);
    for (const table of Object.values(tables)) expect(reads[table]).toBe(1);
    for (const table of ["bodega_units", "bodega_orders", "bodega_warranties", "bodega_receptions"])
      expect(reads[table]).toBe(2);
    expect(result.products[0].name).toBe("Original");
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "nexora_history_fingerprints")).toHaveLength(4);
  });
  it("no comparte datos mutables entre el catálogo y las lecturas del dominio", async () => {
    fixture();
    const session = new AbortController();
    const first = await pullDb(undefined, session.signal);
    first.products[0].colorVariants![0].color = "Mutación local";
    const second = await pullDb(undefined, session.signal);
    expect(second.products[0].colorVariants![0].color).toBe("Azul");
    second.products[0].colorVariants![0].color = "Otra mutación";
    expect((await pullDb(undefined, session.signal)).products[0].colorVariants![0].color).toBe("Azul");
  });
  it("actualiza solamente el catálogo cuya versión cambió", async () => {
    const { reads, rows } = fixture();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    rows.bodega_products = [{ id: "p1", name: "Actualizado", sku: "P1" }];
    serve({ ...fingerprints(), products: version("d") });
    const result = await pullDb(undefined, session.signal);
    expect(result.products[0].name).toBe("Actualizado");
    expect(reads.bodega_products).toBe(2);
    expect(reads.bodega_brands).toBe(1);
  });
  it("descarta la caché cuando cambia la versión durante la lectura", async () => {
    const { reads, rows } = fixture();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    rows.bodega_products = [{ id: "p1", name: "Actualizado", sku: "P1" }];
    mocks.rpc.mockResolvedValueOnce({ data: fingerprints(), error: null })
      .mockResolvedValueOnce({ data: { ...fingerprints(), products: version("d") }, error: null });
    expect((await pullDb(undefined, session.signal)).products[0].name).toBe("Actualizado");
    expect(reads.bodega_products).toBe(2);
  });
  it("lee de nuevo si el servidor no tiene las nuevas huellas o devuelve una inválida", async () => {
    const { reads } = fixture();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    serve({ ...fingerprints(), products: { count: 1, token: "bad" } });
    await pullDb(undefined, session.signal);
    expect(reads.bodega_products).toBe(2);
    expect(reads.bodega_brands).toBe(1);
    serve({ movements: version("b", 0), serialesPrevios: version("c", 0) });
    await pullDb(undefined, session.signal);
    expect(reads.bodega_products).toBe(3);
    expect(reads.bodega_brands).toBe(2);
  });
  it("no conserva catálogos incompletos, con IDs repetidos o de tamaño excesivo", async () => {
    const { reads, rows } = fixture();
    rows.bodega_products = [{ id: "p1", name: "x".repeat(2 * 1024 * 1024) }];
    rows.bodega_brands = [{ id: "b1" }, { id: "b1" }];
    serve({ ...fingerprints(), brands: version("a", 2), customers: version("a", 2) });
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    await pullDb(undefined, session.signal);
    expect(reads.bodega_products).toBe(2);
    expect(reads.bodega_brands).toBe(2);
    expect(reads.bodega_customers).toBe(2);
    expect(reads.bodega_technicians).toBe(1);
  });
  it("no comparte caché al cerrar sesión ni entre sesiones simultáneas", async () => {
    const { reads } = fixture();
    const session = new AbortController();
    await pullDb(undefined, session.signal);
    await pullDb(undefined, new AbortController().signal);
    expect(reads.bodega_products).toBe(2);
    session.abort();
    await expect(pullDb(undefined, session.signal)).rejects.toThrow(/cancelada/);
    await pullDb(undefined, new AbortController().signal);
    expect(reads.bodega_products).toBe(3);
  });
  it("la ampliación de módulos diferidos conserva la caché del panel sin leer sus catálogos", async () => {
    const { reads } = fixture();
    const session = new AbortController();
    await pullDb(vi.fn(), session.signal, undefined, "panel");
    await pullDb(undefined, session.signal, undefined, "deferred");
    expect(reads.bodega_products).toBe(1);
    await pullDb(undefined, session.signal, undefined, "full");
    expect(reads.bodega_products).toBe(1);
    expect(reads.bodega_units).toBe(2);
  });
});

describe("pullDb · optimización de consultas (4.5)", () => {
  const id = (i: number) => "00000000-0000-4000-8000-" + i.toString(16).padStart(12, "0");
  type Row = Record<string, unknown> & { id: string };
  type Request = { table: string; fields: string; order: string[]; cursor?: string; start?: number; end?: number };
  const fixture = (tables: Record<string, Row[]> = {}, alter?: (req: Request, page: Row[]) => Row[]) => {
    const requests: Request[] = [];
    mocks.from.mockImplementation((table: string) => {
      const req: Request = { table, fields: "", order: [] };
      requests.push(req);
      const query = {
        select: (fields: string) => { req.fields = fields; return query; },
        order: (column: string, opts: { ascending: boolean }) => { req.order.push(column + ":" + opts.ascending); return query; },
        gt: (column: string, cursor: string) => { expect(column).toBe("id"); req.cursor = cursor; return query; },
        eq: () => query, abortSignal: () => query,
        range: async (start: number, end: number) => {
          req.start = start; req.end = end;
          let rows = (tables[table] ?? []).filter(row => !req.cursor || row.id > req.cursor);
          if (req.order[0] === "id:true") rows = [...rows].sort((a, b) => a.id < b.id ? -1 : 1);
          const page = rows.slice(start, end + 1);
          return { data: alter ? alter(req, page) : page, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return query;
    });
    return requests;
  };
  const rows = (count: number): Row[] => Array.from({length: count}, (_, i) => ({
    id: id(i + 1), serial: String(i + 1), received_at: ahora, created_at: ahora,
  }));

  it("recorre 2001 unidades por cursor UUID sin OFFSET ni pérdida de filas", async () => {
    const original = rows(2001);
    const requests = fixture({ bodega_units: original });
    const result = await pullDb();
    expect(result.units.map(u=>u.id)).toEqual(original.map(r=>r.id));
    expect(requests.filter(r=>r.table==="bodega_units").map(r=>[r.cursor, r.start, r.end]))
      .toEqual([[undefined,0,999],[id(1000),0,999],[id(2000),0,999]]);
  });

  it("termina correctamente ante un múltiplo exacto de 1000 sin duplicar filas", async () => {
    const original = rows(2000);
    const requests = fixture({ bodega_previous_serials: original });
    const result = await pullDb();
    expect(result.serialesPrevios.map(s=>s.id)).toEqual(original.map(r=>r.id));
    expect(requests.filter(r=>r.table==="bodega_previous_serials").map(r=>r.cursor))
      .toEqual([undefined,id(1000),id(2000)]);
  });

  it("una baja detrás del cursor no desplaza las filas todavía no descargadas", async () => {
    const original = rows(1500);
    const tables = { bodega_units: [...original] };
    const requests = fixture(tables, (req,page) => {
      if(req.table==="bodega_units" && !req.cursor) tables.bodega_units.shift();
      return page;
    });
    const result = await pullDb();
    // El borrado ya leído corresponde a Realtime; no perder la siguiente unidad por OFFSET.
    expect(result.units.map(u=>u.id)).toEqual(original.map(r=>r.id));
    expect(requests.filter(r=>r.table==="bodega_units")).toHaveLength(2);
  });

  it("rechaza una segunda página repetida y no publica carga incompleta", async () => {
    const source = rows(1500);
    const requests = fixture({ bodega_units: source }, (req,page) =>
      req.table==="bodega_units" && req.cursor ? source.slice(0,1000) : page);
    await expect(pullDb()).rejects.toThrow("Cursor de paginación inválido en bodega_units");
    expect(requests.filter(r=>r.table==="bodega_units")).toHaveLength(2);
    expect(requests.some(r=>r.table==="bodega_settings")).toBe(false);
  });

  it("no inicia la página siguiente después de cancelar la sesión", async () => {
    const session = new AbortController();
    const requests = fixture({ bodega_units: rows(1500) });
    mocks.rpc.mockResolvedValue({data:null,error:null});
    await expect(pullDb(p=>{ if(p.receivedRows>=1000) session.abort(); },session.signal))
      .rejects.toThrow("Descarga de inventario cancelada");
    expect(requests.filter(r=>r.table==="bodega_units")).toHaveLength(1);
  });

  it("mantiene fecha, microsegundos y desempates UUID en movimientos y asignaciones", async () => {
    const sample = [
      {id:id(1),created_at:"2026-09-21T12:00:00.000200+00:00"},
      {id:id(2),created_at:"2026-09-21T12:00:00.000100+00:00"},
      {id:id(3),created_at:"2026-09-21T07:00:00.000200-05:00"},
      {id:id(4),created_at:"2026-09-21T12:00:00.000300Z"},
    ];
    const requests = fixture({ bodega_movements:sample,bodega_order_item_units:sample,bodega_reception_items:sample,
      bodega_audit_logs:rows(600) });
    const result = await pullDb();
    expect(result.movements.map(m=>m.id)).toEqual([id(4),id(1),id(3),id(2)]);
    expect(result.orderItemUnits.map(u=>u.id)).toEqual([id(2),id(1),id(3),id(4)]);
    expect(result.receptionItems.map(u=>u.id)).toEqual([id(2),id(1),id(3),id(4)]);
    expect(result.auditLogs).toHaveLength(500);
    expect(requests.filter(r=>r.table==="bodega_audit_logs")).toMatchObject([{start:0,end:499,order:["created_at:false","id:true"]}]);
  });

  it("solicita columnas explícitas y mantiene campos de control físico, colores e historial", async () => {
    const requests = fixture();
    await pullDb();
    await consultarPerfilSesion(id(1));
    await pullSerialSnapshot("350000000000001");
    expect(requests.every(r=>r.fields && !r.fields.includes("*"))).toBe(true);
    const fields = (table:string) => requests.find(r=>r.table===table)!.fields.split(",");
    expect(fields("bodega_units")).toEqual(["id","product_id","serial","color","unit_condition","status","reception_id","location","notes","previous_serials","received_at","created_by","checked_at","checked_by"]);
    expect(fields("bodega_products")).toEqual(expect.arrayContaining(["image_url","technical_specs","color_variants","control_started_at","control_started_by"]));
    expect(fields("bodega_warranties")).toEqual(expect.arrayContaining(["replacement_unit_id","reembolso_monto","reembolso_pagado_at"]));
    expect(fields("bodega_previous_serials")).toEqual(expect.arrayContaining(["archivo_origen","hoja_origen","fila_origen","notas"]));
    expect(fields("bodega_settings")).toEqual(["company_name"]);
    const snapshot = requests.at(-1)!.fields;
    expect(snapshot).toContain("assignments:bodega_order_item_units!bodega_order_item_units_unit_id_fkey(");
    expect(snapshot).toContain("order:bodega_orders!bodega_order_items_order_id_fkey(");
    expect(snapshot).toContain("product:bodega_products!bodega_units_product_id_fkey(");
    expect(snapshot).not.toContain("device_email");
  });

  it("comienza consultas independientes sin esperar las huellas y mantiene las dependientes bloqueadas", async () => {
    const requests = fixture();
    let release!: (v: {data:unknown,error:null})=>void;
    const pending = new Promise<{data:unknown,error:null}>(resolve=>{release=resolve;});
    const versions = {movements:{count:0,token:"a".repeat(64)},serialesPrevios:{count:0,token:"b".repeat(64)}};
    mocks.rpc.mockResolvedValue({data:versions,error:null}).mockImplementationOnce(()=>pending);
    const session = new AbortController();
    const loading = pullDb(undefined,session.signal);
    expect(requests.some(r=>r.table==="bodega_units")).toBe(true);
    expect(requests.some(r=>r.table==="bodega_orders")).toBe(true);
    expect(requests.some(r=>r.table==="bodega_movements")).toBe(false);
    expect(requests.some(r=>r.table==="bodega_products")).toBe(false);
    release({data:versions,error:null});
    await loading;
    expect(requests.some(r=>r.table==="bodega_movements")).toBe(true);
    expect(mocks.rpc.mock.calls.filter(([name])=>name==="nexora_history_fingerprints")).toHaveLength(2);
  });
});
