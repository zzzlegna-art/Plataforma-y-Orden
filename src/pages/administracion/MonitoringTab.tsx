import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { RefreshCw, Wifi, Database, Activity, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearOfficialUsageReading, monitoringSessionVersion, monitoringSnapshot, setOfficialUsageReading, subscribeMonitoringSession } from "@/lib/monitor-session";
import { EGRESS_LIMIT_BYTES, EGRESS_TARGET_BYTES, type UsageLevel } from "@/lib/egress-monitor";
import { STARTUP_LABELS } from "@/lib/startup-diagnostics";
import type { IncidentKind } from "@/lib/incident-journal";
import { formatCount, formatGB, formatLatency, formatMoment, formatTraffic, operationLabel, parseManualReading } from "./monitoring-format";
import "./monitoring.css";

const levels: Record<UsageLevel, string> = {
  "within-target": "Dentro del objetivo", warning: "Objetivo alcanzado", high: "Consumo alto",
  critical: "Consumo crítico", limit: "Límite alcanzado",
};
const incidentLabels: Record<IncidentKind, string> = {
  offline: "Sin conexión", network: "Red", access: "Acceso", conflict: "Conflicto",
  "rate-limit": "Límite de solicitudes", server: "Servidor", http: "Respuesta HTTP",
  module: "Carga de módulo", render: "Renderizado", operation: "Operación",
};
const realtimeLabels = { unknown: "Sin datos", connecting: "Conectando", connected: "Conectado", degraded: "Degradado", closed: "Cerrado" };
const pendingLabel = (value: boolean | null) => value === null ? "Sin datos" : value ? "Pendiente" : "Sin pendientes";

export function MonitoringTab() {
  const version = useSyncExternalStore(subscribeMonitoringSession, monitoringSessionVersion, monitoringSessionVersion);
  // Immediately discard snapshots and draft input on logout/account switch, even if the panel stays mounted.
  return <MonitoringSessionView key={version} />;
}

