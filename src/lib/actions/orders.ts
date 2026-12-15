/**
 * Acciones de pedidos a clientes mayoristas (flujo del prototipo Bodega 6A):
 * el pedido se arma por referencias (producto + condición + cantidad) y después
 * se serializan los IMEIs con barra de progreso por referencia. Al confirmar
 * la serialización se registra la salida física; el despacho es el cierre físico del pedido.
 */

import { createId, DomainError, logAudit, logMovement, nextDailyCode, nowIso } from "../db";
import { hoyBogota } from "../dates";
import type { Actor, Db, Order, OrderItem, OrderStatus, Unit, UnitCondition } from "../types";
import { normalizarColor, variantePorColor } from "../color-variants";
import { esProductoRepuesto } from "../products";
import { requireNumber, requirePermission } from "./guards";

export const ORDER_STATUSES: OrderStatus[] = ["en_preparacion", "preparado", "despachado", "cancelado"];

const findOrder = (db: Db, orderId: string) => {
  const order = db.orders.find((item) => item.id === orderId);
  if (!order) throw new DomainError("errors.notFound");
  return order;
};

const orderItems = (db: Db, orderId: string) =>
  db.orderItems.filter((item) => item.orderId === orderId);

const actualizarPedido = (order: Order) => { order.updatedAt = nowIso(); };

const assertEnPreparacion = (order: Order) => {
  if (order.status !== "en_preparacion") {
    throw new DomainError("errors.orderNotEditable");
  }
};

export interface PedidoLineaInput {
  productId: string;
  quantity: number;
  condition?: UnitCondition;
  color?: string;
}

const validarColorPedido = (product: import("../types").Product, raw?: string): string | undefined => {
  const color = normalizarColor(raw);
  if (!product.colorVariants?.length || !color) return undefined;
  const variante = variantePorColor(product, color);
  if (!variante) throw new DomainError("Selecciona un color válido de la referencia.");
  return variante.color;
};

/** Condición aplicable según la categoría del producto. */
export const condicionParaProducto = (categoria?: string): UnitCondition => {
  if (categoria === "reloj") return "nuevo";
  return "nuevo";
};

const buildLineas = (
  db: Db,
  actor: Actor,
  orderId: string,
  lineas: PedidoLineaInput[],
): OrderItem[] => {
  if (lineas.length === 0) throw new DomainError("errors.orderNeedsItems");
  return lineas.map((linea) => {
    const product = db.products.find((item) => item.id === linea.productId);
    if (!product) throw new DomainError("errors.productRequired");
    const quantity = requireNumber(linea.quantity, "errors.invalidQuantity", 1);
    const color = validarColorPedido(product, linea.color);
    const condition: UnitCondition =
      product.categoria === "repuesto" ? "nuevo" : (linea.condition ?? "nuevo");
    return {
      id: createId(),
      orderId,
      productId: product.id,
      quantity,
      condition,
      color,
    };
  });
};

