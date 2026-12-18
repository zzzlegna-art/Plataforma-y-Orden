import { expect, type Mock } from "vitest";

// Synthetic, rounded magnitudes from read-only table statistics, not customer data.
// The active reception case deliberately stresses a collection currently near zero.
const sizes = {
  bodega_product_types: 5, bodega_brands: 11, bodega_products: 100, bodega_customers: 30,
  bodega_orders: 100, bodega_order_items: 700, bodega_order_item_units: 6900,
  bodega_receptions: 180, bodega_reception_items: 0, bodega_units: 16200,
  bodega_movements: 28300, bodega_technicians: 3, bodega_warranties: 150,
  bodega_warranty_events: 400, bodega_previous_serials: 8300,
  bodega_profiles: 4, bodega_audit_logs: 8000,
} as const;
type Table = keyof typeof sizes;
// Column names only, from information_schema on 2026-12-18. No live row values.
const schema: Record<string, string> = {
  "bodega_audit_logs": "id,user_id,user_email,action,entity,entity_id,details,created_at",
  "bodega_brands": "id,name,created_at",
  "bodega_customers": "id,name,categoria_mayorista,tax_id,contact_name,email,phone,address,notes,is_active,created_at",
  "bodega_movements": "id,product_id,unit_id,type,quantity,reference_type,reference_id,notes,created_by,created_at",
  "bodega_order_item_units": "id,order_item_id,unit_id,created_at",
  "bodega_order_items": "id,order_id,product_id,quantity,unit_condition,color",
  "bodega_orders": "id,code,customer_id,status,order_date,delivery_date,notes,created_by,created_at,updated_at",
  "bodega_previous_serials": "id,serial,notas,created_by,created_at,referencia,cliente,fecha_venta,archivo_origen,hoja_origen,fila_origen",
  "bodega_product_types": "id,key,name,mayorista_group,created_at",
  "bodega_products": "id,sku,name,description,brand_id,categoria,tipo_repuesto,min_stock,is_active,created_at,updated_at,control_started_at,control_started_by,image_url,technical_specs,color_variants",
  "bodega_profiles": "id,email,full_name,role,is_active,created_at",
  "bodega_reception_items": "id,reception_id,product_id,serial,unit_condition,created_at,color",
  "bodega_receptions": "id,code,reference,status,received_at,confirmed_at,notes,created_by,created_at,supplier_id",
  "bodega_settings": "id,company_name,updated_at",
  "bodega_technicians": "id,nombre,activo,created_at",
  "bodega_units": "id,product_id,serial,unit_condition,status,reception_id,location,notes,received_at,created_by,checked_at,checked_by,color,device_email,previous_serials",
  "bodega_warranties": "id,code,unit_id,product_id,customer_id,order_id,tecnico_id,reason,status,diagnostico,resolucion,received_at,resolved_at,notes,imei_manual,referencia_manual,cliente_manual,fecha_venta_manual,created_by,replacement_unit_id,reembolso_acordado,reembolso_monto,reembolso_metodo,reembolso_referencia,reembolso_pagado_at",
  "bodega_warranty_events": "id,warranty_id,status,notes,created_by,created_at"
};
type Row = Record<string, unknown>;
export type Network = { name: string; rttMs: number; bytesPerMs: number };
export const profiles: Network[] = [
  { name: "normal-simulada", rttMs: 60, bytesPerMs: 1250 }, // 10 Mbps
  { name: "lenta-simulada", rttMs: 150, bytesPerMs: 250 }, // 2 Mbps
];
const date = "2026-12-01T10:00:00.000Z";
const uuid = (i: number) => "aa000000-0000-4000-8000-" + String(i + 1).padStart(12, "0");
const text = "Referencia sintética de validación";
const columnsFor = (columns: string, index: number): Row => Object.fromEntries(columns.split(",").map(key => {
  let value: unknown = null;
  if (key === "id") value = uuid(index);
  else if (key.endsWith("_id") || key === "created_by") value = uuid(index % 100);
  else if (key.endsWith("_at") || key.endsWith("_date")) value = date;
  else if (key === "serial") value = String(100000000000000 + index);
  else if (["name","nombre","description","notes","notas","referencia","cliente","details","reason"].includes(key)) value = text;
  else if (["key","sku","code"].includes(key)) value = "TEST-" + index;
  else if (key === "quantity") value = 1;
  else if (key === "status") value = "en_bodega";
  else if (key === "type") value = "entrada";
  else if (key === "unit_condition") value = "nuevo";
  else if (key === "reference_type") value = "recepcion";
  else if (key === "role") value = "admin";
  else if (["is_active","activo"].includes(key)) value = true;
  else if (["color_variants","previous_serials"].includes(key)) value = [];
  return [key, value];
}));

