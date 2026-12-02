import { describe, expect, it } from "vitest";

import { emptyDb } from "../db";
import type { Actor, Db, Unit, Warranty } from "../types";
import {
  actualizarMotivoGarantia,
  deshacerEstadoGarantia,
  devolverGarantia,
  enviarATecnico,
  entregarGarantia,
  createWarrantyFallaInventario,
  createWarrantyByImei,
  createWarrantyPrevia,
  devolverGarantiasABodega,
  estadoAnteriorGarantia,
  garantiaTieneCliente,
  registrarDiagnostico,
  registrarPagoReembolso,
  clasificarUnidadDevuelta,
} from "./warranties";

const admin: Actor = { id: "u1", email: "a@x.com", fullName: "Admin", role: "admin" };
const now = new Date().toISOString();

const unidad = (overrides: Partial<Unit> = {}): Unit => ({
  id: "un1", productId: "p1", serial: "354198263141008", condition: "seminuevo",
  status: "en_reparacion", receivedAt: now, createdBy: "u1", ...overrides,
});

const garantia = (overrides: Partial<Warranty> = {}): Warranty => ({
  id: "w1", code: "GAR-1", reason: "no enciende", status: "reenvio_pendiente",
  receivedAt: now, createdBy: "u1", resolucion: "reparado", unitId: "un1", ...overrides,
});

const dbCon = (warrantyOverrides: Partial<Warranty> = {}, unitOverrides: Partial<Unit> = {}): Db => {
  const db = emptyDb();
  db.units = [unidad(unitOverrides)];
  db.warranties = [garantia(warrantyOverrides)];
  return db;
};

describe("createWarrantyByImei · vínculo comercial de pedidos despachados", () => {
  it("reconoce un pedido preparado como venta física y conserva cliente y pedido en la garantía", () => {
    const db = emptyDb();
    db.units = [unidad({ status: "vendido" })];
    db.customers = [{
      id: "c1", name: "Migue Santa Marta", phone: "", email: "", document: "",
      createdAt: now,
    }];
    db.orders = [{
      id: "o1", code: "PED-261109-005", customerId: "c1", status: "preparado",
      orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
    }];
    db.orderItems = [{
      id: "oi1", orderId: "o1", productId: "p1", quantity: 1,
    }];
    db.orderItemUnits = [{ id: "oiu1", orderItemId: "oi1", unitId: "un1", createdAt: now }];

    const warranty = createWarrantyByImei(db, admin, {
      imei: "354198263141008", observacion: "No enciende",
    });

    expect(warranty.orderId).toBe("o1");
    expect(warranty.customerId).toBe("c1");
    expect(db.units[0]?.status).toBe("en_reparacion");
  });

  it("no deja que una asignación histórica cancelada oculte el pedido preparado", () => {
    const db = emptyDb();
    db.units = [unidad({ status: "vendido" })];
    db.orders = [
      {
        id: "o-cancelado", code: "PED-ANTERIOR", customerId: "c-old", status: "cancelado",
        orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
      },
      {
        id: "o-preparado", code: "PED-ACTUAL", customerId: "c1", status: "preparado",
        orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
      },
    ];
    db.orderItems = [
      { id: "oi-old", orderId: "o-cancelado", productId: "p1", quantity: 1 },
      { id: "oi-current", orderId: "o-preparado", productId: "p1", quantity: 1 },
    ];
    db.orderItemUnits = [
      { id: "oiu-old", orderItemId: "oi-old", unitId: "un1", createdAt: now },
      { id: "oiu-current", orderItemId: "oi-current", unitId: "un1", createdAt: now },
    ];

    const warranty = createWarrantyByImei(db, admin, {
      imei: "354198263141008", observacion: "No carga",
    });

    expect(warranty.orderId).toBe("o-preparado");
    expect(warranty.customerId).toBe("c1");
  });

  it("sigue reconociendo pedidos facturados en estado despachado", () => {
    const db = emptyDb();
    db.units = [unidad({ status: "vendido" })];
    db.orders = [{
      id: "o1", code: "PED-2", customerId: "c1", status: "despachado",
      orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
    }];
    db.orderItems = [{
      id: "oi1", orderId: "o1", productId: "p1", quantity: 1,
    }];
    db.orderItemUnits = [{ id: "oiu1", orderItemId: "oi1", unitId: "un1", createdAt: now }];

    const warranty = createWarrantyByImei(db, admin, {
      imei: "354198263141008", observacion: "No carga",
    });

    expect(warranty.orderId).toBe("o1");
    expect(warranty.customerId).toBe("c1");
  });
});