export const createOrder = (
  db: Db,
  actor: Actor,
  input: { customerId: string; nota?: string; lineas: PedidoLineaInput[] },
): Order => {
  requirePermission(actor, "orders.manage");
  const customer = db.customers.find((item) => item.id === input.customerId);
  if (!customer) throw new DomainError("errors.customerRequired");
  if (!customer.isActive) throw new DomainError("errors.customerInactive");

  const orderId = createId();
  const order: Order = {
    id: orderId,
    code: nextDailyCode(db.orders.map((item) => item.code), "PED"),
    customerId: customer.id,
    status: "en_preparacion",
    orderDate: hoyBogota(),
    notes: input.nota?.trim() || undefined,
    createdBy: actor.id,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  const items = buildLineas(db, actor, orderId, input.lineas);
  db.orders.unshift(order);
  db.orderItems.push(...items);
  logAudit(db, actor, {
    action: "create",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · ${customer.name}`,
  });
  return order;
};

/** Agrega una referencia (producto+condición) al pedido en preparación. */
export const agregarReferenciaPedido = (
  db: Db,
  actor: Actor,
  input: { orderId: string; productId: string; quantity: number; condition?: UnitCondition; color?: string },
): OrderItem => {
  requirePermission(actor, "orders.manage");
  const order = findOrder(db, input.orderId);
  assertEnPreparacion(order);
  const product = db.products.find((item) => item.id === input.productId);
  if (!product) throw new DomainError("errors.productRequired");
  const quantity = requireNumber(input.quantity, "errors.invalidQuantity", 1);
  const color = validarColorPedido(product, input.color);
  const condition: UnitCondition =
    product.categoria === "repuesto" ? "nuevo" : (input.condition ?? "nuevo");

  const existente = db.orderItems.find(
    (item) =>
      item.orderId === order.id &&
      item.productId === product.id &&
      item.condition === condition &&
      (item.color ?? "") === (color ?? ""),
  );
  if (existente) {
    existente.quantity += quantity;
    actualizarPedido(order);
    return existente;
  }
  const item: OrderItem = {
    id: createId(),
    orderId: order.id,
    productId: product.id,
    quantity,
    condition,
    color,
  };
  db.orderItems.push(item);
  actualizarPedido(order);
  return item;
};

/**
 * Cambia el color de una línea del pedido sin quitar sus IMEI asignados.
 * Solo se permite mientras el pedido está en preparación.
 */
export const cambiarColorReferenciaPedido = (
  db: Db, actor: Actor, input: { orderItemId: string; color: string },
): OrderItem => {
  requirePermission(actor, "orders.manage");
  const item = db.orderItems.find((row) => row.id === input.orderItemId);
  if (!item) throw new DomainError("errors.notFound");
  const order = findOrder(db, item.orderId);
  if (order.status !== "en_preparacion") {
    throw new DomainError("errors.orderNotEditable");
  }
  const product = db.products.find((p) => p.id === item.productId);
  if (!product) throw new DomainError("errors.notFound");
  const color = validarColorPedido(product, input.color);
  if (db.orderItems.some((r) => r.id !== item.id && r.orderId === order.id && r.productId === item.productId && r.condition === item.condition && r.color === color)) {
    throw new DomainError("Ya existe una línea de este color. Ajusta su cantidad.");
  }
  // Verificar todas las unidades ANTES de cambiar cualquier dato.
  const asignaciones = db.orderItemUnits.filter((row) => row.orderItemId === item.id);
  const unidades = asignaciones.map((row) => {
    const unit = db.units.find((u) => u.id === row.unitId);
    if (!unit || unit.productId !== item.productId ||
        unit.status !== "en_bodega") {
      throw new DomainError("errors.unitNotAvailable");
    }
    return unit;
  });
  const anterior = item.color ?? "Sin asignar";
  for (const unit of unidades) {
    // El color pertenece a la línea y a cada IMEI. No tocar serial ni vínculo.
    unit.color = color;
  }
  item.color = color;
  actualizarPedido(order);
  logAudit(db, actor, {
    action: "update",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · color de ${product.name}: ${anterior} → ${color}; ${unidades.length} IMEI conservados`,
  });
  return item;
};

/** Quita una referencia completa; solo si no tiene seriales asignados. */
export const quitarReferenciaPedido = (
  db: Db,
  actor: Actor,
  input: { orderItemId: string },
) => {
  requirePermission(actor, "orders.manage");
  const item = db.orderItems.find((row) => row.id === input.orderItemId);
  if (!item) throw new DomainError("errors.notFound");
  const order = findOrder(db, item.orderId);
  assertEnPreparacion(order);
  const asignados = db.orderItemUnits.filter((row) => row.orderItemId === item.id);
  if (asignados.length > 0) {
    throw new DomainError("errors.referenceHasSerials", { count: asignados.length });
  }
  db.orderItems = db.orderItems.filter((row) => row.id !== item.id);
  actualizarPedido(order);
  logAudit(db, actor, {
    action: "update",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · referencia quitada`,
  });
};

/** Cambia la cantidad pedida de una referencia (no puede bajar del serializado). */
export const editarCantidadReferencia = (
  db: Db,
  actor: Actor,
  input: { orderItemId: string; nuevaCantidad: number },
): OrderItem => {
  requirePermission(actor, "orders.manage");
  const item = db.orderItems.find((row) => row.id === input.orderItemId);
  if (!item) throw new DomainError("errors.notFound");
  const order = findOrder(db, item.orderId);
  assertEnPreparacion(order);
  const nueva = requireNumber(input.nuevaCantidad, "errors.invalidQuantity", 0);
  const serializados = db.orderItemUnits.filter((row) => row.orderItemId === item.id).length;
  if (nueva < serializados) {
    throw new DomainError("errors.quantityBelowSerialized", {
      serializados: serializados,
    });
  }
  if (nueva === 0) {
    quitarReferenciaPedido(db, actor, { orderItemId: item.id });
    return item;
  }
  item.quantity = nueva;
  actualizarPedido(order);
  logAudit(db, actor, {
    action: "update",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · ${item.productId} → ${nueva}`,
  });
  return item;
};

const unitEnOtroPedidoActivo = (db: Db, unitId: string) =>
  db.orderItemUnits.some((row) => {
    if (row.unitId !== unitId) return false;
    const item = db.orderItems.find((i) => i.id === row.orderItemId);
    const order = item ? db.orders.find((o) => o.id === item.orderId) : undefined;
    return order && (order.status === "en_preparacion" || order.status === "preparado");
  });

/**
 * Serializa un IMEI en el pedido: busca la referencia del mismo producto y
 * condición que tenga cupo y asigna la unidad. Devuelve el nombre del producto y la línea donde
 * quedó (para avisar si no era la referencia desde la que se escaneó).
 */
export const serializarImeiPedido = (
  db: Db,
  actor: Actor,
  input: { orderId: string; imei: string; orderItemId?: string },
): { producto: string; condicion?: UnitCondition; orderItemId: string; color?: string } => {
  requirePermission(actor, "orders.manage");
  const order = findOrder(db, input.orderId);
  assertEnPreparacion(order);
  const imei = input.imei.trim();
  if (!imei) throw new DomainError("errors.serialRequired");
  const unit = db.units.find((item) => item.serial.toLowerCase() === imei.toLowerCase());
  if (!unit) throw new DomainError("errors.unitNotFound", { serial: imei });
  if (unit.status !== "en_bodega") {
    throw new DomainError("errors.unitNotAvailable", { serial: imei });
  }
  if (unitEnOtroPedidoActivo(db, unit.id)) {
    throw new DomainError("errors.unitAlreadyAssigned");
  }
  const product = db.products.find((p) => p.id === unit.productId);
  const lineasProducto = db.orderItems.filter(item => item.orderId === order.id && item.productId === unit.productId);
  const lineasCondicion = lineasProducto.filter(item => item.condition === unit.condition);
  const colorUnidad = normalizarColor(unit.color).toLocaleLowerCase("es");
  const tieneCupo = (item: OrderItem) => db.orderItemUnits.filter(row => row.orderItemId === item.id).length < item.quantity;
  const compatibles = lineasCondicion.filter(item => {
    const colorLinea = normalizarColor(item.color).toLocaleLowerCase("es");
    if (product?.colorVariants?.length && !colorLinea) return false;
    return !colorLinea || !colorUnidad || colorLinea === colorUnidad;
  }).filter(tieneCupo);
  const seleccionada = input.orderItemId ? compatibles.find(item => item.id === input.orderItemId) : undefined;
  // La tarjeta elegida expresa el color físico que está escaneando el operador.
  // No redirigir a otro color automáticamente: el dato histórico puede estar equivocado.
  const linea = input.orderItemId ? seleccionada : compatibles[0];
  if (!linea) {
    const nombre = product?.name ?? "esta referencia";
    if (!lineasProducto.length) throw new DomainError("El IMEI corresponde a " + nombre + ", referencia que no está en este pedido.");
    if (!lineasCondicion.length) throw new DomainError("El IMEI de " + nombre + " está registrado como " + unit.condition + "; el pedido solicita otra condición.");
    const seleccion = lineasCondicion.find(item => item.id === input.orderItemId);
    if (seleccion && colorUnidad && normalizarColor(seleccion.color) && normalizarColor(seleccion.color).toLocaleLowerCase("es") !== colorUnidad) {
      throw new DomainError("El IMEI de " + nombre + " está registrado como " + unit.color + ", no " + seleccion.color + ". Revisa el color del equipo y la línea del pedido.");
    }
    if (product?.colorVariants?.length && lineasCondicion.some(item => !normalizarColor(item.color) && tieneCupo(item))) {
      throw new DomainError("Selecciona el color de esta referencia antes de asignar el IMEI.");
    }
    if (seleccion && !tieneCupo(seleccion)) {
      throw new DomainError("La línea de " + nombre + (seleccion.color ? " (" + seleccion.color + ")" : "") + " ya está completa. Selecciona una línea con cupo.");
    }
    if (compatibles.length && input.orderItemId) {
      throw new DomainError("Selecciona la línea compatible con la referencia, condición y color del IMEI.");
    }
    if (colorUnidad && !lineasCondicion.some(item => !normalizarColor(item.color) || normalizarColor(item.color).toLocaleLowerCase("es") === colorUnidad)) {
      throw new DomainError("El IMEI de " + nombre + " está registrado como " + unit.color + " y no hay una línea de ese color en el pedido.");
    }
    throw new DomainError("errors.noLineaDisponible", { producto: nombre });
  }
  // El color se fija aquí, no en recepción. Nunca sobrescribir uno ya identificado.
  if (linea.color && !unit.color) {
    unit.color = linea.color;
  }
  db.orderItemUnits.push({ id: createId(), orderItemId: linea.id, unitId: unit.id, createdAt: nowIso() });
  // La asignación también forma parte de la vida del serial, aunque el pedido
  // todavía no se haya despachado.
  logMovement(db, actor, {
    productId: unit.productId,
    unitId: unit.id,
    type: "ajuste",
    referenceType: "pedido",
    referenceId: order.id,
    notes: `Serial ${unit.serial} asignado al pedido ${order.code} (pendiente de despacho)`,
  });
  logAudit(db, actor, {
    action: "assign",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · ${imei}`,
  });
  return { producto: product?.name ?? "", condicion: linea.condition, orderItemId: linea.id, color: linea.color };
};

/** Revierte una salida antigua de preparación si el pedido aún no fue despachado. */
const restaurarSalidaPendiente = (db: Db, actor: Actor, order: Order, unit: Unit): boolean => {
  if (order.status === "despachado" || unit.status !== "vendido") return false;
  const salida = db.movements
    .filter((movement) =>
      movement.unitId === unit.id &&
      movement.type === "salida" &&
      movement.referenceType === "pedido" &&
      movement.referenceId === order.id,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!salida) return false;
  const estadoRegistrado = salida.notes?.match(/estado previo: (en_bodega)/i)?.[1];
  const estadoPrevio: Unit["status"] = estadoRegistrado ?? "en_bodega";
  unit.status = estadoPrevio;
  logMovement(db, actor, {
    productId: unit.productId,
    unitId: unit.id,
    type: "devolucion",
    referenceType: "pedido",
    referenceId: order.id,
    notes: `Reingreso de ${unit.serial} al inventario tras retirar/cancelar el pedido ${order.code}; estado restaurado: ${estadoPrevio}`,
  });
  return true;
};

/** Quita un IMEI ya serializado en el pedido. */
export const quitarImeiPedido = (
  db: Db,
  actor: Actor,
  input: { orderId: string; imei: string },
) => {
  requirePermission(actor, "orders.manage");
  const order = findOrder(db, input.orderId);
  assertEnPreparacion(order);
  const unit = db.units.find((item) => item.serial.toLowerCase() === input.imei.toLowerCase());
  if (!unit) throw new DomainError("errors.notFound");
  const row = db.orderItemUnits.find((r) => r.unitId === unit.id);
  const item = row ? db.orderItems.find((i) => i.id === row.orderItemId) : undefined;
  if (!row || !item || item.orderId !== order.id) {
    throw new DomainError("errors.serialNotInOrder", { serial: input.imei });
  }
  restaurarSalidaPendiente(db, actor, order, unit);
  db.orderItemUnits = db.orderItemUnits.filter((r) => r.id !== row.id);
  if (unit.status === "en_bodega" && !db.orderItemUnits.some(r => r.unitId === unit.id)) unit.color = undefined;
  logMovement(db, actor, {
    productId: unit.productId,
    unitId: unit.id,
    type: "ajuste",
    referenceType: "pedido",
    referenceId: order.id,
    notes: `Serial ${unit.serial} retirado de la serialización del pedido ${order.code}`,
  });
  logAudit(db, actor, {
    action: "release",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · ${input.imei}`,
  });
};

/**
 * Unidades libres de un producto en Bodega 6A, sin otro pedido en preparación,
 * las más antiguas primero.
 */
export const unidadesLibres = (db: Db, productId: string): Unit[] =>
  db.units
    .filter(
      (unit) =>
        unit.productId === productId &&
        (unit.status === "en_bodega") &&
        !unitEnOtroPedidoActivo(db, unit.id),
    )
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));

