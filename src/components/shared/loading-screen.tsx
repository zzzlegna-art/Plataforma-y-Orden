import { useEffect, useId, useState } from "react";
import { Check, Package, Database, Layers3, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BrandLogo } from "@/components/shared/brand-logo";
import type { InventoryLoadProgress } from "@/lib/backend";
import "./loading-screen-premium.css";

export type LoadingPhase = "connection" | "inventory" | "modules" | "finish";
const STEPS = [
  { phase: "connection", title: "Conectando", detail: "a la base de datos", icon: Database, headline: "Conectando con NEXORA…" },
  { phase: "inventory", title: "Cargando", detail: "inventario", icon: Package, headline: "" },
  { phase: "modules", title: "Preparando", detail: "módulos", icon: Layers3, headline: "Preparando módulos…" },
  { phase: "finish", title: "Finalizando", detail: "inicio", icon: ShieldCheck, headline: "Finalizando inicio…" },
] as const;

/** One indeterminate spinner. The stages reflect the startup work, never a timer. */
export const LoadingScreen = ({ message, phase = "connection", inventoryProgress }: { message: string; phase?: LoadingPhase; inventoryProgress?: InventoryLoadProgress }) => {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const current = STEPS.findIndex(step => step.phase === phase);
  const active = STEPS[current] ?? STEPS[0];
  const StageIcon = active.icon;
  const gradientId = useId();
  const measured = phase === "inventory" && inventoryProgress && inventoryProgress.total > 0 ? inventoryProgress : undefined;
  const arc = measured ? Math.max(0, Math.min(100, 100 * measured.completed / measured.total)) : undefined;
  const phaseDetail = phase === "connection" ? "Verificando sesión y permisos de acceso." : phase === "modules" ? "Abriendo el espacio de trabajo y el módulo inicial." : phase === "finish" ? "Confirmando que el espacio de trabajo está listo." : t(slow ? "app.loadingSlow" : "app.loadingHint");

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" aria-live="polite" aria-busy="true" className="nx-loading-premium nx-loading-emerald nx-loading-motion nx-loading-live" data-phase={phase} data-measured={measured ? "true" : "false"}>
      <div className="nx-loading-premium__waves" aria-hidden="true">
        <span /><span />
      </div>
      <div className="nx-loading-premium__card">
        <div className="nx-loading-premium__identity">
          <BrandLogo variant="stacked" className="nx-loading-premium__logo" />
          <span>Centro de operaciones</span>
        </div>
        <div className="nx-loading-premium__loader" aria-hidden="true">
          <svg className="nx-loading-motion__ring" viewBox="0 0 160 160" fill="none" focusable="false">
            <defs><linearGradient id={gradientId} x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stopColor="var(--load-mid)" stopOpacity=".22" /><stop offset="64%" stopColor="var(--load-mid)" /><stop offset="100%" stopColor="var(--load-highlight)" /></linearGradient></defs>
            <circle className="nx-loading-motion__track" cx="80" cy="80" r="73" strokeWidth="5" />
            <circle className="nx-loading-motion__arc" cx="80" cy="80" r="73" pathLength="100" stroke={`url(#${gradientId})`} strokeWidth="7" strokeLinecap="round" style={arc === undefined ? undefined : { strokeDasharray: `${arc} ${100 - arc}`, strokeDashoffset: 0, opacity: arc === 0 ? 0 : 1 }} />
          </svg>
          <span className="nx-loading-premium__loader-core"><StageIcon key={phase} strokeWidth={1.65} /></span>
        </div>
        <div className="nx-loading-premium__copy" key={phase}>
          <p className="nx-loading-premium__title">{active.headline || message}</p>
          <p className="nx-loading-premium__hint">{measured ? (measured.readingSettings ? "Consultando configuración del sistema…" : "Descargando y preparando los datos del servidor…") : phaseDetail}</p>
          {measured && <div className="nx-loading-live__measure"><strong>{measured.completed} de {measured.total} grupos preparados</strong><span>{measured.receivedRows.toLocaleString("es-CO")} registros recibidos</span></div>}
        </div>
        <ol className="nx-loading-premium__stages" aria-label="Etapas de inicio">
          {STEPS.map((step, index) => (
            <li key={step.phase} data-state={index < current ? "done" : index === current ? "current" : "pending"} aria-current={index === current ? "step" : undefined}>
              <span className="nx-loading-premium__stage-icon" aria-hidden="true">{index < current ? <Check strokeWidth={2.5} /> : index === current ? <span /> : <span className="nx-loading-live__number">{index + 1}</span>}</span>
              <span className="nx-loading-premium__stage-label"><strong>{step.title}</strong><span>{step.detail}</span><span className="nx-loading-live__state">{index < current ? "Completado" : index === current ? "En curso" : "Pendiente"}</span></span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
};