describe("createWarrantyFallaInventario · recepción de unidades propias", () => {
  it("recibe una unidad disponible en bodega para enviarla a servicio técnico", () => {
    const db = emptyDb();
    db.units = [unidad({ status: "en_bodega" })];
    const resultados = createWarrantyFallaInventario(db, admin, {
      items: [{ imei: "354198263141008", observacion: "No carga" }],
    });
    expect(resultados).toHaveLength(1);
    expect(resultados[0]?.ok).toBe(true);
    expect(db.warranties[0]?.status).toBe("recibido");
    expect(db.units[0]?.status).toBe("en_reparacion");
  });

  it("rechaza una unidad que sigue en bodega pero ya está asignada a un pedido preparado", () => {
    const db = emptyDb();
    db.units = [unidad({ status: "en_bodega" })];
    db.orders = [{
      id: "o1", code: "PED-1", customerId: "c1", status: "preparado",
      orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
    }];
    db.orderItems = [{
      id: "oi1", orderId: "o1", productId: "p1", quantity: 1,
    }];
    db.orderItemUnits = [{ id: "oiu1", orderItemId: "oi1", unitId: "un1", createdAt: now }];

    const resultados = createWarrantyFallaInventario(db, admin, {
      items: [{ imei: "354198263141008", observacion: "No carga" }],
    });

    expect(resultados[0]?.ok).toBe(false);
    expect(db.warranties).toHaveLength(0);
    expect(db.units[0]?.status).toBe("en_bodega");
  });

  it("libera la validación cuando el pedido que tenía el serial fue cancelado", () => {
    const db = emptyDb();
    db.units = [unidad({ status: "en_bodega" })];
    db.orders = [{
      id: "o1", code: "PED-1", customerId: "c1", status: "cancelado",
      orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
    }];
    db.orderItems = [{
      id: "oi1", orderId: "o1", productId: "p1", quantity: 1,
    }];
    db.orderItemUnits = [{ id: "oiu1", orderItemId: "oi1", unitId: "un1", createdAt: now }];

    const resultados = createWarrantyFallaInventario(db, admin, {
      items: [{ imei: "354198263141008", observacion: "No carga" }],
    });

    expect(resultados[0]?.ok).toBe(true);
    expect(db.units[0]?.status).toBe("en_reparacion");
  });

  it("permite procesar por lote y reporta los seriales que no están disponibles", () => {
    const db = emptyDb();
    db.units = [
      unidad({ id: "un1", serial: "SERIAL-BODEGA", status: "en_bodega" }),
      unidad({ id: "un2", serial: "SERIAL-VENDIDO", status: "vendido" }),
    ];
    const resultados = createWarrantyFallaInventario(db, admin, {
      items: [
        { imei: "SERIAL-BODEGA", observacion: "No enciende" },
        { imei: "SERIAL-VENDIDO", observacion: "No enciende" },
      ],
    });
    expect(resultados.map((resultado) => resultado.ok)).toEqual([true, false]);
    expect(db.warranties).toHaveLength(1);
    expect(db.units.find((item) => item.id === "un1")?.status).toBe("en_reparacion");
    expect(db.units.find((item) => item.id === "un2")?.status).toBe("vendido");
  });
});

describe("entregarGarantia · resolución reparado", () => {
  it("con cliente (una venta real): el equipo queda como entregado al cliente, como siempre", () => {
    const db = dbCon({ customerId: "c1" });
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.units[0].status).toBe("entregado_garantia");
  });

  it("con pedido pero sin customerId explícito: también cuenta como venta real", () => {
    const db = dbCon({ orderId: "o1" });
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.units[0].status).toBe("entregado_garantia");
  });

  it('sin cliente ni pedido ("falla en inventario"): el equipo vuelve a bodega, no queda "entregado"', () => {
    const db = dbCon({}); // sin customerId ni orderId
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.units[0].status).toBe("en_bodega");
  });

  it("sin cliente ni pedido: la falla de inventario se cierra al quedar disponible en bodega", () => {
    const db = dbCon({});
    const resultado = entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(resultado.status).toBe("devuelto");
    expect(resultado.resolvedAt).toBeTruthy();
    expect(db.warrantyEvents[db.warrantyEvents.length - 1]?.notes).toContain("disponible en bodega");
  });

  it("sin cliente ni pedido: el movimiento registrado dice explícitamente que no hay cliente", () => {
    const db = dbCon({});
    entregarGarantia(db, admin, { warrantyId: "w1" });
    const movimiento = db.movements.find((m) => m.unitId === "un1");
    expect(movimiento?.notes).toContain("sin cliente");
  });
});

describe("entregarGarantia · con cliente, pero se decide no devolverlo (devolverABodega)", () => {
  it("con cliente y devolverABodega: true, el equipo vuelve a bodega en vez de entregarse", () => {
    const db = dbCon({ customerId: "c1" });
    entregarGarantia(db, admin, { warrantyId: "w1", devolverABodega: true });
    expect(db.units[0].status).toBe("en_bodega");
  });

  it("con cliente y devolverABodega: false (o sin mandarlo), se entrega como siempre", () => {
    const db = dbCon({ customerId: "c1" });
    entregarGarantia(db, admin, { warrantyId: "w1", devolverABodega: false });
    expect(db.units[0].status).toBe("entregado_garantia");
  });

  it("el movimiento deja claro que se decidió no devolverlo, no que no había cliente", () => {
    const db = dbCon({ customerId: "c1" });
    entregarGarantia(db, admin, { warrantyId: "w1", devolverABodega: true });
    const movimiento = db.movements.find((m) => m.unitId === "un1");
    expect(movimiento?.notes).toContain("Se decide no devolverlo");
  });

  it("devolverABodega no afecta la resolución \"cambio\": el original se libera igual que siempre", () => {
    const db = dbCon({ customerId: "c1", resolucion: "cambio", productId: "p1" }, { status: "en_servicio_tecnico" as never });
    db.units.push({
      id: "un2", productId: "p1", serial: "999", condition: "nuevo", status: "en_bodega",
      receivedAt: now, createdBy: "u1",
    });
    entregarGarantia(db, admin, { warrantyId: "w1", replacementUnitId: "un2", devolverABodega: true });
    // Sin inspección del original, queda en revisión aunque el cliente reciba reemplazo.
    expect(db.units.find((u) => u.id === "un1")?.status).toBe("en_reparacion");
  });
});