function MonitoringSessionView() {
  const [snapshot, setSnapshot] = useState(() => monitoringSnapshot());
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uncached, setUncached] = useState("");
  const [cached, setCached] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== "hidden") setSnapshot(monitoringSnapshot()); };
    const timer = window.setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  const { usage, egress, synchronization: sync, incidents, performance, startup } = snapshot;
  const startupTotal = startup.find(sample => sample.stage === "total");
  const startupStages = startup.filter(sample => sample.stage !== "total");
  const measured = performance.filter(item => item.count > 0);
  const request = performance.find(item => item.operation === "server-request");
  const budget = usage.status === "current";
  const statusText = usage.status === "unknown" ? "Sin lectura registrada" :
    usage.status === "expired" ? "Periodo finalizado" :
    usage.status === "stale" ? "Lectura de hace más de 24 horas" : levels[usage.level!];

  function saveReading(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reading = parseManualReading(uncached, cached, start, end, Date.now());
    if (!reading || !setOfficialUsageReading(reading)) {
      setMessage("");
      setError("Revisa los valores en GB y las fechas del periodo vigente, o vuelve a iniciar sesión.");
      return;
    }
    setError(""); setMessage("Lectura registrada en esta sesión.");
    setSnapshot(monitoringSnapshot());
  }
  function clearReading() {
    clearOfficialUsageReading();
    setUncached(""); setCached(""); setStart(""); setEnd(""); setMessage("Lectura eliminada."); setError("");
    setSnapshot(monitoringSnapshot());
  }

  return (
    <div className="nx-monitor">
      <div className="nx-monitor-toolbar">
        <p>Sesión actual de esta pestaña · Actualizado {formatMoment(snapshot.capturedAt)}</p>
        <Button variant="outline" type="button" onClick={() => setSnapshot(monitoringSnapshot())}><RefreshCw aria-hidden="true" />Actualizar</Button>
      </div>
      <dl className="nx-monitor-overview">
        <div><dt><Wifi aria-hidden="true" />Conexión del navegador</dt><dd data-tone={sync.online === false ? "danger" : sync.online === true ? "good" : "neutral"}>{sync.online === null ? "Sin datos" : sync.online ? "En línea" : "Sin conexión"}</dd><small>Realtime: {realtimeLabels[sync.realtime]}</small></div>
        <div><dt><Activity aria-hidden="true" />Respuesta del servidor</dt><dd>{formatLatency(request?.averageMs ?? null)}</dd><small>P95: {formatLatency(request?.p95Ms ?? null)}</small></div>
        <div><dt><Database aria-hidden="true" />Sincronización</dt><dd>{pendingLabel(sync.pending)}</dd><small>{formatCount(sync.syncing)} en curso · {formatCount(sync.saving)} guardados en curso</small></div>
        <div><dt><AlertTriangle aria-hidden="true" />Incidencias agrupadas</dt><dd>{formatCount(incidents.length)}</dd><small>Hasta 60 grupos recientes</small></div>
      </dl>

      <section className="nx-monitor-section" aria-label="Diagnóstico del inicio de sesión">
        <div className="nx-monitor-heading"><div><h3>Diagnóstico del inicio de sesión</h3><p>Desde la sesión reconocida hasta que el primer módulo está listo. No incluye la autenticación previa.</p></div><strong>{startupTotal ? formatLatency(startupTotal.durationMs) : "Sin medición"}</strong></div>
        {startupStages.length ? <><p className="nx-monitor-note">Las colecciones se descargan en paralelo: sus tiempos no se suman. Las filas y páginas son las recibidas durante esta descarga; las colecciones que se solicitan después del inicio no forman parte de esta medición (no equivalen a cero filas).</p><details className="nx-monitor-entry"><summary>Ver tiempos por etapa y colección</summary><div className="nx-monitor-table"><table><thead><tr><th scope="col">Etapa</th><th scope="col">Duración</th><th scope="col">Páginas</th><th scope="col">Filas</th><th scope="col">Estado</th></tr></thead><tbody>{startupStages.map(sample => <tr key={sample.stage}><th scope="row">{STARTUP_LABELS[sample.stage]}</th><td>{formatLatency(sample.durationMs)}</td><td>{sample.pages === undefined ? "—" : formatCount(sample.pages)}</td><td>{sample.rows === undefined ? "—" : formatCount(sample.rows)}</td><td>{({success:"Completada",error:"Error",cancelled:"Cancelada",offline:"Sin conexión"})[sample.outcome]}</td></tr>)}</tbody></table></div></details></> : <p className="nx-monitor-note">No hay etapas registradas de este inicio.</p>}
      </section>

      <section className="nx-monitor-section nx-monitor-budget" aria-label="Presupuesto mensual de tráfico">
        <div className="nx-monitor-heading"><div><h3>Presupuesto mensual de tráfico</h3><p>Egreso sin caché de la organización · Objetivo {formatGB(EGRESS_TARGET_BYTES)}</p></div><span className="nx-monitor-status" data-tone={budget ? usage.level === "within-target" ? "good" : usage.level === "warning" || usage.level === "high" ? "warning" : "danger" : "neutral"}>{statusText}</span></div>
        <div className="nx-monitor-budget-value">
          <strong>{usage.usedBytes === null ? "—" : formatGB(usage.usedBytes)}</strong><span>de {formatGB(EGRESS_LIMIT_BYTES)}</span>
        </div>
        {budget && usage.percent !== null ? (
          <><div className="nx-monitor-meter" role="progressbar" aria-label="Consumo del presupuesto sin caché" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, usage.percent)}><span data-level={usage.level} style={{ width: Math.min(100, usage.percent) + "%" }} /><i title="Objetivo de 3 GB" /></div>
          <div className="nx-monitor-budget-details"><span>{new Intl.NumberFormat("es-CO", { maximumFractionDigits: 1 }).format(usage.percent)}% utilizado</span><span>{formatGB(usage.remainingBytes!)} restantes</span></div></>
        ) : <p className="nx-monitor-note">No hay un saldo vigente verificable. Registra una lectura del periodo actual.</p>}
        {usage.reading ? <p className="nx-monitor-note">Lectura manual registrada: {formatMoment(usage.reading.observedAt)} · Periodo UTC: {new Date(usage.reading.periodStart).toISOString().slice(0,10)} a {new Date(usage.reading.periodEnd).toISOString().slice(0,10)} (fin exclusivo). Egreso con caché: {usage.reading.cachedBytes === null ? "Sin datos" : formatGB(usage.reading.cachedBytes)}.</p> : null}
        <details className="nx-monitor-entry">
          <summary>Registrar lectura de Supabase</summary>
          <p>Consulta el panel de uso de Supabase y copia los valores de egreso de su organización en GB. No es una consulta automática. Usa las fechas UTC de su periodo de facturación.</p>
          <form onSubmit={saveReading}>
            <div className="nx-monitor-fields">
              <div><Label htmlFor="nx-uncached">Egreso sin caché (GB)</Label><Input id="nx-uncached" inputMode="decimal" required value={uncached} onChange={e=>setUncached(e.target.value)} placeholder="0,00" /></div>
              <div><Label htmlFor="nx-cached">Egreso con caché (GB, opcional)</Label><Input id="nx-cached" inputMode="decimal" value={cached} onChange={e=>setCached(e.target.value)} placeholder="Sin datos" /></div>
              <div><Label htmlFor="nx-period-start">Inicio del periodo UTC</Label><Input id="nx-period-start" type="date" required value={start} onChange={e=>setStart(e.target.value)} /></div>
              <div><Label htmlFor="nx-period-end">Fin del periodo UTC (exclusivo)</Label><Input id="nx-period-end" type="date" required value={end} onChange={e=>setEnd(e.target.value)} /></div>
            </div>
            <div className="nx-monitor-actions"><Button type="submit">Registrar lectura</Button><Button type="button" variant="outline" onClick={clearReading}>Eliminar lectura</Button></div>
            {error ? <p role="alert" data-tone="danger">{error}</p> : null}
            {message ? <p role="status">{message}</p> : null}
          </form>
        </details>
        <p className="nx-monitor-note">Presupuesto de referencia, no bloqueo automático de Supabase. La lectura se elimina al cerrar o reiniciar la sesión.</p>
      </section>

      <section className="nx-monitor-section" aria-label="Tráfico observado">
        <div className="nx-monitor-heading"><div><h3>Tráfico observado en esta pestaña</h3><p>Tamaño declarado por las respuestas HTTP, no el consumo facturado.</p></div><strong>{egress.knownResponses ? formatTraffic(egress.declaredBytes) : "Sin datos"}</strong></div>
        <div className="nx-monitor-line"><span>{formatCount(egress.requests)} solicitudes</span><span>{formatCount(egress.knownResponses)} con tamaño · {formatCount(egress.unknownResponses)} sin tamaño</span></div>
        {egress.byModule.length ? <ul className="nx-monitor-list">{egress.byModule.map(group => <li key={group.module ?? "other"}><span>{operationLabel(group.module)}</span><span>{formatCount(group.requests)} solicitudes · {group.knownResponses ? formatTraffic(group.declaredBytes) : "Sin tamaño"}</span></li>)}</ul> : <p className="nx-monitor-note">Aún no se han registrado respuestas.</p>}
      </section>
      <section className="nx-monitor-section" aria-label="Estado de sincronización">
        <h3>Estado de sincronización</h3>
        <dl className="nx-monitor-facts">
          <div><dt>Desconexiones / reconexiones</dt><dd>{formatCount(sync.losses)} / {formatCount(sync.recoveries)}</dd></div>
          <div><dt>Fallos de Realtime</dt><dd>{formatCount(sync.realtimeFailures)}</dd></div>
          <div><dt>Recepción pendiente</dt><dd>{pendingLabel(sync.receiptPending)}</dd></div>
          <div><dt>Cambios pendientes</dt><dd>{pendingLabel(sync.pending)}</dd></div>
        </dl>
        <ul className="nx-monitor-list">{([{ name: "Inventario", data: sync.inventory }, { name: "Guardado", data: sync.save }, { name: "Recuperación de recepción", data: sync.receipt }]).map(({name,data}) => <li key={name}><div><strong>{name}</strong><small>Último éxito: {formatMoment(data.lastSuccessAt)}</small></div><div><span>{formatCount(data.successes)} correctas · {formatCount(data.errors)} errores</span><small>{formatCount(data.offline)} sin conexión · {formatCount(data.deferred)} aplazadas · {formatCount(data.cancellations)} canceladas</small></div></li>)}</ul>
      </section>
      <section className="nx-monitor-section" aria-label="Rendimiento por operación">
        <h3>Rendimiento por operación</h3>
        <p>Últimas 200 mediciones de la sesión. Latencia de operaciones exitosas; las solicitudes se miden hasta las cabeceras HTTP.</p>
        {measured.length ? <div className="nx-monitor-table"><table><thead><tr><th scope="col">Operación</th><th scope="col">Muestras</th><th scope="col">Promedio</th><th scope="col">P95</th><th scope="col">Errores</th><th scope="col">Sin conexión</th><th scope="col">Canceladas</th></tr></thead><tbody>{measured.map(item => <tr key={item.operation}><th scope="row">{operationLabel(item.operation)}</th><td>{formatCount(item.count)}</td><td>{formatLatency(item.averageMs)}</td><td>{formatLatency(item.p95Ms)}</td><td>{formatCount(item.errors)}</td><td>{formatCount(item.offline)}</td><td>{formatCount(item.cancelled)}</td></tr>)}</tbody></table></div> : <p className="nx-monitor-note">No hay mediciones todavía.</p>}
      </section>
      <section className="nx-monitor-section" aria-label="Incidencias recientes">
        <h3>Incidencias recientes</h3>
        {incidents.length ? <ul className="nx-monitor-list">{incidents.map(item => <li key={item.source + ":" + item.module + ":" + item.kind}><div><strong>{incidentLabels[item.kind]} · {operationLabel(item.source)}</strong><small>{operationLabel(item.module)} · {formatMoment(item.lastAt)}</small></div><div data-tone={item.severity === "error" ? "danger" : "warning"}>{formatCount(item.count)} · {item.severity === "error" ? "Error" : "Aviso"}</div></li>)}</ul> : <p className="nx-monitor-note">No hay incidencias registradas en esta sesión.</p>}
      </section>
    </div>
  );
}