/**
 * Los repuestos no se escanean: lo que falte de cada línea de repuestos se toma solo del
 * inventario (primero lo más antiguo). Si no alcanza, no se asigna nada y se avisa cuántos hay.
 */
const asignarRepuestosAutomaticamente = (db: Db, orderId: string, items: OrderItem[]) => {
  const nuevas: { orderItemId: string; unitId: string }[] = [];
  const tomadas = new Set<string>();

  for (const item of items) {
    const product = db.products.find((p) => p.id === item.productId);
    if (!esProductoRepuesto(db, product)) continue;
    const asignados = db.orderItemUnits.filter((row) => row.orderItemId === item.id).length;
    const faltan = item.quantity - asignados;
    if (faltan <= 0) continue;

    const libres = unidadesLibres(db, item.productId).filter((unit) => !tomadas.has(unit.id));
    if (libres.length < faltan) {
      throw new DomainError("errors.insufficientStockPedido", {
        producto: product?.name ?? "",
        pedidas: item.quantity,
        disponibles: asignados + libres.length,
      });
    }
    for (const unit of libres.slice(0, faltan)) {
      tomadas.add(unit.id);
      nuevas.push({ orderItemId: item.id, unitId: unit.id });
    }
  }

  const creadas = nowIso();
  for (const nueva of nuevas) {
    db.orderItemUnits.push({ id: createId(), ...nueva, createdAt: creadas });
  }
  return nuevas.length;
};