describe("registrarDiagnostico · resolución cambio pide el serial de reemplazo", () => {
  const reemplazo = (overrides: Partial<Unit> = {}): Unit => ({
    id: "un2", productId: "p1", serial: "999", condition: "nuevo", status: "en_bodega",
    receivedAt: now, createdBy: "u1", ...overrides,
  });

  it("sin serial de reemplazo, el diagnóstico de cambio se rechaza y el caso no cambia", () => {
    const db = dbCon({ productId: "p1", customerId: "c1", status: "en_servicio_tecnico" });
    expect(() =>
      registrarDiagnostico(db, admin, { warrantyId: "w1", diagnostico: "placa dañada", resolucion: "cambio" }),
    ).toThrow();
    expect(db.warranties[0].status).toBe("en_servicio_tecnico");
  });

  it("guarda el serial elegido y la entrega lo usa sin volver a pedirlo", () => {
    const db = dbCon({ productId: "p1", customerId: "c1", status: "en_servicio_tecnico" });
    db.units.push(reemplazo());
    registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "placa dañada", resolucion: "cambio", replacementUnitId: "un2",
    });
    expect(db.warranties[0].replacementUnitId).toBe("un2");
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.units.find((u) => u.id === "un2")?.status).toBe("entregado_garantia");
    expect(db.units.find((u) => u.id === "un1")?.status).toBe("en_reparacion");
  });

  it("garantía previa sin referencia del catálogo no permite cambiar a ciegas", () => {
    const db = dbCon({ unitId: undefined, productId: undefined, imeiManual: "123", clienteManual: "Cliente previo", status: "en_servicio_tecnico" });
    db.units = [reemplazo()];
    expect(() => registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "no enciende", resolucion: "cambio", replacementUnitId: "un2",
    })).toThrow();
    expect(db.warranties[0].status).toBe("en_servicio_tecnico");
  });

  it("garantía previa con referencia conocida exige el mismo producto como reemplazo", () => {
    const db = dbCon({
      unitId: undefined,
      productId: undefined,
      imeiManual: "123",
      referenciaManual: "iPhone 13",
      clienteManual: "Cliente previo",
      status: "en_servicio_tecnico",
    });
    db.products = [{
      id: "p1", sku: "IPH13", name: "iPhone 13", minStock: 0,
      isActive: true, createdAt: now, updatedAt: now,
    }];
    db.units = [reemplazo({ productId: "p2" })];
    expect(() => registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "no enciende", resolucion: "cambio", replacementUnitId: "un2",
    })).toThrow();
    expect(db.warranties[0]?.status).toBe("en_servicio_tecnico");
  });

  it("caso previo que ya quedó en reenvío sin serial: se puede entregar eligiéndolo al entregar", () => {
    const db = dbCon({ unitId: undefined, productId: "p1", imeiManual: "123", referenciaManual: "iPhone 13", clienteManual: "Cliente previo", resolucion: "cambio" });
    db.units = [reemplazo()];
    entregarGarantia(db, admin, { warrantyId: "w1", replacementUnitId: "un2", originalAptoReventa: true, observacionInspeccion: "Equipo inspeccionado y apto para venta." });
    expect(db.warranties[0].status).toBe("entregado");
  });

  it("con producto conocido, rechaza un reemplazo de otro producto", () => {
    const db = dbCon({ productId: "p1", customerId: "c1", status: "en_servicio_tecnico" });
    db.units.push(reemplazo({ productId: "p2" }));
    expect(() =>
      registrarDiagnostico(db, admin, {
        warrantyId: "w1", diagnostico: "x", resolucion: "cambio", replacementUnitId: "un2",
      }),
    ).toThrow();
  });

  it("no permite reservar el mismo serial de reemplazo en dos garantías abiertas", () => {
    const db = dbCon({ productId: "p1", customerId: "c1", status: "en_servicio_tecnico" });
    db.units.push(reemplazo());
    db.warranties.push(garantia({
      id: "w2",
      code: "GAR-2",
      unitId: "un-other",
      productId: "p1",
      customerId: "c2",
      status: "reenvio_pendiente",
      replacementUnitId: "un2",
    }));
    expect(() => registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "pantalla rota", resolucion: "cambio", replacementUnitId: "un2",
    })).toThrow();
  });
});

describe("entregarGarantia · garantía previa (cliente escrito a mano) no es falla de inventario", () => {
  it("garantiaTieneCliente: cliente registrado, pedido o cliente manual cuentan; vacío no", () => {
    expect(garantiaTieneCliente({ customerId: "c1" })).toBe(true);
    expect(garantiaTieneCliente({ orderId: "o1" })).toBe(true);
    expect(garantiaTieneCliente({ clienteManual: "Camilo Tamayo" })).toBe(true);
    expect(garantiaTieneCliente({ clienteManual: "   " })).toBe(false);
    expect(garantiaTieneCliente({})).toBe(false);
  });

  it("una previa reparada se entrega al cliente (no se registra como devuelta a bodega)", () => {
    const db = dbCon({
      unitId: undefined, productId: undefined, customerId: undefined, orderId: undefined,
      imeiManual: "352130211328637", clienteManual: "Camilo Tamayo",
      resolucion: "reparado",
    });
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.warranties[0].status).toBe("entregado");
    const evento = db.warrantyEvents[db.warrantyEvents.length - 1];
    expect(evento?.notes).toContain("Garantía entregada al cliente");
    expect(evento?.notes).toContain("352130211328637");
  });

  it("una falla de inventario (con unidad, sin cliente de ningún tipo) sí vuelve a bodega", () => {
    const db = dbCon({ customerId: undefined, orderId: undefined, clienteManual: undefined, resolucion: "reparado" });
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.units.find((u) => u.id === "un1")?.status).toBe("en_bodega");
    expect(db.warranties[0].status).toBe("devuelto");
    expect(db.warrantyEvents[db.warrantyEvents.length - 1]?.notes).toContain("disponible en bodega");
  });
});

