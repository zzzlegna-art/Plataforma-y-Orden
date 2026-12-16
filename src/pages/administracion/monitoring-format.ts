import type { MonitorOperation } from "@/lib/performance-monitor";
import type { UsageReading } from "@/lib/egress-monitor";

const operationLabels: Record<MonitorOperation, string> = {
  startup: "Arranque", "module-load": "Carga de módulo", "server-read": "Lectura del servidor",
  "server-write": "Guardado", synchronization: "Sincronización", recovery: "Recuperación",
  connection: "Conexión", "ui-error": "Interfaz", "server-request": "Respuesta del servidor", login: "Inicio de sesión",
  "module-administracion": "Administración", "module-clientes": "Clientes", "module-garantias": "Garantías",
  "module-garantia-detalle": "Detalle de garantía", "module-inventario": "Inventario",
  "module-producto-detalle": "Detalle de producto", "module-panel": "Panel",
  "module-pedidos": "Pedidos", "module-pedido-nuevo": "Nuevo pedido", "module-pedido-rapido": "Pedido rápido",
  "module-pedido-imagen": "Pedido desde imagen", "module-pedido-detalle": "Detalle de pedido",
  "module-pedido-historico": "Historial de pedidos", "module-recuperacion": "Recuperación de operaciones",
  "module-recepciones": "Recepciones", "module-recepcion-nueva": "Nueva recepción", "module-seriales": "Seriales",
};
export const operationLabel = (operation: MonitorOperation | null) => operation === null ? "Sin módulo asignado" : operationLabels[operation];
export const formatCount = (n: number) => new Intl.NumberFormat("es-CO").format(n);
export const formatLatency = (ms: number | null) => ms === null ? "—" : formatCount(ms) + " ms";
export const formatMoment = (ms: number | null) => ms === null ? "Sin registro" : new Date(ms).toLocaleString("es-CO");
export const formatGB = (bytes: number) => new Intl.NumberFormat("es-CO", { maximumFractionDigits: 9 }).format(bytes / 1e9) + " GB";
export const formatTraffic = (bytes: number) => bytes < 1000 ? formatCount(bytes) + " B" :
  new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(bytes / (bytes < 1e6 ? 1e3 : bytes < 1e9 ? 1e6 : 1e9)) +
  (bytes < 1e6 ? " kB" : bytes < 1e9 ? " MB" : " GB");

function parseGB(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,9})?$/.test(normalized)) return null;
  const bytes = Math.round(Number(normalized) * 1e9);
  return Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null;
}
function parseDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value ? date.getTime() : NaN;
}
/** Period boundaries are UTC calendar dates; end is exclusive. */
export function parseManualReading(uncached: string, cached: string, start: string, end: string, now: number): UsageReading | null {
  const uncachedBytes = parseGB(uncached);
  const cachedBytes = cached.trim() === "" ? null : parseGB(cached);
  const periodStart = parseDay(start), periodEnd = parseDay(end);
  if (uncachedBytes === null || (cached.trim() !== "" && cachedBytes === null) ||
      !Number.isFinite(periodStart) || !Number.isFinite(periodEnd) || !Number.isSafeInteger(now) ||
      periodStart > now || periodEnd <= now) return null;
  return { uncachedBytes, cachedBytes, periodStart, periodEnd, observedAt: now };
}
