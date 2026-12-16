import { MONITOR_OPERATIONS, type MonitorOperation } from "./performance-monitor";

export const INCIDENT_KINDS = ["offline", "network", "access", "conflict", "rate-limit", "server", "http", "module", "render", "operation"] as const;
export type IncidentKind = typeof INCIDENT_KINDS[number];
export type IncidentSeverity = "warning" | "error";
export const INCIDENT_CAPACITY = 60;
export type Incident = Readonly<{
  source: MonitorOperation;
  module: MonitorOperation | null;
  kind: IncidentKind;
  severity: IncidentSeverity;
  count: number;
  firstAt: number;
  lastAt: number;
}>;

export function classifyHttpIncident(status: number): IncidentKind {
  if (status === 401 || status === 403) return "access";
  if (status === 409) return "conflict";
  if (status === 429) return "rate-limit";
  if (status >= 500 && status <= 599) return "server";
  return "http";
}

/** Route labels only; no dynamic IDs, query parameters or raw paths are retained. */
export function moduleForPath(path: string): MonitorOperation | null {
  const rules: readonly [RegExp, MonitorOperation][] = [
    [/^\/panel\/?$/, "module-panel"],
    [/^\/administracion\/?$/, "module-administracion"],
    [/^\/clientes\/?$/, "module-clientes"],
    [/^\/recuperacion\/?$/, "module-recuperacion"],
    [/^\/seriales\/?$/, "module-seriales"],
    [/^\/recepcion\/?$/, "module-recepciones"],
    [/^\/recepcion\/nueva(?:\/[^/]+)?\/?$/, "module-recepcion-nueva"],
    [/^\/inventario\/?$/, "module-inventario"],
    [/^\/inventario\/[^/]+\/?$/, "module-producto-detalle"],
    [/^\/garantias\/?$/, "module-garantias"],
    [/^\/garantias\/[^/]+\/?$/, "module-garantia-detalle"],
    [/^\/pedidos\/?$/, "module-pedidos"],
    [/^\/pedidos\/nuevo\/?$/, "module-pedido-nuevo"],
    [/^\/pedidos\/rapido\/?$/, "module-pedido-rapido"],
    [/^\/pedidos\/imagen\/?$/, "module-pedido-imagen"],
    [/^\/pedidos\/historial\/[^/]+\/?$/, "module-pedido-historico"],
    [/^\/pedidos\/[^/]+\/?$/, "module-pedido-detalle"],
  ];
  return rules.find(([pattern]) => pattern.test(path))?.[1] ?? null;
}

export function createIncidentJournal(now: () => number = Date.now) {
  const entries = new Map<string, Incident>();
  let generation = 0;
  const begin = (source: MonitorOperation, module: MonitorOperation | null = null) => {
    const current = generation;
    let settled = false;
    return (kind: IncidentKind): boolean => {
      if (settled || current !== generation) return false;
      settled = true;
      if (!MONITOR_OPERATIONS.includes(source) || !INCIDENT_KINDS.includes(kind) ||
          (module !== null && (!MONITOR_OPERATIONS.includes(module) || !module.startsWith("module-") || module === "module-load"))) return false;
      let timestamp: number;
      try { timestamp = now(); } catch { return false; }
      if (!Number.isFinite(timestamp) || timestamp < 0) return false;
      const key = [source, module ?? "", kind].join(":");
      const previous = entries.get(key);
      const severity: IncidentSeverity = ["offline", "access", "conflict", "rate-limit"].includes(kind) ? "warning" : "error";
      const entry: Incident = { source, module, kind, severity,
        count: Math.min(Number.MAX_SAFE_INTEGER, (previous?.count ?? 0) + 1),
        firstAt: previous?.firstAt ?? timestamp,
        lastAt: Math.max(previous?.lastAt ?? timestamp, timestamp) };
      entries.delete(key);
      entries.set(key, entry);
      if (entries.size > INCIDENT_CAPACITY) {
        const oldest = entries.keys().next();
        if (!oldest.done) entries.delete(oldest.value);
      }
      return true;
    };
  };
  return {
    begin,
    summary: (): Incident[] => Array.from(entries.values()).reverse().map(entry => ({ ...entry })),
    reset: () => { generation += 1; entries.clear(); },
  };
}