describe("entregarGarantia · cambio de equipo: el original entra a bodega y el reemplazo sale", () => {
  it("el original queda en bodega (vendible), sin pedido y con movimiento de entrada; el reemplazo sale", () => {
    const db = dbCon({ productId: "p1", resolucion: "cambio", customerId: "c1", orderId: "o1" });
    db.units.push({
      id: "un2", productId: "p1", serial: "999", condition: "nuevo", status: "en_bodega",
      receivedAt: now, createdBy: "u1",
    });
    db.orderItemUnits.push({ id: "x1", orderItemId: "i1", unitId: "un1", createdAt: now });

    entregarGarantia(db, admin, { warrantyId: "w1", replacementUnitId: "un2", originalAptoReventa: true, observacionInspeccion: "Equipo inspeccionado y apto para venta." });

    expect(db.units.find((u) => u.id === "un2")?.status).toBe("entregado_garantia");
    expect(db.units.find((u) => u.id === "un1")?.status).toBe("en_bodega");
    expect(db.orderItemUnits.some((row) => row.unitId === "un1")).toBe(false);
    const entrada = db.movements.find((m) => m.unitId === "un1" && m.type === "entrada");
    expect(entrada?.notes).toContain("bodega");
    const cierre = db.warrantyEvents[db.warrantyEvents.length - 1]?.notes ?? "";
    expect(cierre).toContain("354198263141008");
    expect(cierre).toContain("999");
    expect(cierre).toContain("disponible en bodega");
    expect(cierre).toContain("entregado al cliente");
  });
});

describe("entregarGarantia · cambio en una garantía previa: el equipo original queda disponible", () => {
  const dbPrevia = () => {
    const db = dbCon({
      unitId: undefined, productId: "p9", imeiManual: "356528187284484", referenciaManual: "iPhone 13",
      resolucion: "cambio", clienteManual: "Ana",
    });
    db.products = [{
      id: "p9", sku: "IPH13", name: "iPhone 13", minStock: 0,
      isActive: true, createdAt: now, updatedAt: now,
    }];
    db.units = [
      { id: "un2", productId: "p9", serial: "353669753132930", condition: "nuevo", status: "en_bodega", receivedAt: now, createdBy: "u1" },
    ];
    return db;
  };

  it("da de alta el serial del cliente como unidad disponible, con el producto del reemplazo", () => {
    const db = dbPrevia();
    entregarGarantia(db, admin, { warrantyId: "w1", replacementUnitId: "un2", originalAptoReventa: true, observacionInspeccion: "Equipo inspeccionado y apto para venta." });
    const original = db.units.find((u) => u.serial === "356528187284484");
    expect(original?.status).toBe("en_bodega");
    expect(original?.productId).toBe("p9");
    expect(original?.condition).toBe("seminuevo");
    expect(db.units.find((u) => u.id === "un2")?.status).toBe("entregado_garantia");
    const entrada = db.movements.find((m) => m.unitId === original?.id && m.type === "entrada");
    expect(entrada?.notes).toContain("bodega");
  });

  it("si el serial ya existía como liberado, lo reutiliza en vez de duplicarlo", () => {
    const db = dbPrevia();
    db.units.push({ id: "un3", productId: "p9", serial: "356528187284484", condition: "nuevo", status: "liberado", receivedAt: now, createdBy: "u1" });
    entregarGarantia(db, admin, { warrantyId: "w1", replacementUnitId: "un2", originalAptoReventa: true, observacionInspeccion: "Equipo inspeccionado y apto para venta." });
    expect(db.units.filter((u) => u.serial === "356528187284484")).toHaveLength(1);
    expect(db.units.find((u) => u.id === "un3")?.status).toBe("en_bodega");
  });

  it("si el serial ya está activo en el inventario, no lo duplica ni bloquea la entrega", () => {
    const db = dbPrevia();
    db.units.push({ id: "un4", productId: "p9", serial: "356528187284484", condition: "nuevo", status: "en_bodega", receivedAt: now, createdBy: "u1" });
    expect(() => entregarGarantia(db, admin, { warrantyId: "w1", replacementUnitId: "un2" })).toThrow();
    expect(db.warranties[0].status).toBe("reenvio_pendiente");
    expect(db.units.find((u) => u.id === "un2")?.status).toBe("en_bodega");
    expect(db.units.filter((u) => u.serial === "356528187284484")).toHaveLength(1);
  });
});