/**
 * Una unidad vendida solo puede seguir vinculada si su salida física quedó
 * registrada previamente para este mismo pedido.
 */
const unidadYaDespachadaEnPedido = (db: Db, unitId: string, orderId: string): boolean =>
  db.movements.some((movement) => movement.unitId === unitId && movement.type === "salida" && movement.referenceType === "pedido" && movement.referenceId === orderId);

/**
 * Verifica asignaciones únicas, correspondencia con la referencia y disponibilidad.
 * Las unidades ya despachadas en este mismo pedido se conservan como vendidas.
 */
const validarAsignacionesPedido = (db: Db, order: Order, items: OrderItem[]) => {
  const idsAsignados = new Set<string>();
  for (const item of items) {
    const asignaciones = db.orderItemUnits.filter((row) => row.orderItemId === item.id);
    if (asignaciones.length < item.quantity) {
      const product = db.products.find((p) => p.id === item.productId);
      throw new DomainError("errors.orderIncomplete", { product: product?.name ?? "" });
    }
    const product = db.products.find((p) => p.id === item.productId);
    if (product?.colorVariants?.length && !item.color) {
      throw new DomainError("Selecciona el color de cada referencia antes de confirmar la serialización.");
    }
    for (const row of asignaciones) {
      if (idsAsignados.has(row.unitId)) throw new DomainError("errors.unitAlreadyAssigned");
      idsAsignados.add(row.unitId);
      const unit = db.units.find((u) => u.id === row.unitId);
      if (!unit) throw new DomainError("errors.notFound");
      if (unit.productId !== item.productId || (item.condition && unit.condition !== item.condition) || (item.color && normalizarColor(unit.color).toLocaleLowerCase("es") !== normalizarColor(item.color).toLocaleLowerCase("es"))) {
        throw new DomainError("errors.unitProductMismatch");
      }
      const yaSalioEnEstePedido = unit.status === "vendido" && unidadYaDespachadaEnPedido(db, unit.id, order.id);
      if (!yaSalioEnEstePedido && unit.status !== "en_bodega") {
        throw new DomainError("errors.unitNotAvailable", { serial: unit.serial });
      }
      const asignadaEnOtroPedido = db.orderItemUnits.some((otra) => {
        if (otra.unitId !== unit.id || otra.orderItemId === row.orderItemId) return false;
        const otraLinea = db.orderItems.find((linea) => linea.id === otra.orderItemId);
        const otroPedido = otraLinea && db.orders.find((pedido) => pedido.id === otraLinea.orderId);
        return Boolean(otroPedido && otroPedido.id !== order.id &&
          (otroPedido.status === "en_preparacion" || otroPedido.status === "preparado"));
      });
      if (asignadaEnOtroPedido) throw new DomainError("errors.unitAlreadyAssigned");
    }
  }
};

