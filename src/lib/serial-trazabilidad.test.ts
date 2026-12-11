import { describe, expect, it } from "vitest";
import { clasificarMovimientoSerial, clasificarEventoGarantiaSerial, getUnitTimeline } from "./selectors";
import type { Db } from "./types";

describe("trazabilidad de seriales", () => {
  it("distingue el regreso a bodega de una entrada genérica de garantía previa", () => {
    expect(clasificarMovimientoSerial({ type: "entrada", referenceType: "garantia", notes: "Garantía previa: serial recibido y disponible en bodega desde Recibidos" })).toBe("devuelto_bodega");
    const event = { status: "devuelto" as const, notes: "Inspección física apta para reventa: Devolucion de cliente. Devolución a bodega: serial disponible en bodega para venta." };
    expect(clasificarEventoGarantiaSerial(event, "recibido", true)).toBe("inspeccion_aprobada");
    expect(clasificarEventoGarantiaSerial(event, "recibido")).toBe("devuelto_bodega");
  });
  it("no confunde un cierre con disponibilidad para venta", () => {
    expect(clasificarMovimientoSerial({ type: "entrada", referenceType: "garantia", notes: "queda en revisión, NO disponible en Bodega 6A" })).toBe("pendiente_inspeccion");
    expect(clasificarEventoGarantiaSerial({ status: "devuelto", notes: "Serial original queda defectuoso en bodega" }, "recibido")).toBe("garantia_cerrada");
    expect(clasificarEventoGarantiaSerial({ status: "devuelto", notes: "Motivo actualizado: Pantalla" }, "devuelto")).toBe("garantia_motivo_actualizado");
    expect(clasificarMovimientoSerial({ type: "devolucion", referenceType: "garantia", notes: "Garantía: serial entregado al cliente tras diagnóstico reparado" })).toBe("garantia_entregada");
  });
  it("distingue recepción, asignación, despacho y retiro", () => {
    expect(clasificarMovimientoSerial({ type: "entrada", referenceType: "recepcion" })).toBe("ingresado_bodega");
    expect(clasificarMovimientoSerial({ type: "ajuste", referenceType: "pedido", notes: "Serial asignado al pedido PED-1 (pendiente de despacho)" })).toBe("asignado_pedido");
    expect(clasificarMovimientoSerial({ type: "salida", referenceType: "pedido" })).toBe("despachado_cliente");
    expect(clasificarMovimientoSerial({ type: "devolucion", referenceType: "pedido" })).toBe("retirado_pedido");
    expect(clasificarEventoGarantiaSerial({ status: "en_servicio_tecnico", notes: "Enviado a Taller" }, "recibido")).toBe("enviado_servicio");
    expect(clasificarEventoGarantiaSerial({ status: "reenvio_pendiente", notes: "reparado" }, "en_servicio_tecnico")).toBe("diagnostico_registrado");
  });
  it("conserva los cuatro eventos originales y sus fechas, con categorías específicas", () => {
    const fecha = "2026-12-02T19:40:21.465Z";
    const db = {
      units: [{ id: "u1", serial: "000000000000001" }],
      users: [], receptions: [], orders: [],
      warranties: [{ id: "w1", unitId: "u1", status: "devuelto", code: "GAR-TEST", receivedAt: "2026-11-07T22:35:31Z" }],
      movements: [{ id: "m1", unitId: "u1", referenceId: "w1", referenceType: "garantia", type: "entrada", notes: "Garantía previa: serial recibido y disponible en bodega desde Recibidos", createdAt: fecha }],
      warrantyEvents: [
        { id: "e1", warrantyId: "w1", status: "recibido", notes: "No reporta falla el cliente", createdAt: "2026-11-07T22:35:31Z" },
        { id: "e2", warrantyId: "w1", status: "recibido", notes: "Motivo actualizado: Pantalla", createdAt: "2026-11-08T16:19:29Z" },
        { id: "e3", warrantyId: "w1", status: "devuelto", notes: "Inspección física apta para reventa: Devolucion de cliente. Devolución a bodega: serial disponible en bodega para venta.", createdAt: fecha },
      ],
    } as unknown as Db;
    const rows = getUnitTimeline(db, "u1");
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => row.tipo)).toEqual(["garantia_recibida", "garantia_motivo_actualizado", "devuelto_bodega", "inspeccion_aprobada"]);
    expect(rows[2]?.fecha).toBe(fecha);
    expect(rows[2]?.enlace?.codigo).toBe("GAR-TEST");
  });
});