describe("devolverGarantiasABodega · cierre por lote desde Recibidos", () => {
  const historicaRecibida = () => {
    const db = dbCon({ status: "recibido", productId: "p1", orderId: "o1", customerId: "c1", resolucion: undefined }, { status: "vendido", condition: "nuevo" });
    db.orders.push({ id: "o1", code: "PED-1", customerId: "c1", status: "despachado", orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now });
    db.orderItems.push({ id: "i1", orderId: "o1", productId: "p1", quantity: 1 });
    db.orderItemUnits.push({ id: "link", orderItemId: "i1", unitId: "un1", createdAt: now });
    db.movements.push({ id: "recibo", unitId: "un1", productId: "p1", type: "garantia", quantity: 1, referenceType: "garantia", referenceId: "w1", createdAt: now, createdBy: "u1" });
    return db;
  };
  const inspeccion = { warrantyIds: ["w1"], inspeccionAptaVenta: true, observacionInspeccion: "Equipo devuelto y revisado físicamente." };
  it("admite un vendido histórico cuya última entrada corresponde a la garantía recibida", () => {
    const db = historicaRecibida();
    expect(devolverGarantiasABodega(db, admin, inspeccion)).toBe(1);
    expect(db.units[0].status).toBe("en_bodega");
    expect(db.units[0].condition).toBe("seminuevo");
    expect(db.orderItemUnits).toHaveLength(0);
    expect(db.warranties[0].orderId).toBe("o1");
    expect(db.warranties[0].status).toBe("devuelto");
    expect(db.movements.filter(m => m.type === "devolucion")).toHaveLength(1);
  });
  it.each(["sin recepción", "pedido activo", "salida posterior", "otra garantía"] as const)("bloquea el caso %s sin alterar existencias", (caso) => {
    const db = historicaRecibida();
    if (caso === "sin recepción") db.movements = [];
    if (caso === "pedido activo") db.orders[0].status = "en_preparacion";
    if (caso === "salida posterior") db.movements.push({ ...db.movements[0], id: "salida", type: "salida", referenceType: "pedido", referenceId: "o1", createdAt: new Date(Date.parse(now) + 1000).toISOString() });
    if (caso === "otra garantía") db.warranties.push(garantia({ id: "w2", status: "recibido" }));
    expect(() => devolverGarantiasABodega(db, admin, inspeccion)).toThrow(/GAR-1/);
    expect(db.units[0].status).toBe("vendido");
    expect(db.warranties[0].status).toBe("recibido");
    expect(db.orderItemUnits).toHaveLength(1);
  });
  it("conserva la inspección física obligatoria para los casos históricos", () => {
    const db = historicaRecibida();
    expect(() => devolverGarantiasABodega(db, admin, { ...inspeccion, inspeccionAptaVenta: false })).toThrow();
    expect(db.units[0].status).toBe("vendido");
  });

  it("devuelve garantías de cliente y de inventario a bodega como disponibles", () => {
    const db = emptyDb();
    db.units = [
      unidad({ id: "un1", serial: "SERIAL-CLIENTE", status: "en_reparacion" }),
      unidad({ id: "un2", serial: "SERIAL-INVENTARIO", status: "en_reparacion" }),
    ];
    db.warranties = [
      garantia({ id: "w1", code: "GAR-1", unitId: "un1", productId: "p1", customerId: "c1", status: "recibido", resolucion: undefined }),
      garantia({ id: "w2", code: "GAR-2", unitId: "un2", productId: "p1", status: "recibido", resolucion: undefined }),
    ];
    const count = devolverGarantiasABodega(db, admin, { warrantyIds: ["w1", "w2"], inspeccionAptaVenta: true, observacionInspeccion: "Ambos equipos revisados y en buen estado." });
    expect(count).toBe(2);
    expect(db.units.map((unit) => unit.status)).toEqual(["en_bodega", "en_bodega"]);
    expect(db.warranties.map((warranty) => warranty.status)).toEqual(["devuelto", "devuelto"]);
    expect(db.warrantyEvents.every((event) => event.notes?.includes("disponible en bodega para venta"))).toBe(true);
  });

  it("da de alta y vincula el serial de una garantía previa al devolverla directamente a bodega", () => {
    const db = emptyDb();
    db.products = [{
      id: "p1", sku: "IPH13", name: "iPhone 13", minStock: 0,
      isActive: true, createdAt: now, updatedAt: now,
    }];
    db.warranties = [garantia({
      id: "w1", code: "GAR-1", unitId: undefined, productId: undefined, imeiManual: "PREVIA-123",
      referenciaManual: "iPhone 13", clienteManual: "Cliente previo", status: "recibido", resolucion: undefined,
    })];
    devolverGarantiasABodega(db, admin, { warrantyIds: ["w1"], inspeccionAptaVenta: true, observacionInspeccion: "Equipo físicamente verificado, funciones correctas." });
    const unit = db.units.find((item) => item.serial === "PREVIA-123");
    expect(unit?.status).toBe("en_bodega");
    expect(db.warranties[0]?.unitId).toBe(unit?.id);
    expect(db.warranties[0]?.productId).toBe("p1");
    expect(db.warranties[0]?.status).toBe("devuelto");
  });

  it("valida todo el lote antes de mover seriales", () => {
    const db = emptyDb();
    db.units = [unidad({ id: "un1", status: "en_reparacion" })];
    db.warranties = [
      garantia({ id: "w1", unitId: "un1", status: "recibido" }),
      garantia({ id: "w2", unitId: undefined, imeiManual: "PREVIA-2", referenciaManual: "Modelo que no existe", clienteManual: "Cliente", status: "recibido" }),
    ];
    expect(() => devolverGarantiasABodega(db, admin, { warrantyIds: ["w1", "w2"], inspeccionAptaVenta: true, observacionInspeccion: "Ambos equipos revisados y en buen estado." })).toThrow();
    expect(db.units[0]?.status).toBe("en_reparacion");
    expect(db.warranties[0]?.status).toBe("recibido");
  });
});