/**
 * Confirma la preparación y reserva los IMEI. La salida física ocurre al
 * confirmar el despacho, no al preparar el pedido.
 */
export const confirmarPreparacionPedido = (
  db: Db,
  actor: Actor,
  input: { orderId: string },
): Order => {
  requirePermission(actor, "orders.manage");
  const order = findOrder(db, input.orderId);
  assertEnPreparacion(order);
  const items = orderItems(db, order.id);
  if (items.length === 0) throw new DomainError("errors.orderNeedsItems");

  asignarRepuestosAutomaticamente(db, order.id, items);
  validarAsignacionesPedido(db, order, items);

  // Preparar confirma cantidades y reserva los IMEI mediante sus vínculos,
  // pero NO representa una salida física. Los equipos siguen en inventario
  // hasta que se confirme el despacho.
  const preparedAt = nowIso();
  order.status = "preparado";
  order.deliveryDate = order.deliveryDate ?? hoyBogota();
  order.updatedAt = preparedAt;
  logAudit(db, actor, {
    action: "status", entity: "order", entityId: order.id,
    details: `${order.code} · preparación confirmada; IMEI reservados sin salida física`,
  });
  return order;
};

/**
 * Reabre la preparación para corregir o cambiar los IMEI reservados.
 * Los seriales permanecen en inventario hasta confirmar el despacho físico.
 */