export type Trace = { name: string; pages: number; bytes: number; rows: number };
export const buildFixture = (mocks: { from: Mock; rpc: Mock }, network: Network, receptionRows: number, legacy = false) => {
  const counts = { ...sizes, bodega_reception_items: receptionRows };
  const trace: Trace[] = [];
  let linkAvailableAt = Date.now();
  const send = (name: string, data: unknown) => {
    // Model one shared downstream link: latency, then serialized JSON response bytes.
    // This is deliberately deterministic and uncompressed, not HTTP billed egress,
    // TCP simulation, database execution time, JS render time, or a production measurement.
    const bytes = Buffer.byteLength(JSON.stringify(data), "utf8");
    const rows = Array.isArray(data) ? data.length : 0;
    trace.push({ name, pages: 1, bytes, rows });
    const endAt = Math.max(Date.now() + network.rttMs, linkAvailableAt) + Math.ceil(bytes / network.bytesPerMs);
    linkAvailableAt = endAt;
    return new Promise<{ data: unknown; error: null }>(resolve => {
      setTimeout(() => resolve({ data, error: null }), endAt - Date.now());
    });
  };
  const versions = {
    movements: { count: counts.bodega_movements, token: "a".repeat(64) },
    serialesPrevios: { count: counts.bodega_previous_serials, token: "b".repeat(64) },
    productTypes: { count: counts.bodega_product_types, token: "c".repeat(64) },
    brands: { count: counts.bodega_brands, token: "d".repeat(64) },
    products: { count: counts.bodega_products, token: "e".repeat(64) },
    customers: { count: counts.bodega_customers, token: "f".repeat(64) },
    tecnicos: { count: counts.bodega_technicians, token: "1".repeat(64) },
  };
  mocks.rpc.mockImplementation((name: string) => {
    if (name === "nexora_history_fingerprints") return send(name, legacy ? { movements: versions.movements, serialesPrevios: versions.serialesPrevios } : versions);
    if (name === "nexora_movements_delta" || name === "nexora_previous_serials_delta") {
      const v = name === "nexora_movements_delta" ? versions.movements : versions.serialesPrevios;
      return send(name, { ...v, buckets: { aa: v }, rows: null });
    }
    throw new Error("RPC no previsto: " + name);
  });
  mocks.from.mockImplementation((name: string) => {
    let projection = "";
    let cursor = 0;
    const query = {
      select: (columns: string) => { projection = columns; return query; },
      order: () => query,
      eq: () => query,
      gt: (column: string, id: string) => {
        expect(column).toBe("id");
        cursor = Number(id.split("-").at(-1));
        return query;
      },
      abortSignal: () => query,
      range: (_start: number, end: number) => {
        if (!(name in counts)) throw new Error("Tabla no prevista: " + name);
        if (!legacy) expect(_start).toBe(0);
        const start = legacy ? _start : cursor;
        const remaining = counts[name as Table] - start;
        const selected = projection === "*" ? schema[name] : projection;
        if (!selected) throw new Error("Proyección no prevista: " + name);
        return send(name, Array.from({ length: Math.max(0, Math.min(remaining, end - _start + 1)) },
          (_, offset) => columnsFor(selected, start + offset)));
      },
      maybeSingle: () => {
        if (name !== "bodega_settings") throw new Error("Consulta no prevista: " + name);
        return send(name, projection === "*" ? { id: "default", company_name: "NEXORA TEST", updated_at: date } : { company_name: "NEXORA TEST" });
      },
    };
    return query;
  });
  return trace;
};