describe("createWarrantyPrevia · referencia del catálogo", () => {
  const input = { imeiManual: "PREVIA-123", referenciaManual: "iPhone 13", clienteManual: "Cliente previo", observacion: "No carga" };
  const conProducto = () => {
    const db = emptyDb();
    db.products = [{
      id: "p1", sku: "IPH13", name: "iPhone 13", minStock: 0,
      isActive: true, createdAt: now, updatedAt: now,
    }];
    return db;
  };

  it("rechaza una referencia que no existe en el catálogo", () => {
    const db = conProducto();
    expect(() => createWarrantyPrevia(db, admin, { ...input, referenciaManual: "Modelo desconocido" })).toThrow();
    expect(db.warranties).toHaveLength(0);
  });

  it("guarda el nombre canónico del catálogo aunque se escriba con otro uso de mayúsculas", () => {
    const db = conProducto();
    const warranty = createWarrantyPrevia(db, admin, { ...input, referenciaManual: "iphone 13" });
    expect(warranty.referenciaManual).toBe("iPhone 13");
    expect(warranty.productId).toBe("p1");
  });
});

describe("devolverGarantia · devolución directa a bodega desde el flujo habitual", () => {
  const motivo = "Devolución por garantía; equipo recibido nuevamente en bodega";

  const dbConPedido = (status: Warranty["status"]) => {
    const db = dbCon({ status, customerId: "c1", orderId: "o1" }, { status: "en_reparacion" });
    db.orders.push({
      id: "o1", code: "PED-261004-006", customerId: "c1", status: "despachado", orderDate: now, createdBy: "u1", createdAt: now, updatedAt: now,
    });
    db.orderItems.push({ id: "i1", orderId: "o1", productId: "p1", quantity: 1 });
    db.orderItemUnits.push({ id: "x1", orderItemId: "i1", unitId: "un1", createdAt: now });
    return db;
  };

  it.each(["recibido", "en_servicio_tecnico", "reenvio_pendiente"] as const)(
    "desde %s: con el mismo botón queda disponible en bodega y sale del pedido",
    (status) => {
      const db = dbConPedido(status);
      devolverGarantia(db, admin, { warrantyId: "w1", motivo });

      expect(db.units[0].status).toBe("en_bodega");
      expect(db.units[0].condition).toBe("seminuevo");
      expect(db.orderItemUnits.some((row) => row.unitId === "un1")).toBe(false);
      const mov = db.movements.find((m) => m.unitId === "un1" && m.type === "devolucion");
      expect(mov?.notes).toContain("PED-261004-006");
      expect(mov?.notes).toContain("disponible en Bodega 6A");
      expect(db.warrantyEvents[db.warrantyEvents.length - 1]?.notes).toContain("disponible en Bodega 6A");
      expect(db.auditLogs.some((l) => l.entity === "order" && l.details?.includes("retirado del pedido"))).toBe(true);
      expect(db.warranties[0].status).toBe("devuelto");
    },
  );

  it("sin pedido: igualmente vuelve a bodega como disponible y deja movimiento", () => {
    const db = dbCon({ status: "en_servicio_tecnico" }, { status: "en_reparacion" });
    devolverGarantia(db, admin, { warrantyId: "w1", motivo });

    expect(db.units[0].status).toBe("en_bodega");
    expect(db.movements.find((m) => m.unitId === "un1" && m.type === "devolucion")?.notes).toContain("disponible en Bodega 6A");
    expect(db.auditLogs.some((l) => l.entity === "order")).toBe(false);
  });

  it("no exige seleccionar un destino adicional para confirmar la devolución", () => {
    const db = dbCon({ status: "en_servicio_tecnico" }, { status: "en_reparacion" });
    expect(() => devolverGarantia(db, admin, { warrantyId: "w1", motivo: "" })).not.toThrow();
    expect(db.units[0].status).toBe("en_bodega");
    expect(db.warranties[0].status).toBe("devuelto");
  });

  it("no permite convertir en stock un serial vendido o entregado", () => {
    const db = dbCon({ status: "en_servicio_tecnico" }, { status: "vendido" });
    expect(() => devolverGarantia(db, admin, { warrantyId: "w1", motivo })).toThrow();

    expect(db.units[0].status).toBe("vendido");
    expect(db.warranties[0].status).toBe("en_servicio_tecnico");
  });
});