export const regresarPedidoASerializacion = (
  db: Db,
  actor: Actor,
  input: { orderId: string },
): Order => {
  requirePermission(actor, "orders.manage");
  const order = findOrder(db, input.orderId);
  if (order.status !== "preparado") throw new DomainError("errors.orderNotPrepared");

  order.status = "en_preparacion";
  order.updatedAt = nowIso();
  logAudit(db, actor, {
    action: "status",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · regresó a serialización; se conservaron los IMEI y salidas anteriores`,
  });
  return order;
};

/** Confirma el despacho operativo y registra la salida física de cada unidad reservada. */
export const confirmarDespachoPedido = (
  db: Db,
  actor: Actor,
  input: { orderId: string },
): Order => {
  requirePermission(actor, "orders.manage");
  const order = findOrder(db, input.orderId);
  if (order.status !== "preparado") throw new DomainError("errors.orderNotPrepared");
  const items = orderItems(db, order.id);
  validarAsignacionesPedido(db, order, items);
  for (const item of items) {
    for (const row of db.orderItemUnits.filter((assignment) => assignment.orderItemId === item.id)) {
      const unit = db.units.find((candidate) => candidate.id === row.unitId);
      if (!unit) throw new DomainError("errors.notFound");
      const yaSalioEnEstePedido = unit.status === "vendido" && unidadYaDespachadaEnPedido(db, unit.id, order.id);
      if (!yaSalioEnEstePedido && unit.status !== "en_bodega") {
        throw new DomainError("errors.unitNotAvailable", { serial: unit.serial });
      }
    }
  }

  // La salida física se registra al confirmar el despacho.
  // Los pedidos heredados que ya tengan una salida para este mismo pedido no
  // generan un segundo movimiento.
  const invoicedAt = nowIso();
  for (const item of items) {
    for (const row of db.orderItemUnits.filter((assignment) => assignment.orderItemId === item.id)) {
      const unit = db.units.find((candidate) => candidate.id === row.unitId);
      if (!unit) throw new DomainError("errors.notFound");
      if (unit.status === "vendido" && unidadYaDespachadaEnPedido(db, unit.id, order.id)) continue;
      const estadoPrevio = unit.status;
      unit.status = "vendido";
      logMovement(db, actor, {
        productId: unit.productId,
        unitId: unit.id,
        type: "salida",
        referenceType: "pedido",
        referenceId: order.id,
        notes: `Salida física por despacho confirmado del pedido ${order.code}; estado previo: ${estadoPrevio}`,
        createdAt: invoicedAt,
      });
    }
  }
  order.status = "despachado";
  order.updatedAt = invoicedAt;
  logAudit(db, actor, {
    action: "status", entity: "order", entityId: order.id,
    details: `${order.code} · despacho confirmado; salida física registrada`,
  });
  return order;
};

/** Compatibilidad temporal: finalizar un pedido equivale al despacho operativo. */
export const finalizarPedido = confirmarDespachoPedido;

/** Cancela solo pedidos que aún no han tenido salida física (solo administrador). */
export const cancelarPedido = (
  db: Db,
  actor: Actor,
  input: { orderId: string; motivo: string },
): Order => {
  requirePermission(actor, "users.manage");
  const order = findOrder(db, input.orderId);
  if (order.status !== "en_preparacion" && order.status !== "preparado") {
    throw new DomainError("errors.orderNotEditable");
  }
  const itemIds = orderItems(db, order.id).map((item) => item.id);
  const retiradas = db.orderItemUnits.filter((assignment) => itemIds.includes(assignment.orderItemId));
  for (const row of retiradas) {
    const unit = db.units.find((candidate) => candidate.id === row.unitId);
    if (unit) restaurarSalidaPendiente(db, actor, order, unit);
  }
  db.orderItemUnits = db.orderItemUnits.filter(
    (row) => !itemIds.includes(row.orderItemId),
  );
  for (const row of retiradas) {
    const unit = db.units.find(u => u.id === row.unitId);
    if (unit?.status === "en_bodega" && !db.orderItemUnits.some(r => r.unitId === unit.id)) unit.color = undefined;
  }
  order.status = "cancelado";
  order.notes = input.motivo?.trim() || order.notes;
  order.updatedAt = nowIso();
  logAudit(db, actor, {
    action: "status",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · cancelado`,
  });
  return order;
};

