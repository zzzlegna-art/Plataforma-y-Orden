/**
 * Capa de acceso al backend (Supabase).
 *
 * La app sigue trabajando sobre el modelo de dominio (`Db`) en memoria, pero
 * ahora ese modelo se carga desde el servidor al iniciar sesión y cada acción
 * sube únicamente las filas que cambiaron (altas, modificaciones y bajas).
 * Así ninguna página ni acción de dominio necesita saber que existe un backend.
 */

import { supabase } from "@/integrations/supabase/client";

import { DomainError, emptyDb } from "./db";
import { currentOperationJournal, saveWithOperationReceipt, recoverOperationReceipt, type ReceiptStorage } from "./operation-receipts";
import { getProductTechnicalSpecsForCategory } from "./product-specs";
import { soloFecha } from "./dates";
import { measureStartupStep, type StartupRecorder } from "./startup-diagnostics";
import { collectionInScope, type DownloadScope } from "./module-data";
import type {
  AuditLog,
  Brand,
  Customer,
  Db,
  Order,
  OrderItem,
  OrderItemUnit,
  Product,
  ProductType,
  Reception,
  ReceptionItem,
  SerialPrevio,
  StockMovement,
  Technician,
  Unit,
  User,
  Warranty,
  WarrantyEvent,
} from "./types";

type Fila = Record<string, unknown>;