describe("devolverGarantia · garantía previa: crea la unidad disponible en bodega", () => {
  const dbPrevia = (referencia: string) => {
    const db = dbCon(
      { unitId: undefined, productId: undefined, imeiManual: "357573494919009", referenciaManual: referencia, clienteManual: "Celutronic", status: "en_servicio_tecnico" },
    );
    db.units = [];
    db.products.push({ id: "p13", sku: "IP13", name: "Apple iPhone 13 128 GB" } as never);
    return db;
  };

  it("da de alta el serial previo como seminuevo y disponible en Bodega 6A", () => {
    const db = dbPrevia("Apple iPhone 13 128 GB");
    devolverGarantia(db, admin, {
      warrantyId: "w1",
      motivo: "Devolución de equipo recibido por garantía",
    });
    const unidad = db.units.find((u) => u.serial === "357573494919009");
    expect(unidad?.status).toBe("en_bodega");
    expect(unidad?.condition).toBe("seminuevo");
    expect(unidad?.productId).toBe("p13");
    expect(db.movements.some((m) => m.unitId === unidad?.id && m.type === "entrada")).toBe(true);
    expect(db.warranties[0].status).toBe("devuelto");
    expect(db.warranties[0].unitId).toBe(unidad?.id);
  });

  it("si ningún producto coincide con la referencia, no crea unidad ni cierra el caso", () => {
    const db = dbPrevia("Modelo que no existe");
    expect(() => devolverGarantia(db, admin, {
      warrantyId: "w1",
      motivo: "Devolución por garantía",
    })).toThrow();
    expect(db.units).toHaveLength(0);
    expect(db.warranties[0].status).toBe("en_servicio_tecnico");
  });
});

describe("deshacerEstadoGarantia · devolver un caso al estado anterior", () => {
  const conTecnico = () => {
    const db = dbCon({ productId: "p1", status: "recibido" });
    db.tecnicos = [{ id: "t1", nombre: "Andres", activo: true, createdAt: now }];
    return db;
  };

  it("de en servicio a recibido: quita el técnico y deja el rastro en el historial", () => {
    const db = conTecnico();
    enviarATecnico(db, admin, { warrantyIds: ["w1"], tecnicoId: "t1" });
    deshacerEstadoGarantia(db, admin, { warrantyId: "w1" });
    expect(db.warranties[0].status).toBe("recibido");
    expect(db.warranties[0].tecnicoId).toBeUndefined();
    const ultimo = db.warrantyEvents[db.warrantyEvents.length - 1];
    expect(ultimo.status).toBe("recibido");
    expect(ultimo.notes).toContain("Devuelto al estado anterior");
  });

  it("de reenvío (reparado) a en servicio: borra el diagnóstico y conserva el técnico", () => {
    const db = conTecnico();
    enviarATecnico(db, admin, { warrantyIds: ["w1"], tecnicoId: "t1" });
    registrarDiagnostico(db, admin, { warrantyId: "w1", diagnostico: "pantalla", resolucion: "reparado" });
    deshacerEstadoGarantia(db, admin, { warrantyId: "w1" });
    const w = db.warranties[0];
    expect(w.status).toBe("en_servicio_tecnico");
    expect(w.tecnicoId).toBe("t1");
    expect(w.diagnostico).toBeUndefined();
    expect(w.resolucion).toBeUndefined();
    expect("costo" in w).toBe(false);
  });

  it("de reenvío (cambio) sin técnico vuelve a recibido y suelta el serial de reemplazo", () => {
    const db = dbCon({ productId: "p1", customerId: "c1", status: "recibido" });
    db.units.push({ id: "un2", productId: "p1", serial: "999", condition: "nuevo", status: "en_bodega", receivedAt: now, createdBy: "u1" });
    registrarDiagnostico(db, admin, { warrantyId: "w1", diagnostico: "x", resolucion: "cambio", replacementUnitId: "un2" });
    deshacerEstadoGarantia(db, admin, { warrantyId: "w1" });
    expect(db.warranties[0].status).toBe("recibido");
    expect(db.warranties[0].replacementUnitId).toBeUndefined();
    expect(db.units.find((u) => u.id === "un2")?.status).toBe("en_bodega");
  });

  it("sin falla permanece en servicio hasta que Reenvío decida el destino", () => {
    const db = dbCon({ productId: "p1", status: "en_servicio_tecnico" }, { status: "en_reparacion" });
    registrarDiagnostico(db, admin, { warrantyId: "w1", diagnostico: "ok", resolucion: "sin_falla" });
    expect(db.units[0]?.status).toBe("en_reparacion");
    expect(db.warranties[0].status).toBe("reenvio_pendiente");
    // Se conserva la restricción de deshacer para no alterar casos históricos que movían
    // unidades al registrar "sin_falla" antes de este ajuste.
    expect(() => deshacerEstadoGarantia(db, admin, { warrantyId: "w1" })).toThrow();
  });

  it("ya no permite usar defectuoso como resolución en un diagnóstico nuevo", () => {
    const db = dbCon({
      productId: "p1",
      customerId: undefined,
      orderId: undefined,
      clienteManual: undefined,
      status: "en_servicio_tecnico",
    }, { status: "en_reparacion" });
    expect(() => registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "No tiene solución", resolucion: "defectuoso",
    })).toThrow();
    expect(db.warranties[0]?.status).toBe("en_servicio_tecnico");
  });

  it("en falla de inventario, cambio exige un serial de la misma referencia y retira el original", () => {
    const db = dbCon({
      productId: "p1",
      customerId: undefined,
      orderId: undefined,
      clienteManual: undefined,
      status: "en_servicio_tecnico",
    }, { status: "en_reparacion" });
    db.products = [{
      id: "p1", sku: "IPH13", name: "iPhone 13", minStock: 0,
      isActive: true, createdAt: now, updatedAt: now,
    }];
    db.units.push({
      id: "un2", productId: "p1", serial: "IPH13-REEMPLAZO", condition: "nuevo",
      status: "en_bodega", receivedAt: now, createdBy: "u1",
    });
    registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "No tiene solución", resolucion: "cambio", replacementUnitId: "un2",
    });
    expect(db.warranties[0]?.status).toBe("reenvio_pendiente");
    entregarGarantia(db, admin, { warrantyId: "w1" });
    expect(db.units.find((unit) => unit.id === "un1")?.status).toBe("liberado");
    expect(db.units.find((unit) => unit.id === "un2")?.status).toBe("en_bodega");
    expect(db.warranties[0]?.status).toBe("devuelto");
    expect(db.warrantyEvents[db.warrantyEvents.length - 1]?.notes).toContain("serial original 354198263141008 retirado del inventario");
    expect(db.warrantyEvents[db.warrantyEvents.length - 1]?.notes).toContain("serial IPH13-REEMPLAZO permanece disponible");
    expect(db.movements.some((movement) => movement.unitId === "un1" && movement.type === "liberacion")).toBe(true);
  });

  it("no permite registrar un equipo irreparable como garantía nueva", () => {
    const db = dbCon({ productId: "p1", customerId: "c1", status: "en_servicio_tecnico" }, { status: "en_reparacion" });
    expect(() => registrarDiagnostico(db, admin, {
      warrantyId: "w1", diagnostico: "Irreparable", resolucion: "defectuoso",
    })).toThrow();
    expect(db.warranties[0]?.status).toBe("en_servicio_tecnico");
    expect(db.units[0]?.status).toBe("en_reparacion");
  });

  it("no se deshace un caso recibido, entregado ni devuelto", () => {
    for (const status of ["recibido", "entregado", "devuelto"] as const) {
      expect(estadoAnteriorGarantia({ status })).toBeNull();
    }
  });
});