export const nextOrderStatuses = (status: OrderStatus): OrderStatus[] => {
  if (status === "en_preparacion") return ["preparado", "cancelado"];
  if (status === "preparado") return ["despachado"];
  return [];
};

// ---------------------------------------------------------------------------
// Edición de pedidos YA despachados (solo administradores).
// ---------------------------------------------------------------------------

const assertDespachado = (order: Order) => {
  if (order.status !== "despachado") {
    throw new DomainError("errors.orderNotDespachado");
  }
};

const lineaDelPedido = (db: Db, orderId: string, orderItemId: string) => {
  const item = db.orderItems.find((row) => row.id === orderItemId && row.orderId === orderId);
  if (!item) throw new DomainError("errors.notFound");
  return item;
};

const actualizarPedidoPorId = (db: Db, orderId: string) => {
  const order = findOrder(db, orderId);
  actualizarPedido(order);
  return order;
};

/**
 * (admin) Agrega un serial concreto a una referencia de un pedido ya despachado:
 * la unidad sale del inventario y pasa a "vendido".
 */
export const agregarSerialDespachado = (
  db: Db,
  actor: Actor,
  input: { orderId: string; orderItemId: string; imei: string },
): { serial: string; producto: string } => {
  requirePermission(actor, "users.manage");
  const order = findOrder(db, input.orderId);
  assertDespachado(order);
  const item = lineaDelPedido(db, order.id, input.orderItemId);

  const serial = input.imei.trim();
  if (!serial) throw new DomainError("errors.serialRequired");
  const unit = db.units.find((u) => u.serial.toLowerCase() === serial.toLowerCase());
  if (!unit) throw new DomainError("errors.unitNotFound", { serial });
  if (unit.status !== "en_bodega") {
    throw new DomainError("errors.unitNotAvailable", { serial });
  }
  if (unitEnOtroPedidoActivo(db, unit.id)) {
    throw new DomainError("errors.unitAlreadyAssigned");
  }
  if (db.orderItemUnits.some((row) => row.orderItemId === item.id && row.unitId === unit.id)) {
    throw new DomainError("errors.unitAlreadyAssigned");
  }
  if (unit.productId !== item.productId || unit.condition !== item.condition || (item.color && unit.color && normalizarColor(unit.color).toLocaleLowerCase("es") !== normalizarColor(item.color).toLocaleLowerCase("es"))) {
    throw new DomainError("errors.serialMustMatchLine");
  }

  if (item.color && !unit.color) {
    unit.color = item.color;
    const product = db.products.find((p) => p.id === unit.productId);
    // La salida física se registra como movimiento operativo del pedido.
  }
  db.orderItemUnits.push({ id: createId(), orderItemId: item.id, unitId: unit.id, createdAt: nowIso() });
  unit.status = "vendido";
  logMovement(db, actor, {
    productId: unit.productId,
    unitId: unit.id,
    type: "salida",
    referenceType: "pedido",
    referenceId: order.id,
    notes: `Salida por pedido ${order.code} (edición)`,
  });
  item.quantity += 1;
  actualizarPedidoPorId(db, order.id);
  logAudit(db, actor, {
    action: "update",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · + ${serial}`,
  });
  const product = db.products.find((p) => p.id === item.productId);
  return { serial, producto: product?.name ?? "" };
};

/**
 * (admin) Quita un serial concreto de un pedido despachado con una observación
 * obligatoria: la unidad vuelve al inventario y la cantidad de la referencia
 * baja.
 */
export const quitarSerialDespachado = (
  db: Db,
  actor: Actor,
  input: { orderId: string; imei: string; observacion?: string },
) => {
  requirePermission(actor, "users.manage");
  const order = findOrder(db, input.orderId);
  assertDespachado(order);
  const observacion = input.observacion?.trim();
  if (!observacion) throw new DomainError("errors.observacionRequired");

  const unit = db.units.find((item) => item.serial.toLowerCase() === input.imei.toLowerCase());
  if (!unit) throw new DomainError("errors.notFound");
  const row = db.orderItemUnits.find((r) => r.unitId === unit.id);
  const item = row ? db.orderItems.find((i) => i.id === row.orderItemId) : undefined;
  if (!row || !item || item.orderId !== order.id) {
    throw new DomainError("errors.serialNotInOrder", { serial: input.imei });
  }
  // Si la unidad ya salió por garantía, se liberó, etc., no se "resucita" como stock.
  if (unit.status !== "vendido") throw new DomainError("errors.unitComprometida");
  db.orderItemUnits = db.orderItemUnits.filter((r) => r.id !== row.id);
  unit.status = "en_bodega";
  if (!db.orderItemUnits.some(r => r.unitId === unit.id)) unit.color = undefined;
  logMovement(db, actor, {
    productId: unit.productId,
    unitId: unit.id,
    type: "devolucion",
    referenceType: "pedido",
    referenceId: order.id,
    notes: `Devolución por edición de pedido ${order.code} · ${observacion}`,
  });
  item.quantity = Math.max(0, item.quantity - 1);
  if (item.quantity === 0) {
    db.orderItems = db.orderItems.filter((r) => r.id !== item.id);
  }
  actualizarPedidoPorId(db, order.id);
  logAudit(db, actor, {
    action: "update",
    entity: "order",
    entityId: order.id,
    details: `${order.code} · quitar ${input.imei} · ${observacion}`,
  });
};

/**
 * (admin) Anula un pedido ya despachado: todas las unidades vuelven al
 * inventario y el pedido pasa a "cancelado".
 */
export const cancelarPedidoDespachado = (
  db: Db,
  actor: Actor,
  input: { orderId: string; motivo?: string },
): Order => {
  requirePermission(actor, "users.manage");
  const order = findOrder(db, input.orderId);
  assertDespachado(order);

  const itemIds = orderItems(db, order.id).map((item) => item.id);
  // Solo vuelven a bodega las unidades que siguen "vendido"; una que ya entró a
  // garantía, se liberó, etc. conserva su estado.
  let conservadas = 0;
  const devueltas: Unit[] = [];
  db.orderItemUnits
    .filter((row) => itemIds.includes(row.orderItemId))
    .forEach((row) => {
      const unit = db.units.find((u) => u.id === row.unitId);
      if (unit && unit.status !== "vendido") conservadas += 1;
      if (unit && unit.status === "vendido") {
        unit.status = "en_bodega";
        devueltas.push(unit);
        logMovement(db, actor, {
          productId: unit.productId,
          unitId: unit.id,
          type: "devolucion",
          referenceType: "pedido",
          referenceId: order.id,
          notes: `Cancelación de pedido ${order.code}`,
        });
      }
    });
  db.orderItemUnits = db.orderItemUnits.filter((row) => !itemIds.includes(row.orderItemId));
  for (const unit of devueltas) {
    if (!db.orderItemUnits.some(r => r.unitId === unit.id)) unit.color = undefined;
  }

  const motivo = input.motivo?.trim();
  order.status = "cancelado";
  order.notes = [order.notes, motivo].filter(Boolean).join(" · ") || undefined;
  order.updatedAt = nowIso();
  logAudit(db, actor, {
    action: "status",
    entity: "order",
    entityId: order.id,
    details:
      conservadas > 0
        ? `${order.code} · cancelado · ${conservadas} unidad(es) conservan su estado (ya no estaban vendidas)`
        : `${order.code} · cancelado`,
  });
  return order;
};

export type { Unit };
