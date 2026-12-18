import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import { pullDb } from "./backend";
import { mergeDeferredCollections, type DownloadScope } from "./module-data";
import { createStartupDiagnostics } from "./startup-diagnostics";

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
type Row = Record<string, unknown>;
type Network = { name: string; rttMs: number; bytesPerMs: number };
const profiles: Network[] = [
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

type Trace = { name: string; pages: number; bytes: number; rows: number };
const buildFixture = (network: Network, receptionRows: number) => {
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
    if (name === "nexora_history_fingerprints") return send(name, versions);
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
        expect(_start).toBe(0);
        const remaining = counts[name as Table] - cursor;
        return send(name, Array.from({ length: Math.max(0, Math.min(remaining, end + 1)) },
          (_, offset) => columnsFor(projection, cursor + offset)));
      },
      maybeSingle: () => {
        if (name !== "bodega_settings") throw new Error("Consulta no prevista: " + name);
        return send(name, { company_name: "NEXORA TEST" });
      },
    };
    return query;
  });
  return trace;
};

const measure = async (scope: DownloadScope, trace: Trace[], session: AbortController) => {
  const start = Date.now();
  const first = trace.length;
  const diagnostic = createStartupDiagnostics(() => Date.now());
  const loading = pullDb(() => undefined, session.signal, diagnostic.recorder(), scope);
  await vi.runAllTimersAsync();
  const db = await loading;
  const requests = trace.slice(first);
  return { db, requests, stats: {
    durationMs: Date.now() - start,
    requests: requests.length,
    jsonBytes: requests.reduce((n, item) => n + item.bytes, 0),
    rows: requests.reduce((n, item) => n + item.rows, 0),
    collections: diagnostic.summary().filter(sample => sample.stage.startsWith("collection:")).length,
  } };
};

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("4.7 · comparación reproducible de descarga inicial y ampliación", () => {
  for (const network of profiles) {
    for (const receptionRows of [0, 1350]) {
      it("mide " + network.name + " con recepción de " + receptionRows + " filas sintéticas", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(date));
        const fullTrace = buildFixture(network, receptionRows);
        const complete = await measure("full", fullTrace, new AbortController());
        const trace = buildFixture(network, receptionRows);
        const session = new AbortController();
        const panel = await measure("panel", trace, session);
        const deferred = await measure("deferred", trace, session);

        expect(complete.stats.collections).toBe(17);
        expect(panel.stats.collections).toBe(13);
        expect(deferred.stats.collections).toBe(4);
        expect(panel.stats.requests).toBeLessThan(complete.stats.requests);
        expect(panel.stats.jsonBytes).toBeLessThan(complete.stats.jsonBytes);
        expect(panel.stats.durationMs).toBeLessThan(complete.stats.durationMs);
        const collectionRequests = (requests: Trace[]) => requests.filter(request => request.name.startsWith("bodega_"));
        const stats = (requests: Trace[]) => collectionRequests(requests).map(r => [r.name,r.rows,r.bytes].join(":")).sort();
        expect(stats([...panel.requests,...deferred.requests])).toEqual(stats(complete.requests));
        expect(mergeDeferredCollections(panel.db, deferred.db)).toEqual(complete.db);
        console.log("DATA_PHASE_47 " + JSON.stringify({
          profile: network.name, receptionRows, simulatedRttMs: network.rttMs,
          simulatedDownstreamMbps: network.bytesPerMs * 8 / 1000,
          full: complete.stats, panel: panel.stats, deferred: deferred.stats,
          savedInitialBytes: complete.stats.jsonBytes - panel.stats.jsonBytes,
          savedInitialRequests: complete.stats.requests - panel.stats.requests,
          simulatedInitialMsSaved: complete.stats.durationMs - panel.stats.durationMs,
          extraRequestsIfAllOpened: panel.stats.requests + deferred.stats.requests - complete.stats.requests,
        }));
        session.abort();
      }, 30000);
    }
  }
});