describe("reembolso independiente del diagnóstico", () => {
  it("reembolso de reparado vuelve a bodega sin clasificar defectuoso", () => {
    const db = dbCon({ customerId: "c1", resolucion: "reparado" });
    entregarGarantia(db, admin, { warrantyId: "w1", reembolso: true });
    expect(db.units[0].status).toBe("en_bodega");
    expect(db.warranties[0].status).toBe("devuelto");
    expect(db.warranties[0].resolucion).toBe("reparado");
    expect(db.warrantyEvents.some((event) => event.notes?.includes("Reembolso ACORDADO"))).toBe(true);
  });

  it("reembolso de sin_falla no transforma la unidad en defectuosa", () => {
    const db = dbCon({ customerId: "c1", resolucion: "sin_falla" }, { status: "en_bodega" });
    entregarGarantia(db, admin, { warrantyId: "w1", reembolso: true });
    expect(db.units[0].status).toBe("en_bodega");
    expect(db.warranties[0].resolucion).toBe("sin_falla");
  });

  it("no permite reembolso y cambio simultáneos", () => {
    const db = dbCon({ customerId: "c1", resolucion: "cambio" });
    expect(() => entregarGarantia(db, admin, { warrantyId: "w1", reembolso: true })).toThrow();
  });
});

describe("actualizarMotivoGarantia · corrección del motivo", () => {
  it("guarda el texto corregido, registra la bitácora y conserva el motivo anterior en auditoría", () => {
    const db = dbCon({ status: "recibido" });
    db.warrantyEvents.push({
      id: "event-1",
      warrantyId: "w1",
      status: "recibido",
      notes: "no enciende",
      createdBy: "u1",
      createdAt: now,
    });
    const movimientosAntes = db.movements.length;

    const result = actualizarMotivoGarantia(db, admin, {
      warrantyId: "w1",
      reason: "  Puerto de carga dañado  ",
    });

    expect(result.reason).toBe("Puerto de carga dañado");
    expect(db.warranties[0]?.status).toBe("recibido");
    expect(db.warrantyEvents[db.warrantyEvents.length - 1]?.notes).toBe("Motivo actualizado: Puerto de carga dañado");
    expect(db.auditLogs[0]?.details).toContain(
      'motivo corregido: "no enciende" → "Puerto de carga dañado"',
    );
    expect(db.movements).toHaveLength(movimientosAntes);
  });

  it("rechaza un motivo vacío y no modifica el registro", () => {
    const db = dbCon();
    expect(() => actualizarMotivoGarantia(db, admin, {
      warrantyId: "w1",
      reason: "   ",
    })).toThrow();
    expect(db.warranties[0]?.reason).toBe("no enciende");
    expect(db.auditLogs).toHaveLength(0);
  });

  it("exige el permiso de administración de garantías", () => {
    const db = dbCon();
    const encargado: Actor = {
      id: "u2",
      email: "encargado@nexora.test",
      fullName: "Encargado",
      role: "encargado",
    };
    expect(() => actualizarMotivoGarantia(db, encargado, {
      warrantyId: "w1",
      reason: "Pantalla rota",
    })).toThrow();
    expect(db.warranties[0]?.reason).toBe("no enciende");
  });

  it("no genera eventos ni auditoría cuando el motivo no cambia", () => {
    const db = dbCon();
    actualizarMotivoGarantia(db, admin, { warrantyId: "w1", reason: " no enciende " });
    expect(db.warrantyEvents).toHaveLength(0);
    expect(db.auditLogs).toHaveLength(0);
  });
});

