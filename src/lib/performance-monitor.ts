/**
 * Fase 3.1: telemetría local, acotada y sin información de negocio.
 * Cada instancia pertenece a una sesión/pestaña. No hace I/O, no inicia
 * temporizadores y no registra rutas, URLs, mensajes ni identificadores.
 */
export const MONITOR_OPERATIONS = [
  "startup", "module-load", "server-read", "server-write",
  "synchronization", "recovery", "connection", "ui-error",
  "server-request", "login",
  "module-administracion", "module-clientes", "module-garantias", "module-garantia-detalle",
  "module-inventario", "module-producto-detalle", "module-panel", "module-pedidos",
  "module-pedido-nuevo", "module-pedido-rapido", "module-pedido-imagen", "module-pedido-detalle",
  "module-pedido-historico", "module-recuperacion", "module-recepciones", "module-recepcion-nueva",
  "module-seriales",
] as const;
export type MonitorOperation = typeof MONITOR_OPERATIONS[number];
export const MONITOR_OUTCOMES = ["success", "error", "cancelled", "offline"] as const;
export type MonitorOutcome = typeof MONITOR_OUTCOMES[number];

export const MONITOR_CAPACITY = 200;
const MAX_DURATION_MS = 86_400_000;
type Sample = Readonly<{
  operation: MonitorOperation;
  outcome: MonitorOutcome;
  durationMs: number;
}>;
export type MonitorSummary = Readonly<{
  operation: MonitorOperation;
  count: number;
  success: number;
  errors: number;
  cancelled: number;
  offline: number;
  averageMs: number | null;
  p95Ms: number | null;
}>;
export const createPerformanceMonitor = () => {
  let samples: Sample[] = [];
  let cursor = 0;
  let generation = 0;

  const record = (operation: MonitorOperation, outcome: MonitorOutcome, durationMs: number): boolean => {
    if (!MONITOR_OPERATIONS.includes(operation) || !MONITOR_OUTCOMES.includes(outcome) ||
        !Number.isFinite(durationMs) || durationMs < 0 || durationMs > MAX_DURATION_MS) return false;
    const sample: Sample = { operation, outcome, durationMs: Math.round(durationMs) };
    if (samples.length < MONITOR_CAPACITY) samples.push(sample);
    else {
      samples[cursor] = sample;
      cursor = (cursor + 1) % MONITOR_CAPACITY;
    }
    return true;
  };

  const begin = (operation: MonitorOperation, now: () => number = () => performance.now()) => {
    const startedGeneration = generation;
    let started = NaN;
    try { started = now(); } catch { /* Metrics never interrupt the caller. */ }
    let settled = false;
    return (outcome: MonitorOutcome): boolean => {
      if (settled || startedGeneration !== generation) return false;
      settled = true;
      try {
        if (!Number.isFinite(started)) return false;
        return record(operation, outcome, now() - started);
      } catch { return false; }
    };
  };

  const summary = (): MonitorSummary[] => MONITOR_OPERATIONS.map(operation => {
    const group = samples.filter(sample => sample.operation === operation);
    // Latency reflects completed successful operations only; failures remain counted.
    const times = group.filter(s => s.outcome === "success").map(s => s.durationMs).sort((a,b) => a-b);
    return {
      operation, count: group.length,
      success: times.length,
      errors: group.filter(s => s.outcome === "error").length,
      cancelled: group.filter(s => s.outcome === "cancelled").length,
      offline: group.filter(s => s.outcome === "offline").length,
      averageMs: times.length ? Math.round(times.reduce((sum,ms) => sum+ms,0)/times.length) : null,
      p95Ms: times.length ? times[Math.ceil(times.length*0.95)-1] : null,
    };
  });

  const reset = () => {
    samples = [];
    cursor = 0;
    generation += 1;
  };

  return { record, begin, summary, reset, size: () => samples.length };
};
export type PerformanceMonitor = ReturnType<typeof createPerformanceMonitor>;