type Consulta = {
  eq: (columna: string, valor: string) => Consulta;
  gt: (columna: string, valor: string) => Consulta;
  in: (columna: string, valores: string[]) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
  order: (columna: string, opciones?: { ascending?: boolean }) => Consulta;
  abortSignal: (signal: AbortSignal) => Consulta;
  range: (
    desde: number,
    hasta: number,
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
  maybeSingle: () => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

type TablaRemota = {
  select: (columnas?: string) => Consulta;
  insert: (filas: Fila[]) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  upsert: (
    filas: Fila[],
    opciones: { onConflict: string },
  ) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  delete: () => {
    in: (
      columna: string,
      ids: string[],
    ) => PromiseLike<{ error: { message: string; code?: string } | null }>;
  };
};

type ErrorRemoto = { message: string; code?: string };
type RpcResult = { data: unknown; error: ErrorRemoto | null };
type RpcQuery = PromiseLike<RpcResult> & { abortSignal?: (signal: AbortSignal) => PromiseLike<RpcResult> };

const nube = supabase as unknown as {
  from: (tabla: string) => TablaRemota;
  rpc: (
    funcion: string,
    args: Record<string, unknown>,
  ) => RpcQuery;
};

/** Colecciones del dominio que viven en el backend. */
type Coleccion = Exclude<keyof Db, "version" | "settings">;

type Spec<T> = {
  coleccion: Coleccion;
  tabla: string;
  /** Campos consumidos por desdeFila (también los de solo lectura). */
  columnas: string;
  /** Cuántas filas se traen como máximo (para bitácoras muy largas). */
  tope?: number;
  orden?: string;
  /** Más viejo primero (por ejemplo, seriales en el orden en que se fueron escaneando). Sin
   * esto, `orden` trae lo más nuevo primero (para bitácoras/movimientos). */
  ordenAscendente?: boolean;
  /** Las bitácoras solo crecen: nunca se borran filas desde la app. */
  borrable?: boolean;
  /**
   * Filas que solo se agregan (nunca se modifican). Se guardan con
   * "ignorar duplicados", que no necesita permiso de actualización.
   */
  soloAlta?: boolean;
  aFila: (item: T) => Fila;
  desdeFila: (fila: Fila) => T;
};

const texto = (valor: unknown): string | null =>
  typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;

const nulo = <T,>(valor: T | null | undefined): T | null =>
  valor === null || valor === undefined ? null : valor;

const numero = (valor: unknown): number => {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const fecha = (valor: unknown): string => texto(valor) ?? new Date().toISOString();

const lista = <T,>(valor: unknown): T[] => (Array.isArray(valor) ? (valor as T[]) : []);

const spec = <T,>(definicion: Spec<T>): Spec<unknown> => definicion as unknown as Spec<unknown>;

/**
 * Orden pensado para respetar las referencias al crear filas
 * (catálogo → inventario → comercio → garantías → bitácoras).
 */
const ESPECIFICACIONES: Spec<unknown>[] = [
  spec<ProductType>({
    coleccion: "productTypes",
    tabla: "bodega_product_types",
    columnas: "id,key,name,mayorista_group,created_at",
    borrable: true,
    aFila: (t) => ({
      id: t.id,
      key: t.key,
      name: t.name,
      mayorista_group: t.mayoristaGroup,
      created_at: t.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      key: texto(f.key) ?? "",
      name: texto(f.name) ?? "Sin nombre",
      mayoristaGroup: (texto(f.mayorista_group) as ProductType["mayoristaGroup"]) ?? "celulares",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Brand>({
    coleccion: "brands",
    tabla: "bodega_brands",
    columnas: "id,name,created_at",
    borrable: true,
    aFila: (b) => ({ id: b.id, name: b.name, created_at: b.createdAt }),
    desdeFila: (f) => ({
      id: String(f.id),
      name: texto(f.name) ?? "Sin nombre",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Product>({
    coleccion: "products",
    tabla: "bodega_products",
    columnas: "id,sku,name,description,image_url,color_variants,categoria,technical_specs,brand_id,tipo_repuesto,min_stock,is_active,created_at,updated_at,control_started_at,control_started_by",
    borrable: true,
    aFila: (p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      description: nulo(p.description),
      image_url: nulo(p.imageUrl),
      technical_specs: p.technicalSpecs ?? {},
      color_variants: (p.colorVariants ?? []).map((variant) => ({
        color: variant.color,
        ...(variant.imageUrl ? { imageUrl: variant.imageUrl } : {}),
        ...(variant.swatchHex ? { swatchHex: variant.swatchHex } : {}),
      })),
      brand_id: nulo(p.brandId),
      categoria: nulo(p.categoria),
      tipo_repuesto: nulo(p.tipoRepuesto),
      min_stock: numero(p.minStock),
      is_active: p.isActive !== false,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      sku: texto(f.sku) ?? "",
      name: texto(f.name) ?? "Sin nombre",
      description: texto(f.description) ?? undefined,
      imageUrl: texto(f.image_url) ?? undefined,
      colorVariants: Array.isArray(f.color_variants) ? (f.color_variants as Product["colorVariants"]) : [],
      // Mantener los valores originales de la base para que el guardado optimista
      // compare contra la misma ficha y no contra texto ya normalizado en el cliente.
      technicalSpecs: getProductTechnicalSpecsForCategory(
        texto(f.categoria) ?? undefined,
        f.technical_specs as Product["technicalSpecs"],
        true,
        false,
      ),
      brandId: texto(f.brand_id) ?? undefined,
      categoria: (texto(f.categoria) as Product["categoria"]) ?? undefined,
      tipoRepuesto: (texto(f.tipo_repuesto) as Product["tipoRepuesto"]) ?? undefined,
      minStock: numero(f.min_stock),
      isActive: f.is_active !== false,
      createdAt: fecha(f.created_at),
      updatedAt: fecha(f.updated_at),
      // Solo lectura: el control físico las escribe con funciones propias del servidor.
      controlStartedAt: f.control_started_at ? fecha(f.control_started_at) : undefined,
      controlStartedBy: texto(f.control_started_by) ?? undefined,
    }),
  }),
  spec<Customer>({
    coleccion: "customers",
    tabla: "bodega_customers",
    columnas: "id,name,categoria_mayorista,tax_id,contact_name,email,phone,address,notes,is_active,created_at",
    borrable: true,
    aFila: (c) => ({
      id: c.id,
      name: c.name,
      categoria_mayorista: nulo(c.categoriaMayorista),
      tax_id: nulo(c.taxId),
      contact_name: nulo(c.contactName),
      email: nulo(c.email),
      phone: nulo(c.phone),
      address: nulo(c.address),
      notes: nulo(c.notes),
      is_active: c.isActive !== false,
      created_at: c.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      name: texto(f.name) ?? "Sin nombre",
      categoriaMayorista:
        (texto(f.categoria_mayorista) as Customer["categoriaMayorista"]) ?? undefined,
      taxId: texto(f.tax_id) ?? undefined,
      contactName: texto(f.contact_name) ?? undefined,
      email: texto(f.email) ?? undefined,
      phone: texto(f.phone) ?? undefined,
      address: texto(f.address) ?? undefined,
      notes: texto(f.notes) ?? undefined,
      isActive: f.is_active !== false,
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Order>({
    coleccion: "orders",
    tabla: "bodega_orders",
    columnas: "id,code,customer_id,status,order_date,delivery_date,notes,created_by,created_at,updated_at",
    borrable: true,
    aFila: (o) => ({
      id: o.id,
      code: o.code,
      customer_id: nulo(o.customerId),
      status: o.status,
      order_date: o.orderDate,
      delivery_date: nulo(o.deliveryDate),
      notes: nulo(o.notes),
      created_by: nulo(o.createdBy),
      created_at: o.createdAt,
      updated_at: o.updatedAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      code: texto(f.code) ?? "PED",
      customerId: texto(f.customer_id) ?? "",
      status: (texto(f.status) as Order["status"]) ?? "en_preparacion",
      // Solo la fecha de calendario: recortar el texto evita que el navegador reinterprete
      // la medianoche UTC con su propia hora local (ver src/lib/dates.ts).
      orderDate: soloFecha(f.order_date) ?? fecha(f.order_date),
      deliveryDate: soloFecha(f.delivery_date),
      notes: texto(f.notes) ?? undefined,
      createdBy: texto(f.created_by) ?? "",
      createdAt: fecha(f.created_at),
      updatedAt: fecha(f.updated_at),
    }),
  }),
  spec<OrderItem>({
    coleccion: "orderItems",
    tabla: "bodega_order_items",
    columnas: "id,order_id,product_id,quantity,unit_condition,color",
    borrable: true,
    aFila: (i) => ({
      id: i.id,
      order_id: i.orderId,
      product_id: nulo(i.productId),
      quantity: numero(i.quantity),
      unit_condition: nulo(i.condition),
      color: nulo(i.color),
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      orderId: String(f.order_id),
      productId: texto(f.product_id) ?? "",
      quantity: numero(f.quantity),
      condition: (texto(f.unit_condition) as OrderItem["condition"]) ?? undefined,
      color: texto(f.color) ?? undefined,
    }),
  }),
  spec<OrderItemUnit>({
    coleccion: "orderItemUnits",
    tabla: "bodega_order_item_units",
    columnas: "id,order_item_id,unit_id,created_at",
    borrable: true,
    // Igual que con receptionItems: en el orden en que se fueron serializando, no por un
    // identificador interno al azar.
    orden: "created_at",
    ordenAscendente: true,
    aFila: (u) => ({
      id: u.id,
      order_item_id: u.orderItemId,
      unit_id: nulo(u.unitId),
      created_at: u.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      orderItemId: String(f.order_item_id),
      unitId: texto(f.unit_id) ?? "",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Reception>({
    coleccion: "receptions",
    tabla: "bodega_receptions",
    columnas: "id,code,supplier_id,reference,status,received_at,confirmed_at,notes,created_by,created_at",
    borrable: true,
    aFila: (r) => ({
      id: r.id,
      code: r.code,
      supplier_id: nulo(r.supplierId),
      reference: nulo(r.reference),
      status: r.status,
      received_at: r.receivedAt,
      confirmed_at: nulo(r.confirmedAt),
      notes: nulo(r.notes),
      created_by: nulo(r.createdBy),
      created_at: r.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      code: texto(f.code) ?? "REC",
      supplierId: texto(f.supplier_id) ?? undefined,
      reference: texto(f.reference) ?? undefined,
      status: (texto(f.status) as Reception["status"]) ?? "captura",
      receivedAt: fecha(f.received_at),
      confirmedAt: texto(f.confirmed_at) ?? undefined,
      notes: texto(f.notes) ?? undefined,
      createdBy: texto(f.created_by) ?? "",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<ReceptionItem>({
    coleccion: "receptionItems",
    tabla: "bodega_reception_items",
    columnas: "id,reception_id,product_id,serial,color,unit_condition,created_at",
    borrable: true,
    // Se muestran en el orden en que se escanearon (no por un identificador interno al azar):
    // sin esto, cada vez que la pantalla se sincronizaba de nuevo con el servidor, la lista se
    // reordenaba sola y parecía que los seriales "se movían" o desaparecían.
    orden: "created_at",
    ordenAscendente: true,
    aFila: (i) => ({
      id: i.id,
      reception_id: i.receptionId,
      product_id: i.productId,
      serial: i.serial,
      unit_condition: i.condition,
      color: nulo(i.color),
      created_at: i.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      receptionId: String(f.reception_id),
      productId: texto(f.product_id) ?? "",
      serial: texto(f.serial) ?? "",
      color: texto(f.color) ?? undefined,
      condition: (texto(f.unit_condition) as ReceptionItem["condition"]) ?? "nuevo",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Unit>({
    coleccion: "units",
    tabla: "bodega_units",
    columnas: "id,product_id,serial,color,unit_condition,status,reception_id,location,notes,previous_serials,received_at,created_by,checked_at,checked_by",
    borrable: true,
    aFila: (u) => ({
      id: u.id,
      product_id: nulo(u.productId),
      serial: u.serial,
      color: nulo(u.color),
      unit_condition: u.condition,
      status: u.status,
      reception_id: nulo(u.receptionId),
      location: nulo(u.location),
      notes: nulo(u.notes),
      previous_serials: u.previousSerials ?? [],
      received_at: u.receivedAt,
      created_by: nulo(u.createdBy),
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      productId: texto(f.product_id) ?? "",
      serial: texto(f.serial) ?? "",
      color: texto(f.color) ?? undefined,
      condition: (texto(f.unit_condition) as Unit["condition"]) ?? "nuevo",
      status: (texto(f.status) as Unit["status"]) ?? "en_bodega",
      receptionId: texto(f.reception_id) ?? undefined,
      location: texto(f.location) ?? undefined,
      notes: texto(f.notes) ?? undefined,
      previousSerials: Array.isArray(f.previous_serials) ? f.previous_serials.filter((v): v is string => typeof v === "string") : [],
      receivedAt: fecha(f.received_at),
      createdBy: texto(f.created_by) ?? "",
      // Solo lectura: las marcas del control físico las escribe el servidor (no se envían en
      // aFila, así una escritura normal de la unidad nunca puede pisarlas).
      checkedAt: f.checked_at ? fecha(f.checked_at) : undefined,
      checkedBy: texto(f.checked_by) ?? undefined,
    }),
  }),
  spec<StockMovement>({
    coleccion: "movements",
    tabla: "bodega_movements",
    columnas: "id,product_id,unit_id,type,quantity,reference_type,reference_id,notes,created_by,created_at",
    // La interfaz toma los primeros N (getMovementRows): deben ser los más recientes.
    orden: "created_at",
    soloAlta: true,
    aFila: (m) => ({
      id: m.id,
      product_id: nulo(m.productId),
      unit_id: nulo(m.unitId),
      type: m.type,
      quantity: numero(m.quantity),
      reference_type: m.referenceType,
      reference_id: nulo(m.referenceId),
      notes: nulo(m.notes),
      created_by: nulo(m.createdBy),
      created_at: m.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      productId: texto(f.product_id) ?? "",
      unitId: texto(f.unit_id) ?? undefined,
      type: (texto(f.type) as StockMovement["type"]) ?? "ajuste",
      quantity: numero(f.quantity),
      referenceType:
        (texto(f.reference_type) as StockMovement["referenceType"]) ?? "manual",
      referenceId: texto(f.reference_id) ?? undefined,
      notes: texto(f.notes) ?? undefined,
      createdBy: texto(f.created_by) ?? "",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Technician>({
    coleccion: "tecnicos",
    tabla: "bodega_technicians",
    columnas: "id,nombre,activo,created_at",
    borrable: true,
    aFila: (t) => ({ id: t.id, nombre: t.nombre, activo: t.activo !== false, created_at: t.createdAt }),
    desdeFila: (f) => ({
      id: String(f.id),
      nombre: texto(f.nombre) ?? "Técnico",
      activo: f.activo !== false,
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<Warranty>({
    coleccion: "warranties",
    tabla: "bodega_warranties",
    columnas: "id,code,unit_id,product_id,customer_id,order_id,tecnico_id,reason,status,diagnostico,resolucion,replacement_unit_id,received_at,resolved_at,notes,imei_manual,referencia_manual,cliente_manual,fecha_venta_manual,reembolso_acordado,reembolso_monto,reembolso_metodo,reembolso_referencia,reembolso_pagado_at,created_by",
    borrable: true,
    aFila: (w) => ({
      id: w.id,
      code: w.code,
      unit_id: nulo(w.unitId),
      product_id: nulo(w.productId),
      customer_id: nulo(w.customerId),
      order_id: nulo(w.orderId),
      tecnico_id: nulo(w.tecnicoId),
      reason: w.reason,
      status: w.status,
      diagnostico: nulo(w.diagnostico),
      resolucion: nulo(w.resolucion),
      // Solo viaja cuando hay un reemplazo elegido: así guardar cualquier otra garantía no
      // depende de que esa columna ya exista en la base (la migración 0012).
      ...(w.replacementUnitId ? { replacement_unit_id: w.replacementUnitId } : {}),
      received_at: w.receivedAt,
      resolved_at: nulo(w.resolvedAt),
      notes: nulo(w.notes),
      imei_manual: nulo(w.imeiManual),
      referencia_manual: nulo(w.referenciaManual),
      cliente_manual: nulo(w.clienteManual),
      fecha_venta_manual: nulo(w.fechaVentaManual),
      reembolso_acordado: w.reembolsoAcordado === true,
      reembolso_monto: nulo(w.reembolsoMonto),
      reembolso_metodo: nulo(w.reembolsoMetodo),
      reembolso_referencia: nulo(w.reembolsoReferencia),
      reembolso_pagado_at: nulo(w.reembolsoPagadoAt),
      created_by: nulo(w.createdBy),
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      code: texto(f.code) ?? "GAR",
      unitId: texto(f.unit_id) ?? undefined,
      productId: texto(f.product_id) ?? undefined,
      customerId: texto(f.customer_id) ?? undefined,
      orderId: texto(f.order_id) ?? undefined,
      tecnicoId: texto(f.tecnico_id) ?? undefined,
      reason: texto(f.reason) ?? "",
      status: (texto(f.status) as Warranty["status"]) ?? "recibido",
      diagnostico: texto(f.diagnostico) ?? undefined,
      resolucion: (texto(f.resolucion) as Warranty["resolucion"]) ?? undefined,
      replacementUnitId: texto(f.replacement_unit_id) ?? undefined,
      receivedAt: fecha(f.received_at),
      resolvedAt: texto(f.resolved_at) ?? undefined,
      notes: texto(f.notes) ?? undefined,
      imeiManual: texto(f.imei_manual) ?? undefined,
      referenciaManual: texto(f.referencia_manual) ?? undefined,
      clienteManual: texto(f.cliente_manual) ?? undefined,
      fechaVentaManual: texto(f.fecha_venta_manual) ?? undefined,
      reembolsoAcordado: f.reembolso_acordado === true,
      reembolsoMonto: f.reembolso_monto == null ? undefined : numero(f.reembolso_monto),
      reembolsoMetodo: texto(f.reembolso_metodo) ?? undefined,
      reembolsoReferencia: texto(f.reembolso_referencia) ?? undefined,
      reembolsoPagadoAt: texto(f.reembolso_pagado_at) ?? undefined,
      createdBy: texto(f.created_by) ?? "",
    }),
  }),
  spec<WarrantyEvent>({
    coleccion: "warrantyEvents",
    tabla: "bodega_warranty_events",
    columnas: "id,warranty_id,status,notes,created_by,created_at",
    // Historial: la base (migración 0013) solo permite agregar. Nunca se modifica ni se borra.
    soloAlta: true,
    borrable: false,
    aFila: (e) => ({
      id: e.id,
      warranty_id: e.warrantyId,
      status: e.status,
      notes: nulo(e.notes),
      created_by: nulo(e.createdBy),
      created_at: e.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      warrantyId: String(f.warranty_id),
      status: (texto(f.status) as WarrantyEvent["status"]) ?? "recibido",
      notes: texto(f.notes) ?? undefined,
      createdBy: texto(f.created_by) ?? "",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<SerialPrevio>({
    coleccion: "serialesPrevios",
    tabla: "bodega_previous_serials",
    columnas: "id,serial,referencia,cliente,fecha_venta,archivo_origen,hoja_origen,fila_origen,notas,created_by,created_at",
    borrable: true,
    aFila: (s) => ({
      id: s.id,
      serial: s.serial,
      referencia: nulo(s.referencia),
      cliente: nulo(s.cliente),
      fecha_venta: nulo(s.fechaVenta),
      archivo_origen: nulo(s.archivoOrigen),
      hoja_origen: nulo(s.hojaOrigen),
      fila_origen: nulo(s.filaOrigen),
      notas: nulo(s.notas),
      created_by: nulo(s.createdBy),
      created_at: s.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      serial: texto(f.serial) ?? "",
      referencia: texto(f.referencia) ?? undefined,
      cliente: texto(f.cliente) ?? undefined,
      fechaVenta: texto(f.fecha_venta) ?? undefined,
      archivoOrigen: texto(f.archivo_origen) ?? undefined,
      hojaOrigen: texto(f.hoja_origen) ?? undefined,
      filaOrigen: f.fila_origen === null || f.fila_origen === undefined
        ? undefined
        : numero(f.fila_origen),
      notas: texto(f.notas) ?? undefined,
      createdBy: texto(f.created_by) ?? "",
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<User>({
    coleccion: "users",
    tabla: "bodega_profiles",
    columnas: "id,email,full_name,role,is_active,created_at",
    // El perfil no se borra desde la app: las cuentas se activan o desactivan.
    borrable: false,
    aFila: (u) => ({
      id: u.id,
      email: u.email,
      full_name: nulo(u.fullName),
      role: u.role,
      is_active: u.isActive !== false,
      created_at: u.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      email: texto(f.email) ?? "",
      fullName: texto(f.full_name) ?? texto(f.email) ?? "",
      role: f.role === "admin" ? "admin" : "bodeguero",
      isActive: f.is_active !== false,
      createdAt: fecha(f.created_at),
    }),
  }),
  spec<AuditLog>({
    coleccion: "auditLogs",
    tabla: "bodega_audit_logs",
    columnas: "id,user_id,user_email,action,entity,entity_id,details,created_at",
    tope: 500,
    orden: "created_at",
    soloAlta: true,
    aFila: (a) => ({
      id: a.id,
      user_id: nulo(a.userId),
      user_email: nulo(a.userEmail),
      action: a.action,
      // Persist the product-type entity using the database's snake_case identifier.
      entity: a.entity === "productType" ? "product_type" : a.entity,
      entity_id: nulo(a.entityId),
      details: nulo(a.details),
      created_at: a.createdAt,
    }),
    desdeFila: (f) => ({
      id: String(f.id),
      userId: texto(f.user_id) ?? "",
      userEmail: texto(f.user_email) ?? "",
      action: (texto(f.action) as AuditLog["action"]) ?? "update",
      // Accept the normalized identifier and legacy camelCase rows from older open tabs.
      entity: texto(f.entity) === "product_type" || texto(f.entity) === "productType"
        ? "productType"
        : (texto(f.entity) as AuditLog["entity"]) ?? "session",
      entityId: texto(f.entity_id) ?? undefined,
      details: texto(f.details) ?? undefined,
      createdAt: fecha(f.created_at),
    }),
  }),
];

const columnasDe = (collection: Coleccion): string => {
  const spec = ESPECIFICACIONES.find(s => s.coleccion === collection);
  if (!spec) throw new Error("Colección desconocida");
  return spec.columnas;
};

// Las tablas no acotadas tienen un UUID primario indexado e inmutable.
// Un cursor por ID permite saltar las filas ya leídas sin OFFSET. Los grupos
// cronológicos se ordenan una sola vez en memoria al terminar. La auditoría
// conserva el ORDER BY del servidor y su tope (500), no un subconjunto al azar.
const PAGE_SIZE = 1000;
const UUID_CURSOR = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const leerColeccion = async (s: Spec<unknown>, onPage: ((count: number) => void) | undefined, signal: AbortSignal): Promise<unknown[]> => {
  const filas: Fila[] = [];
  const limited = s.tope !== undefined;
  let cursor: string | undefined;
  for (;;) {
    if (signal.aborted) throw new Error("Descarga de inventario cancelada");
    const size = limited ? Math.min(PAGE_SIZE, s.tope! - filas.length) : PAGE_SIZE;
    if (size <= 0) break;
    let consulta = nube.from(s.tabla).select(s.columnas);
    if (limited && s.orden) consulta = consulta.order(s.orden, { ascending: s.ordenAscendente ?? false });
    consulta = consulta.order("id", { ascending: true });
    if (cursor) consulta = consulta.gt("id", cursor);
    const { data, error } = await consulta.abortSignal(signal).range(0, size - 1);
    if (signal.aborted) throw new Error("Descarga de inventario cancelada");
    if (error) throw new Error(`No se pudo leer ${s.tabla}: ${error.message}`);
    if (!Array.isArray(data) || data.length > size) throw new Error(`Página inválida de ${s.tabla}`);
    const pagina = data as Fila[];
    // Validar cada página que participa en la paginación por cursor, incluida la
    // última: un cursor repetido, desordenado o inválido no puede publicar una
    // descarga parcial ni hacer que el bucle siga solicitando la misma página.
    if (cursor || (pagina.length === size && (!limited || filas.length + size < s.tope!))) {
      let previous = cursor;
      for (const row of pagina) {
        const id = row?.id;
        if (typeof id !== "string" || !UUID_CURSOR.test(id) || (previous !== undefined && id <= previous)) {
          throw new Error(`Cursor de paginación inválido en ${s.tabla}`);
        }
        previous = id;
      }
      cursor = previous;
    }
    filas.push(...pagina);
    onPage?.(pagina.length);
    if (pagina.length < size || (limited && filas.length >= s.tope!)) break;
  }
  if (!limited && s.orden === "created_at") {
    const ordered = sortRowsByCreatedAt(filas, s.ordenAscendente === true);
    if (!ordered) throw new Error(`Fecha inválida en ${s.tabla}`);
    return ordered;
  }
  return filas;
};

const leerAjustes = async (signal: AbortSignal): Promise<Db["settings"]> => {
  const { data, error } = await nube
    .from("bodega_settings")
    .select("company_name")
    .eq("id", "default")
    .abortSignal(signal)
    .maybeSingle();
  if (signal.aborted) throw new Error("Descarga de inventario cancelada");
  if (error) {
    console.error(`No se pudieron leer los ajustes: ${error.message}`);
    return { companyName: "Bodega 6A" };
  }
  const fila = (data ?? {}) as Fila;
  return { companyName: texto(fila.company_name) ?? "Bodega 6A" };
};

export interface SerialSnapshot {
  unit: Unit;
  product: Product;
  assignments: OrderItemUnit[];
  lines: OrderItem[];
  orders: Order[];
}

const SERIAL_SNAPSHOT_SELECT = `${columnasDe("units")},product:bodega_products!bodega_units_product_id_fkey(${columnasDe("products")}),assignments:bodega_order_item_units!bodega_order_item_units_unit_id_fkey(${columnasDe("orderItemUnits")},line:bodega_order_items!bodega_order_item_units_order_item_id_fkey(${columnasDe("orderItems")},order:bodega_orders!bodega_order_items_order_id_fkey(${columnasDe("orders")})))`;

/** Límite compartido con los avisos entre pestañas; los lotes grandes mantienen
 * la resincronización completa existente. */
export const SERIAL_SNAPSHOT_BATCH_LIMIT = 12;

const convertirSerialSnapshot = (data: unknown): SerialSnapshot => {
  const row = data as Fila;
  if (!row.product || !Array.isArray(row.assignments)) throw new Error("Respuesta incompleta del IMEI");
  const convert = <T,>(collection: Coleccion, value: unknown): T => {
    const spec = ESPECIFICACIONES.find((s) => s.coleccion === collection);
    if (!spec || !value || typeof value !== "object") throw new Error("Vínculo de inventario incompleto");
    return spec.desdeFila(value as Fila) as T;
  };
  const assignments: OrderItemUnit[] = [];
  const lines: OrderItem[] = [];
  const orders: Order[] = [];
  for (const value of row.assignments as Fila[]) {
    const line = value.line as Fila | null;
    if (!line || !line.order) throw new Error("Vínculo de pedido incompleto");
    assignments.push(convert<OrderItemUnit>("orderItemUnits", value));
    lines.push(convert<OrderItem>("orderItems", line));
    orders.push(convert<Order>("orders", line.order));
  }
  return { unit: convert<Unit>("units", row), product: convert<Product>("products", row.product),
    assignments, lines, orders };
};

/** Una sola consulta autenticada: unidad, referencia y vínculos actuales.
 * No usa el historial de salidas para decidir disponibilidad ni modifica stock.
 */
export const pullSerialSnapshot = async (serial: string): Promise<SerialSnapshot | null> => {
  const { data, error } = await nube.from("bodega_units")
    .select(SERIAL_SNAPSHOT_SELECT)
    .eq("serial", serial.trim()).maybeSingle();
  if (error) throw new Error("No se pudo verificar el IMEI: " + error.message);
  if (!data) return null;
  return convertirSerialSnapshot(data);
};

/** Consulta agrupada, estrictamente completa. Si falta un IMEI o un vínculo,
 * no se aplica una parte del lote: el llamador recupera la foto completa. */
export const pullSerialSnapshots = async (serials: string[]): Promise<SerialSnapshot[] | null> => {
  const requested = [...new Set(serials.map(serial => serial.trim()))];
  if (!requested.length || requested.some(serial => !serial) || requested.length > SERIAL_SNAPSHOT_BATCH_LIMIT) return null;
  if (requested.length === 1) {
    const snapshot = await pullSerialSnapshot(requested[0]);
    return snapshot ? [snapshot] : null;
  }
  const { data, error } = await nube.from("bodega_units")
    .select(SERIAL_SNAPSHOT_SELECT).in("serial", requested);
  if (error) throw new Error("No se pudo verificar el lote de IMEI: " + error.message);
  if (!Array.isArray(data) || data.length !== requested.length) return null;
  const rows = new Map<string, SerialSnapshot>();
  for (const row of data as Fila[]) {
    if (typeof row.serial !== "string" || !requested.includes(row.serial) || rows.has(row.serial)) return null;
    const snapshot = convertirSerialSnapshot(row);
    if (!snapshot.unit.id || snapshot.unit.serial !== row.serial) return null;
    rows.set(row.serial, snapshot);
  }
  return requested.map(serial => rows.get(serial)!);
};

type HistoryCollection = "movements" | "serialesPrevios";
type HistoryVersion = { count: number; token: string };
const CATALOG_COLLECTIONS = ["productTypes", "brands", "products", "customers", "tecnicos"] as const;
type CatalogCollection = (typeof CATALOG_COLLECTIONS)[number];
type VerifiedCollection = HistoryCollection | CatalogCollection;
type HistoryVersions = Record<HistoryCollection, HistoryVersion> & Partial<Record<CatalogCollection, HistoryVersion>>;
const VERIFIED_COLLECTIONS = ["movements", "serialesPrevios", ...CATALOG_COLLECTIONS] as const;
const isCatalog = (collection: Coleccion): collection is CatalogCollection =>
  (CATALOG_COLLECTIONS as readonly Coleccion[]).includes(collection);
const MAX_CATALOG_ROWS = 5000;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;

/** Cache only bounded JSON snapshots; never expose their nested values to the domain. */
const protectedCatalogRows = (rows: unknown[]): unknown[] | null => {
  if (rows.length > MAX_CATALOG_ROWS) return null;
  try {
    const encoder = new TextEncoder();
    let bytes = 2;
    const copies: unknown[] = [];
    for (const row of rows) {
      const json = JSON.stringify(row);
      if (typeof json !== "string") return null;
      bytes += encoder.encode(json).byteLength + 1;
      if (bytes > MAX_CATALOG_BYTES) return null;
      copies.push(JSON.parse(json));
    }
    return copies;
  } catch { return null; }
};
type BucketManifest = Record<string, HistoryVersion>;
type HistoryEntry = { version: HistoryVersion; rows: unknown[]; buckets?: BucketManifest };
type HistoryCache = Partial<Record<VerifiedCollection, HistoryEntry>>;
const historyCache = new WeakMap<AbortSignal, HistoryCache>();

const isHistory = (collection: Coleccion): collection is HistoryCollection =>
  collection === "movements" || collection === "serialesPrevios";

const sameHistoryVersion = (a?: HistoryVersion, b?: HistoryVersion): boolean =>
  Boolean(a && b && a.count === b.count && a.token === b.token);

const readHistoryVersions = async (signal: AbortSignal): Promise<HistoryVersions | null> => {
  if (signal.aborted) return null;
  try {
    const request = nube.rpc("nexora_history_fingerprints", {});
    const { data, error } = await (request.abortSignal?.(signal) ?? request);
    if (error || signal.aborted || !data || typeof data !== "object") return null;
    const versions = data as Partial<HistoryVersions>;
    for (const key of ["movements", "serialesPrevios"] as const) {
      const value = versions[key];
      if (!value || !Number.isSafeInteger(value.count) || value.count < 0 ||
        typeof value.token !== "string" || !/^[a-f0-9]{64}$/.test(value.token)) return null;
    }
    // Older servers return only histories. Missing or malformed optional
    // catalog versions disable reuse individually without blocking fresh reads.
    const validated: HistoryVersions = {
      movements: versions.movements!, serialesPrevios: versions.serialesPrevios!,
    };
    for (const key of CATALOG_COLLECTIONS) {
      const value = versions[key];
      if (validVersion(value)) validated[key] = value;
    }
    return validated;
  } catch {
    // Un RPC no instalado, una red transitoria o permisos diferentes nunca bloquean la lectura normal.
    return null;
  }
};

const completeHistoryRows = (rows: unknown[], version: HistoryVersion): boolean => {
  if (rows.length !== version.count) return false;
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object") return false;
    const id = (row as Fila).id;
    if (typeof id !== "string" || ids.has(id)) return false;
    ids.add(id);
  }
  return true;
};

type HistoryDelta = { version: HistoryVersion; buckets: BucketManifest; rows: unknown[] | null };

const validVersion = (value: unknown): value is HistoryVersion => {
  if (!value || typeof value !== "object") return false;
  const v = value as HistoryVersion;
  return Number.isSafeInteger(v.count) && v.count >= 0 &&
    typeof v.token === "string" && /^[a-f0-9]{64}$/.test(v.token);
};

const readHistoryDelta = async (collection: HistoryCollection, known: BucketManifest, expected: HistoryVersion, signal: AbortSignal): Promise<HistoryDelta | null> => {
  if (signal.aborted) return null;
  try {
    const p_known = Object.fromEntries(Object.entries(known).map(([key, value]) => [key, value.token]));
    const rpcName = collection === "movements" ? "nexora_movements_delta" : "nexora_previous_serials_delta";
    const request = nube.rpc(rpcName, { p_known });
    const { data, error } = await (request.abortSignal?.(signal) ?? request);
    if (error || signal.aborted || !validVersion(data) || !sameHistoryVersion(data, expected)) return null;
    const result = data as HistoryVersion & { buckets?: unknown; rows?: unknown };
    if (!result.buckets || typeof result.buckets !== "object" || Array.isArray(result.buckets)) return null;
    const buckets = result.buckets as BucketManifest;
    let count = 0;
    for (const [key, version] of Object.entries(buckets)) {
      if (!/^[a-f0-9]{2}$/.test(key) || !validVersion(version) || version.count === 0) return null;
      count += version.count;
    }
    if (count !== expected.count || (result.rows !== null && (!Array.isArray(result.rows) || result.rows.length > 1000))) return null;
    return { version: expected, buckets, rows: result.rows as unknown[] | null };
  } catch { return null; }
};

const bucketOf = (row: unknown): string | undefined => {
  if (!row || typeof row !== "object") return undefined;
  const id = (row as Fila).id;
  return typeof id === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)
    ? id.slice(0, 2) : undefined;
};

const rowsMatchBuckets = (rows: unknown[], buckets: BucketManifest, expected: HistoryVersion): boolean => {
  if (!completeHistoryRows(rows, expected)) return false;
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const key = bucketOf(row);
    if (!key || !buckets[key]) return false;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.entries(buckets).every(([key, version]) => counts[key] === version.count);
};

// PostgreSQL conserva hasta seis decimales en timestamptz; Date.parse conserva tres.
const rowTimestamp = (row: unknown): { millis: number; remainder: number } | null => {
  const value = (row as Fila).created_at;
  if (typeof value !== "string") return null;
  const match = value.match(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}(?::?\d{2})?)$/);
  if (!match) return null;
  const normalized = value.replace(/([+-]\d{2})$/, "$1:00");
  const millis = Date.parse(normalized);
  if (!Number.isFinite(millis)) return null;
  return { millis, remainder: Number((match[1] ?? "").padEnd(6, "0").slice(3)) };
};

const compareId = (a: unknown, b: unknown) => {
  const x = String((a as Fila).id), y = String((b as Fila).id);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** El desempate UUID y los microsegundos reproducen el orden ORIGINAL de SQL. */
const sortRowsByCreatedAt = (rows: unknown[], ascending: boolean): unknown[] | null => {
  const dated = rows.map(row => ({ row, time: rowTimestamp(row) }));
  if (dated.some(item => item.time === null)) return null;
  const direction = ascending ? 1 : -1;
  dated.sort((a, b) => direction * (a.time!.millis - b.time!.millis ||
    a.time!.remainder - b.time!.remainder) || compareId(a.row, b.row));
  return dated.map(item => item.row);
};

const mergeHistoryDelta = (collection: HistoryCollection, entry: HistoryEntry, delta: HistoryDelta): unknown[] | null => {
  if (!entry.buckets || !delta.rows || !rowsMatchBuckets(entry.rows, entry.buckets, entry.version)) return null;
  // Una partición que desaparece también se elimina; las demás se reemplazan enteras.
  const unchanged = (key: string) => sameHistoryVersion(entry.buckets?.[key], delta.buckets[key]);
  const kept = entry.rows.filter(row => { const key = bucketOf(row); return key && unchanged(key); });
  if (delta.rows.some(row => { const key = bucketOf(row); return !key || !delta.buckets[key] || unchanged(key); })) return null;
  const merged = [...kept, ...delta.rows];
  if (!rowsMatchBuckets(merged, delta.buckets, delta.version)) return null;
  if (collection === "serialesPrevios") return merged.sort(compareId);
  return sortRowsByCreatedAt(merged, false);
};

/** Progreso observado de la descarga, no estima el número total de filas ni el tiempo. */
export type InventoryLoadProgress = {
  completed: number;
  total: number;
  receivedRows: number;
  readingSettings: boolean;
};

/** Carga completa del inventario desde el servidor. El observador es opcional. */
export const pullDb = async (onProgress?: (progress: InventoryLoadProgress) => void, sessionSignal?: AbortSignal, diagnostic?: StartupRecorder, scope: DownloadScope = "full"): Promise<Db> => {
  const db = emptyDb();
  const specifications = ESPECIFICACIONES.filter(spec => collectionInScope(scope, spec.coleccion));
  const destino = db as unknown as Record<string, unknown>;
  let completed = 0;
  let receivedRows = 0;
  let readingSettings = false;
  const controller = new AbortController();
  const signal = controller.signal;
  const cancel = () => controller.abort();
  if (sessionSignal?.aborted) cancel();
  else sessionSignal?.addEventListener("abort", cancel, { once: true });
  const report = () => {
    if (!signal.aborted) onProgress?.({ completed, total: specifications.length, receivedRows, readingSettings });
  };
  try {
    if (signal.aborted) throw new Error("Descarga de inventario cancelada");
    report();
    // Cada apertura descarga las colecciones de su alcance y muestra
    // progreso real. Las huellas coincidentes permiten reutilizar historiales y
    // catálogos en refrescos posteriores de esa misma sesión.
    const cacheKey = sessionSignal;
    const cached = !onProgress && cacheKey ? historyCache.get(cacheKey) : undefined;
    // Las colecciones frescas no dependen de la huella: iniciar esas consultas
    // en paralelo con la verificación, sin añadir llamadas a Supabase.
    const beforePromise = cacheKey ? measureStartupStep(diagnostic, "history-before", () => readHistoryVersions(signal), signal) : null;
    if (signal.aborted) throw new Error("Descarga de inventario cancelada");
    const histories: Partial<Record<VerifiedCollection, { rows: unknown[]; reused: boolean; spec: Spec<unknown>; buckets?: BucketManifest }>> = {};
    await Promise.all(
      specifications.map(async (s) => {
        const key = isHistory(s.coleccion) || isCatalog(s.coleccion) ? s.coleccion : undefined;
        const before = key && beforePromise ? await beforePromise : null;
        if (signal.aborted) throw new Error("Descarga de inventario cancelada");
        const finish = diagnostic?.(`collection:${s.coleccion}`);
        let pages = 0, rows = 0;
        try {
          const entry = key && before ? cached?.[key] : undefined;
          const matches = Boolean(key && before && entry && sameHistoryVersion(entry.version, before[key]));
          const catalogCopy = matches && key && isCatalog(key) && entry ? protectedCatalogRows(entry.rows) : null;
          const reused = matches && (!key || !isCatalog(key) || catalogCopy !== null);
          let partial: unknown[] | null = null;
          let buckets = reused ? entry?.buckets : undefined;
          if (key && isHistory(key) && before && entry?.buckets && !reused) {
            const delta = await readHistoryDelta(key, entry.buckets, before[key], signal);
            if (delta) {
              partial = mergeHistoryDelta(key, entry, delta);
              if (partial) buckets = delta.buckets;
            }
          }
          const filas = reused && entry ? (catalogCopy ?? entry.rows) : partial ??
            await leerColeccion(s, onProgress || diagnostic ? count => {
              if (diagnostic) { pages++; rows += count; }
              if (onProgress) { receivedRows += count; report(); }
            } : undefined, signal);
          if (key && before?.[key]) histories[key] = { rows: filas, reused: reused || partial !== null, spec: s, buckets };
          // Las filas crudas de la caché no se exponen: se crean objetos de dominio nuevos.
          destino[s.coleccion] = filas.map((fila) => s.desdeFila(fila as Fila));
          completed += 1;
          report();
          finish?.(signal.aborted ? "cancelled" : "success", { pages, rows });
        } catch (error) {
          finish?.(signal.aborted ? "cancelled" : "error", { pages, rows });
          throw error;
        }
      }),
    );
    const before = await beforePromise;
    if (signal.aborted) throw new Error("Descarga de inventario cancelada");
    if (cacheKey) {
      const after = before ? await measureStartupStep(diagnostic, "history-after", () => readHistoryVersions(signal), signal) : null;
      if (signal.aborted) throw new Error("Descarga de inventario cancelada");
      const finishCache = diagnostic?.("history-cache");
      try {
        // Keep only untouched session-scoped entries from a previous partial read.
        const next: HistoryCache = scope === "full" ? {} : { ...historyCache.get(cacheKey) };
        for (const key of VERIFIED_COLLECTIONS) {
          if (!collectionInScope(scope, key)) continue;
          delete next[key];
          const history = histories[key];
          if (!history) continue;
          const version = after?.[key];
          const stable = Boolean(before && version && sameHistoryVersion(before[key], version));
          if (!stable && history.reused) {
            // Cambió durante la sincronización o no pudo comprobarse: volver a leerlo.
            const rows = await leerColeccion(history.spec, undefined, signal);
            destino[key] = rows.map((fila) => history.spec.desdeFila(fila as Fila));
          } else if (stable && version && completeHistoryRows(history.rows, version)) {
            if (isCatalog(key)) {
              const rows = protectedCatalogRows(history.rows);
              if (rows) next[key] = { version, rows };
              continue;
            }
            let buckets = history.buckets;
            if (!buckets && version.count > 0) {
              const manifest = await readHistoryDelta(key, {}, version, signal);
              if (manifest && rowsMatchBuckets(history.rows, manifest.buckets, version)) buckets = manifest.buckets;
            }
            next[key] = { version, rows: history.rows, buckets };
          }
        }
        // No persistir al disco ni compartir entre usuarios o sesiones.
        if (signal.aborted) throw new Error("Descarga de inventario cancelada");
        if (!historyCache.has(cacheKey)) {
          cacheKey.addEventListener("abort", () => historyCache.delete(cacheKey), { once: true });
        }
        historyCache.set(cacheKey, next);
        finishCache?.("success");
      } catch (error) {
        finishCache?.(signal.aborted ? "cancelled" : "error");
        throw error;
      }
    }
    if (scope !== "deferred") {
      readingSettings = true;
      report();
      db.settings = await measureStartupStep(diagnostic, "settings", () => leerAjustes(signal), signal);
    }
    return db;
  } finally {
    // Cancelar también las solicitudes HTTP hermanas que sigan en vuelo tras un fallo.
    cancel();
    sessionSignal?.removeEventListener("abort", cancel);
  }
};

/**
 * Los identificadores vacíos ("") del dominio viajan como NULL: en la base son
 * columnas uuid y una cadena vacía no es un identificador válido.
 */
const limpiarFila = (fila: Fila): Fila => {
  const salida: Fila = {};
  for (const [clave, valor] of Object.entries(fila)) {
    const esColumnaId = clave.endsWith("_id") || clave === "created_by";
    salida[clave] = esColumnaId && valor === "" ? null : valor;
  }
  return salida;
};

/**
 * Motivo técnico para el aviso genérico de guardado: así, cuando falla algo inesperado, la
 * pantalla dice por qué (permiso, columna, red…) en lugar de obligar a abrir la consola.
 */
export const detalleTecnico = (mensaje: unknown): string => {
  const texto = typeof mensaje === "string" ? mensaje.trim() : "";
  return texto ? ` (Motivo: ${texto.slice(0, 160)})` : "";
};

/**
 * Traduce un error del servidor a un aviso entendible. Las reglas de la base
 * (migración 0003) responden con mensajes propios cuando otro dispositivo se
 * adelantó, por ejemplo al asignar el mismo IMEI a dos pedidos a la vez.
 */
const traducirErrorServidor = (error: { message: string; code?: string }): DomainError => {
  const mensaje = error.message ?? "";
  if (mensaje.includes("BODEGA_CONFLICTO_CONCURRENCIA")) {
    return new DomainError("errors.saveFailed", { detalle: detalleTecnico("Otro usuario modificó este registro; actualiza la pantalla e inténtalo de nuevo") });
  }
  if (mensaje.includes("BODEGA_UNIDAD_YA_ASIGNADA")) {
    return new DomainError("errors.unitAlreadyAssigned");
  }
  const noDisponible = /BODEGA_UNIDAD_NO_DISPONIBLE:(.*)$/.exec(mensaje);
  if (noDisponible) {
    return new DomainError("errors.unitNotAvailable", { serial: noDisponible[1].trim() });
  }
  // 23505 = dato duplicado; 40P01 / 40001 = dos guardados se cruzaron y la base cortó uno.
  if (["23505", "40P01", "40001"].includes(error.code ?? "") || /duplicate key/i.test(mensaje)) {
    // Mismo mensaje que ya usa la validación al escanear: si dos escaneos del mismo serial se
    // cruzan (por ejemplo un lector que dispara dos veces con un solo movimiento), esa
    // validación en pantalla puede no alcanzar a atajar la segunda antes de guardarse; esta es
    // la última línea de defensa, y conviene que el aviso sea el mismo, no uno genérico de
    // "otro dispositivo" que aquí sería confuso (es el mismo dispositivo). El error de Postgres
    // siempre trae el nombre de la restricción/tabla en el texto, así que basta con mirarlo
    // (funciona tanto si se guardó por el camino atómico como por el de respaldo por tablas).
    if (mensaje.includes("reception_items")) {
      return new DomainError("errors.serialDuplicateInReception");
    }
    if (mensaje.includes("bodega_products_sku_normalized_uniq")) {
      return new DomainError("errors.skuDuplicated");
    }
    return new DomainError("errors.saveConflict");
  }
  return new DomainError("errors.saveFailed", { detalle: detalleTecnico(mensaje) });
};

const indexar = (db: Db, coleccion: Coleccion): Map<string, unknown> => {
  const items = lista<{ id: string }>((db as unknown as Record<string, unknown>)[coleccion]);
  return new Map(items.map((item) => [item.id, item]));
};

/** Un paso del guardado: agregar/modificar filas de una tabla, o borrarlas. */
export type Paso =
  | { op: "upsert"; tabla: string; solo_alta: boolean; filas: Fila[]; esperados?: Fila[]; nuevos?: string[] }
  | { op: "borrar"; tabla: string; ids: string[]; esperados?: Fila[] };

/**
 * Calcula QUÉ hay que guardar entre dos versiones del inventario, sin tocar el servidor.
 * El orden respeta las referencias entre tablas: primero se agrega/modifica (catálogo →
 * inventario → comercio → garantías → bitácoras), después se borra en orden inverso y,
 * al final, los ajustes.
 */
export const calcularPasos = (previo: Db, siguiente: Db): Paso[] => {
  const pasos: Paso[] = [];
  const bajas: Paso[] = [];

  // El historial de garantías es evidencia: solo se agregan eventos nuevos. Si una acción
  // intenta cambiar o quitar uno ya guardado, se corta aquí, antes de hablar con el servidor.
  const eventosDespues = indexar(siguiente, "warrantyEvents");
  for (const [id, evento] of indexar(previo, "warrantyEvents")) {
    const nuevo = eventosDespues.get(id);
    if (!nuevo || JSON.stringify(nuevo) !== JSON.stringify(evento)) {
      throw new DomainError("errors.warrantyHistoryLocked");
    }
  }

  for (const s of ESPECIFICACIONES) {
    const antes = indexar(previo, s.coleccion);
    const despues = indexar(siguiente, s.coleccion);

    const subir: Fila[] = [];
    const esperados: Fila[] = [];
    const nuevos: string[] = [];
    for (const [id, item] of despues) {
      const anterior = antes.get(id);
      if (!anterior || JSON.stringify(anterior) !== JSON.stringify(item)) {
        subir.push(s.aFila(item));
        if (anterior && !s.soloAlta) esperados.push(limpiarFila(s.aFila(anterior)));
        if (!anterior && !s.soloAlta) nuevos.push(id);
      }
    }
    if (subir.length > 0) {
      pasos.push({
        op: "upsert",
        tabla: s.tabla,
        solo_alta: s.soloAlta === true,
        filas: subir.map(limpiarFila),
        ...(esperados.length > 0 ? { esperados } : {}),
        ...(nuevos.length > 0 ? { nuevos } : {}),
      });
    }

    if (s.borrable) {
      const ids = [...antes.keys()].filter((id) => !despues.has(id));
      if (ids.length > 0) bajas.push({ op: "borrar", tabla: s.tabla, ids, esperados: ids.map((id) => limpiarFila(s.aFila(antes.get(id)))) });
    }
  }

  // Una recepción y un pedido Excel pueden confirmarse en la misma transacción.
  // El trigger de asignación exige que la unidad exista físicamente en la tabla
  // antes de insertar su vínculo al pedido. Mantener el orden habitual en los
  // demás flujos (en particular despacho y garantías).
  const pasoUnidades = pasos.find(p => p.op === "upsert" && p.tabla === "bodega_units");
  const pasoAsignaciones = pasos.find(p => p.op === "upsert" && p.tabla === "bodega_order_item_units");
  if (pasoUnidades?.op === "upsert" && pasoAsignaciones?.op === "upsert") {
    const altasUnidades = new Set(pasoUnidades.nuevos ?? []);
    const requiereRecepcionPrevia = pasoAsignaciones.filas.some(fila =>
      typeof fila.unit_id === "string" && altasUnidades.has(fila.unit_id),
    );
    if (requiereRecepcionPrevia) {
      // Recepción -> unidad -> asignación. Pedido y líneas ya están creados.
      const dependencias = pasos.filter(p => p.op === "upsert" &&
        ["bodega_receptions", "bodega_reception_items", "bodega_units"].includes(p.tabla));
      for (const dependencia of dependencias) pasos.splice(pasos.indexOf(dependencia), 1);
      pasos.splice(pasos.indexOf(pasoAsignaciones), 0, ...dependencias);
    }
  }

  pasos.push(...bajas.reverse());

  if (JSON.stringify(previo.settings) !== JSON.stringify(siguiente.settings)) {
    pasos.push({
      op: "upsert",
      tabla: "bodega_settings",
      solo_alta: false,
      esperados: [{ id: "default", company_name: previo.settings.companyName }],
      filas: [
        {
          id: "default",
          company_name: siguiente.settings.companyName,
        },
      ],
    });
  }

  return pasos;
};

/**
 * Guardado atómico OBLIGATORIO: todos los pasos viajan en UNA llamada a la función
 * `bodega_aplicar_cambios` (migración 0004) y la base los aplica en una sola transacción:
 * o se guarda todo o no se guarda nada. Si la función no existe, no entiende el formato,
 * el paquete es demasiado grande o la respuesta no confirma `ok: true`, el guardado se
 * rechaza: nunca se vuelve a guardar tabla por tabla, porque eso podría dejar datos a medias.
 */
const LIMITE_ATOMICO = 3_000_000; // operaciones normales
const LIMITE_RECEPCION_ATOMICA = 16_000_000; // recepciones grandes, nunca se parte

/** Amplía el límite exclusivamente para una confirmación completa de recepción.
 * El servidor sigue validando versiones, seriales, permisos y aplicando una transacción.
 */
const esConfirmacionRecepcion = (pasos: Paso[]): boolean => {
  const permitidas = new Set(["bodega_receptions", "bodega_reception_items",
    "bodega_units", "bodega_movements", "bodega_audit_logs"]);
  if (pasos.some((p) => !permitidas.has(p.tabla))) return false;
  const cabecera = pasos.find((p) => p.tabla === "bodega_receptions");
  const items = pasos.find((p) => p.tabla === "bodega_reception_items");
  const unidades = pasos.find((p) => p.tabla === "bodega_units");
  const movimientos = pasos.find((p) => p.tabla === "bodega_movements");
  if (cabecera?.op !== "upsert" || cabecera.filas.length !== 1 ||
      cabecera.esperados?.length !== 1 || cabecera.esperados[0].status !== "captura" ||
      cabecera.filas[0].status !== "confirmada" ||
      cabecera.esperados[0].id !== cabecera.filas[0].id ||
      items?.op !== "borrar" || !items.ids.length ||
      items.esperados?.length !== items.ids.length ||
      unidades?.op !== "upsert" || unidades.filas.length !== items.ids.length ||
      movimientos?.op !== "upsert" || movimientos.filas.length !== items.ids.length) return false;
  const id = cabecera.filas[0].id;
  return items.esperados.every((fila) => fila.reception_id === id) &&
    unidades.filas.every((fila) => fila.reception_id === id && fila.status === "en_bodega") &&
    movimientos.filas.every((fila) => fila.reference_id === id &&
      fila.reference_type === "recepcion" && fila.type === "entrada");
};

/** Solo para pruebas (se conserva por compatibilidad: ya no hay modos que reiniciar). */
export const reiniciarModoDeGuardado = () => undefined;

const funcionNoDisponible = (error: ErrorRemoto) =>
  ["PGRST202", "42883"].includes(error.code ?? "") ||
  /could not find the function|function .* does not exist/i.test(error.message ?? "");

/**
 * Cuando el navegador pierde una respuesta de red NO sabemos si PostgreSQL
 * alcanzó a confirmar la transacción. Las altas tienen UUID definidos antes
 * de enviarse, así que uno de ellos sirve como marcador de confirmación.
 * La RPC aplica todos los pasos de forma atómica: si ese UUID nuevo existe,
 * el guardado original quedó confirmado y NO debemos enviarlo otra vez.
 */
type MarcadorAlta = { tabla: string; id: string };
const marcadorDeAlta = (pasos: Paso[]): MarcadorAlta | null => {
  for (const paso of pasos) {
    if (paso.op !== "upsert" || paso.solo_alta || !paso.nuevos?.length) continue;
    const id = paso.nuevos[0];
    if (paso.filas.some((fila) => fila.id === id)) {
      return { tabla: paso.tabla, id };
    }
  }
  return null;
};

const esFalloTransporte = (error: ErrorRemoto): boolean =>
  /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(error.message ?? "");

/** No modifica nada: solo comprueba un UUID único generado para este guardado. */
const altaConfirmada = async (marca: MarcadorAlta | null): Promise<boolean> => {
  if (!marca) return false;
  try {
    const { data, error } = await nube.from(marca.tabla)
      .select("id").eq("id", marca.id).maybeSingle();
    return !error && Boolean(data) &&
      typeof data === "object" &&
      (data as { id?: unknown }).id === marca.id;
  } catch {
    return false;
  }
};

/** Sube al servidor solo lo que cambió entre dos versiones del inventario. */
export const pushDb = async (previo: Db, siguiente: Db, operation?: { actorId: string; key: string; storage: ReceiptStorage }): Promise<void> => {
  const pasos = calcularPasos(previo, siguiente);
  if (pasos.length === 0) return;

  const cambios = { version: 1, pasos };
  const longitud = JSON.stringify(cambios).length;
  const limite = longitud > LIMITE_ATOMICO && esConfirmacionRecepcion(pasos)
    ? LIMITE_RECEPCION_ATOMICA : LIMITE_ATOMICO;
  if (longitud > limite) {
    console.error("El guardado es demasiado grande para hacerlo en una sola transacción");
    throw new DomainError("errors.saveFailed", {
      detalle: detalleTecnico("paquete demasiado grande"),
    });
  }

  if (operation) {
    let outcome: Awaited<ReturnType<typeof saveWithOperationReceipt>>;
    try {
      outcome = await saveWithOperationReceipt(
        (name, args) => nube.rpc(name, args),
        operation.actorId, cambios, operation.storage, operation.key,
      );
    } catch (error) {
      throw new DomainError("errors.saveFailed", {
        detalle: detalleTecnico(error instanceof Error ? error.message : "No se pudo verificar el guardado."),
      });
    }
    if (outcome.status === "cancelled") throw traducirErrorServidor(outcome.error);
    return;
  }

  // Legacy callers retain the original guard. AppProvider uses persistent receipts.
  // Una caída momentánea puede perder solo la respuesta del servidor.
  // Comprobar el UUID primero evita duplicar la recepción cuando sí se guardó.
  const marca = marcadorDeAlta(pasos);
  const enviar = async (): Promise<{ data: unknown; error: ErrorRemoto | null }> => {
    try {
      return await nube.rpc("nexora_guardar_con_version", { p_cambios: cambios });
    } catch (fallo) {
      return { data: null, error: { message: fallo instanceof Error ? fallo.message : String(fallo) } };
    }
  };
  let { data, error } = await enviar();
  if (error && esFalloTransporte(error)) {
    if (await altaConfirmada(marca)) return;
    // Un solo reintento, siempre usando exactamente los mismos UUID y el mismo
    // paquete atómico; la función del servidor rechaza altas ya confirmadas.
    await new Promise((resolve) => setTimeout(resolve, 600));
    ({ data, error } = await enviar());
    if (error && await altaConfirmada(marca)) return;
    if (error && esFalloTransporte(error)) {
      throw new DomainError("errors.saveFailed", {
        detalle: detalleTecnico(
          "No se pudo verificar el guardado por un problema de conexión. Revisa la recepción antes de volver a escanear.",
        ),
      });
    }
  }
  if (error) {
    console.error(`No se pudo guardar: ${error.message}`);
    throw traducirErrorServidor(error);
  }
  // Solo cuenta como guardado si el servidor lo confirma de forma explícita.
  if (!data || (data as { ok?: unknown }).ok !== true) {
    console.error("El servidor no confirmó el guardado", data);
    throw new DomainError("errors.saveFailed", {
      detalle: detalleTecnico("el servidor no confirmó el guardado"),
    });
  }
};

/** Review a saved operation for the currently authenticated actor. The RPC checks the actor. */
export const recuperarOperacionPendiente = async (actorId: string, journal = currentOperationJournal(actorId)) => {
  return recoverOperationReceipt((name, args) => nube.rpc(name, args), actorId, journal.storage, journal.key);
};

/** Fila de una venta anterior importada desde Excel. */
export type RegistroImportacionVentaPrevia = {
  serial: string;
  referencia?: string;
  cliente?: string;
  fechaVenta?: string;
  archivoOrigen?: string;
  hojaOrigen?: string;
  filaOrigen?: number;
  notas?: string;
};

/** Resultado de una importación masiva de seriales previos confirmada por el servidor. */
export type ResultadoImportacionSerialesPreviosLote = {
  importados: number;
  duplicados: number;
  auditoria?: AuditLog;
};

/**
 * Importa hasta 20.000 seriales en una transacción del servidor. La base de datos
 * vuelve a validar el rol y aplica la deduplicación incluso frente a importaciones
 * simultáneas desde otros dispositivos.
 */
/**
 * Importa filas con sus metadatos originales. Cada lote se confirma en una sola
 * transacción y el servidor descarta seriales ya existentes en inventario, recepciones
 * pendientes o ventas previas.
 */
export const importarVentasPreviasEnLote = async (
  registros: RegistroImportacionVentaPrevia[],
): Promise<ResultadoImportacionSerialesPreviosLote> => {
  const valores = registros
    .map((registro) => ({
      serial: registro.serial.trim(),
      referencia: registro.referencia?.trim() || undefined,
      cliente: registro.cliente?.trim() || undefined,
      fechaVenta: /^\d{4}-\d{2}-\d{2}$/.test(registro.fechaVenta ?? "")
        ? registro.fechaVenta
        : undefined,
      archivoOrigen: registro.archivoOrigen?.trim() || undefined,
      hojaOrigen: registro.hojaOrigen?.trim() || undefined,
      filaOrigen: Number.isInteger(registro.filaOrigen) ? registro.filaOrigen : undefined,
      notas: registro.notas?.trim() || undefined,
    }))
    .filter((registro) => registro.serial.length > 0);

  if (valores.length > 20_000) {
    throw new DomainError("serialesPrevios.excelErrorTooMany");
  }
  if (valores.length === 0) return { importados: 0, duplicados: 0 };

  const { data, error } = await nube.rpc("nexora_importar_ventas_previas", {
    p_registros: valores,
  });

  if (error) {
    if (error.code === "42501" || error.message.includes("BODEGA_FORBIDDEN")) {
      throw new DomainError("errors.forbidden");
    }
    if (error.message.includes("BODEGA_SERIAL_PREVIOS_LIMITE")) {
      throw new DomainError("serialesPrevios.excelErrorTooMany");
    }
    throw new DomainError("errors.saveFailed", {
      detalle: detalleTecnico(error.message),
    });
  }

  if (!data || typeof data !== "object") throw new DomainError("errors.saveFailed");

  const respuesta = data as Fila;
  const importados = numero(respuesta.importados);
  const duplicados = numero(respuesta.duplicados);
  if (importados < 0 || duplicados < 0 || importados + duplicados !== valores.length) {
    throw new DomainError("errors.saveFailed");
  }

  let auditoria: AuditLog | undefined;
  if (respuesta.auditoria && typeof respuesta.auditoria === "object") {
    const fila = respuesta.auditoria as Fila;
    auditoria = {
      id: String(fila.id ?? ""),
      userId: texto(fila.userId) ?? "",
      userEmail: texto(fila.userEmail) ?? "",
      action: (texto(fila.action) as AuditLog["action"]) ?? "create",
      entity: (texto(fila.entity) as AuditLog["entity"]) ?? "serial_previo",
      entityId: texto(fila.entityId) ?? undefined,
      details: texto(fila.details) ?? undefined,
      createdAt: fecha(fila.createdAt),
    };
  }

  return { importados, duplicados, auditoria };
};

export const importarSerialesPreviosEnLote = async (
  seriales: string[],
  notas?: string,
): Promise<ResultadoImportacionSerialesPreviosLote> => {
  const valores = seriales.map((serial) => serial.trim()).filter(Boolean);
  if (valores.length > 20_000) {
    throw new DomainError("serialesPrevios.excelErrorTooMany");
  }
  if (valores.length === 0) {
    return { importados: 0, duplicados: 0 };
  }

  const { data, error } = await nube.rpc("nexora_importar_seriales_previos", {
    p_seriales: valores,
    p_notas: notas?.trim() || null,
  });

  if (error) {
    if (error.code === "42501" || error.message.includes("BODEGA_FORBIDDEN")) {
      throw new DomainError("errors.forbidden");
    }
    if (error.message.includes("BODEGA_SERIAL_PREVIOS_LIMITE")) {
      throw new DomainError("serialesPrevios.excelErrorTooMany");
    }
    throw new DomainError("errors.saveFailed", {
      detalle: detalleTecnico(error.message),
    });
  }

  if (!data || typeof data !== "object") {
    throw new DomainError("errors.saveFailed");
  }

  const respuesta = data as Fila;
  const importados = numero(respuesta.importados);
  const duplicados = numero(respuesta.duplicados);

  // El servidor devuelve solo el resumen: la pantalla se resincroniza después,
  // sin transferir otra vez las 20.000 filas en la respuesta del RPC.
  if (
    importados < 0 ||
    duplicados < 0 ||
    importados + duplicados !== valores.length
  ) {
    throw new DomainError("errors.saveFailed");
  }

  let auditoria: AuditLog | undefined;
  if (respuesta.auditoria && typeof respuesta.auditoria === "object") {
    const fila = respuesta.auditoria as Fila;
    auditoria = {
      id: String(fila.id ?? ""),
      userId: texto(fila.userId) ?? "",
      userEmail: texto(fila.userEmail) ?? "",
      action: (texto(fila.action) as AuditLog["action"]) ?? "create",
      entity: (texto(fila.entity) as AuditLog["entity"]) ?? "serial_previo",
      entityId: texto(fila.entityId) ?? undefined,
      details: texto(fila.details) ?? undefined,
      createdAt: fecha(fila.createdAt),
    };
  }

  return {
    importados,
    duplicados,
    auditoria,
  };
};

// ---------------------------------------------------------------------------
// Control físico de seriales (migración 0005)
//
// Estas operaciones NO pasan por pushDb: cada una llama a una función del servidor que solo
// toca las columnas del control y usa la hora del servidor. Así escanear nunca puede pisar
// el estado de una unidad (una escritura normal sube la fila completa).
// ---------------------------------------------------------------------------

/** Qué pasó al verificar un serial (lo decide el servidor con sus propios datos). */
export type ResultadoControl =
  | { resultado: "verificada" | "fuera_de_estado" | "ya_verificada"; unidad: Unit }
  | { resultado: "no_existe" | "liberada"; serial: string }
  | { resultado: "otro_producto"; serial: string; producto: string };

const traducirErrorControl = (error: ErrorRemoto): DomainError => {
  const mensaje = error.message ?? "";
  if (funcionNoDisponible(error)) return new DomainError("control.notAvailable");
  if (mensaje.includes("BODEGA_CONTROL_NO_ACTIVO")) return new DomainError("control.notActive");
  if (/BODEGA_CONTROL_(PRODUCTO|UNIDAD)_NO_EXISTE/.test(mensaje)) {
    return new DomainError("errors.notFound");
  }
  return new DomainError("errors.saveFailed", { detalle: detalleTecnico(mensaje) });
};

const llamarControl = async (funcion: string, args: Record<string, unknown>): Promise<Fila> => {
  const { data, error } = await nube.rpc(funcion, args);
  if (error) {
    console.error(`No se pudo ${funcion}: ${error.message}`);
    throw traducirErrorControl(error);
  }
  return (data ?? {}) as Fila;
};

const desdeFilaDe = <T,>(coleccion: Coleccion, fila: Fila): T => {
  const definicion = ESPECIFICACIONES.find((s) => s.coleccion === coleccion);
  if (!definicion) throw new Error(`Colección desconocida: ${coleccion}`);
  return definicion.desdeFila(fila) as T;
};

/** Inicia (o reinicia) el control físico de un producto. Devuelve el producto actualizado. */
export const controlIniciar = async (productId: string): Promise<Product> =>
  desdeFilaDe<Product>(
    "products",
    await llamarControl("bodega_control_iniciar", { p_product_id: productId }),
  );

/** Marca como verificado el equipo con ese serial/IMEI (lo que se escanea). */
export const controlMarcarSerial = async (
  productId: string,
  serial: string,
): Promise<ResultadoControl> => {
  const fila = await llamarControl("bodega_control_marcar_serial", {
    p_product_id: productId,
    p_serial: serial,
  });
  const resultado = texto(fila.resultado) as ResultadoControl["resultado"];
  if (fila.unidad) {
    return {
      resultado: resultado as "verificada" | "fuera_de_estado" | "ya_verificada",
      unidad: desdeFilaDe<Unit>("units", fila.unidad as Fila),
    };
  }
  if (resultado === "otro_producto") {
    return {
      resultado,
      serial: texto(fila.serial) ?? serial,
      producto: texto(fila.producto) ?? "",
    };
  }
  return { resultado: resultado as "no_existe" | "liberada", serial: texto(fila.serial) ?? serial };
};

/** Marca o desmarca a mano una unidad de la lista. Devuelve la unidad actualizada. */
export const controlMarcarUnidad = async (unitId: string, verificada: boolean): Promise<Unit> =>
  desdeFilaDe<Unit>(
    "units",
    await llamarControl("bodega_control_marcar_unidad", {
      p_unit_id: unitId,
      p_verificada: verificada,
    }),
  );

/** Cierra el control y deja el resumen en la auditoría. Devuelve el producto actualizado. */
export const controlFinalizar = async (productId: string, resumen: string): Promise<Product> =>
  desdeFilaDe<Product>(
    "products",
    await llamarControl("bodega_control_finalizar", {
      p_product_id: productId,
      p_resumen: resumen,
    }),
  );

/** Lee el perfil actual. A diferencia de leerPerfil, conserva los errores de red para no confundirlos con una cuenta inactiva. */
export const consultarPerfilSesion = async (userId: string, signal?: AbortSignal) => {
  let query = nube.from("bodega_profiles").select(columnasDe("users")).eq("id", userId);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (signal?.aborted) throw new Error("Verificación de sesión cancelada");
  if (error) {
    throw new Error(`No se pudo verificar el perfil: ${error.message}`);
  }
  return (data ?? null) as Fila | null;
};

/** Perfil del usuario autenticado (rol y estado) desde el backend. */
export const leerPerfil = async (userId: string) => {
  try {
    return await consultarPerfilSesion(userId);
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    console.error(`No se pudo leer el perfil: ${mensaje}`);
    return null;
  }
};

/** Cambio que llegó en vivo desde otro dispositivo. */
export type CambioRemoto = {
  coleccion: Coleccion | "settings";
  tipo: "guardar" | "borrar";
  id?: string;
  item?: unknown;
};

const ajustesDesdeFila = (fila: Fila): Db["settings"] => ({
  companyName: texto(fila.company_name) ?? "Bodega 6A",
});

/**
 * Escucha los cambios de todas las tablas del inventario. La bitácora solo se
 * escucha para administradores, que son quienes pueden leerla.
 */
export const suscribirCambios = (
  onCambio: (cambio: CambioRemoto) => void,
  opciones: {
    incluirAuditoria?: boolean;
    perfilUsuarioId?: string;
    alCambiarPerfil?: () => void;
    alEstado?: (estado: string) => void;
  } = {},
) => {
  let canal = supabase.channel("bodega-6a-tiempo-real");

  for (const s of ESPECIFICACIONES) {
    if (s.coleccion === "auditLogs" && !opciones.incluirAuditoria) continue;

    canal = canal.on(
      "postgres_changes",
      { event: "*", schema: "public", table: s.tabla },
      (payload) => {
        if (payload.eventType === "DELETE") {
          const id = (payload.old as Fila | null)?.id;
          if (typeof id === "string") onCambio({ coleccion: s.coleccion, tipo: "borrar", id });
          return;
        }
        const fila = payload.new as Fila | null;
        if (fila) onCambio({ coleccion: s.coleccion, tipo: "guardar", item: s.desdeFila(fila) });
      },
    );
  }

  canal = canal.on(
    "postgres_changes",
    { event: "*", schema: "public", table: "bodega_settings" },
    (payload) => {
      const fila = payload.new as Fila | null;
      if (fila) {
        onCambio({ coleccion: "settings", tipo: "guardar", item: ajustesDesdeFila(fila) });
      }
    },
  );

  // El perfil actualiza el rol/estado de la sesión sin esperar a recargar la página.
  // La verificación de respaldo por intervalo cubre eventos que RLS no entregue.
  if (opciones.perfilUsuarioId && opciones.alCambiarPerfil) {
    canal = canal.on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "bodega_profiles",
        filter: `id=eq.${opciones.perfilUsuarioId}`,
      },
      () => opciones.alCambiarPerfil?.(),
    );
  }

  canal.subscribe((estado, error) => {
    opciones.alEstado?.(estado);
    if (estado === "SUBSCRIBED") {
      console.log("Tiempo real conectado");
    } else if (estado === "CHANNEL_ERROR" || estado === "TIMED_OUT") {
      console.warn("No se pudo suscribir a los cambios en tiempo real.", { estado, error });
    }
  });

  return () => {
    void supabase.removeChannel(canal);
  };
};
