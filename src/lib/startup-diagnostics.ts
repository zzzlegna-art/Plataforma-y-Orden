import type { MonitorOutcome } from "./performance-monitor";

/** Fixed schema: no identifiers, payloads, URLs, errors or persisted information. */
export const STARTUP_LABELS = {
  total: "Inicio desde sesión reconocida",
  profile: "Consulta del perfil",
  inventory: "Descarga completa del inventario",
  "history-before": "Verificación previa de historiales",
  "collection:productTypes": "Tipos de producto",
  "collection:brands": "Marcas",
  "collection:products": "Productos",
  "collection:customers": "Clientes",
  "collection:orders": "Pedidos",
  "collection:orderItems": "Líneas de pedidos",
  "collection:orderItemUnits": "Seriales asignados",
  "collection:receptions": "Recepciones",
  "collection:receptionItems": "Líneas de recepciones",
  "collection:units": "Unidades",
  "collection:movements": "Movimientos",
  "collection:tecnicos": "Técnicos",
  "collection:warranties": "Garantías",
  "collection:warrantyEvents": "Eventos de garantía",
  "collection:serialesPrevios": "Seriales previos",
  "collection:users": "Usuarios",
  "collection:auditLogs": "Auditoría",
  "history-after": "Verificación posterior de historiales",
  "history-cache": "Preparación de caché de historiales",
  settings: "Ajustes",
  workspace: "Preparación del primer módulo",
} as const;
export type StartupStage = keyof typeof STARTUP_LABELS;
type Counts = Readonly<{ pages: number; rows: number }>;
export type StartupSample = Readonly<{
  stage: StartupStage;
  durationMs: number;
  outcome: MonitorOutcome;
  pages?: number;
  rows?: number;
}>;
export type StartupFinish = (outcome: MonitorOutcome, counts?: Counts) => boolean;
export type StartupRecorder = (stage: StartupStage) => StartupFinish;
const noop: StartupFinish = () => false;
const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function createStartupDiagnostics(clock = () => performance.now()) {
  let generation = 0;
  const samples = new Map<StartupStage, StartupSample>();
  const started = new Set<StartupStage>();
  const reset = () => { generation++; samples.clear(); started.clear(); };
  const recorder = (): StartupRecorder => {
    const current = generation;
    return stage => {
      if (current !== generation || !Object.prototype.hasOwnProperty.call(STARTUP_LABELS, stage) || started.has(stage)) return noop;
      let start: number;
      try { start = clock(); } catch { return noop; }
      if (!Number.isFinite(start)) return noop;
      started.add(stage);
      let finished = false;
      return (outcome, counts) => {
        if (finished || current !== generation) return false;
        finished = true;
        if (!["success", "error", "cancelled", "offline"].includes(outcome)) return false;
        let elapsed: number;
        try { elapsed = clock() - start; } catch { return false; }
        if (!Number.isFinite(elapsed) || elapsed < 0) return false;
        const sample: StartupSample = { stage, durationMs: Math.min(elapsed, 86400000), outcome,
          ...(stage.startsWith("collection:") && counts && validCount(counts.pages) && validCount(counts.rows)
            ? { pages: counts.pages, rows: counts.rows } : {}) };
        samples.set(stage, sample);
        return true;
      };
    };
  };
  return { reset, recorder, summary: () => (Object.keys(STARTUP_LABELS) as StartupStage[])
    .flatMap(stage => { const sample = samples.get(stage); return sample ? [{ ...sample }] : []; }) };
}

/** Observe existing work without adding an RPC, retry, storage, or polling. */
export function measureStartupStep<T>(record: StartupRecorder | undefined, stage: StartupStage, task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!record) return task();
  const finish = record(stage);
  return (async () => {
    try {
      const result = await task();
      finish(signal?.aborted ? "cancelled" : "success");
      return result;
    } catch (error) {
      finish(signal?.aborted ? "cancelled" : "error");
      throw error;
    }
  })();
}
