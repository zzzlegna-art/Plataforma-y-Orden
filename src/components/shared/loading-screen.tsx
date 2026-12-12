import { useEffect, useId, useState } from "react";
import { Package, Database, Layers3, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BrandLogo } from "@/components/shared/brand-logo";
import type { InventoryLoadProgress } from "@/lib/backend";
import "./loading-screen-premium.css";

export type LoadingPhase = "connection" | "inventory" | "modules" | "finish";

const PHASES = {
  connection: { icon: Database, headline: "Conectando con NEXORA…", hint: "Verificando sesión y permisos de acceso." },
  inventory: { icon: Package, headline: "", hint: "" },
  modules: { icon: Layers3, headline: "Preparando módulos…", hint: "Abriendo el espacio de trabajo y el módulo inicial." },
  finish: { icon: ShieldCheck, headline: "Finalizando inicio…", hint: "Confirmando que el espacio de trabajo está listo." },
} as const;

/** One indicator; measured only for observed inventory groups, never estimated by time. */
export const LoadingScreen = ({ message, phase = "connection", inventoryProgress }: { message: string; phase?: LoadingPhase; inventoryProgress?: InventoryLoadProgress }) => {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const active = PHASES[phase] ?? PHASES.connection;
  const StageIcon = active.icon;
  const id = useId();
  const measured = phase === "inventory" && inventoryProgress && Number.isFinite(inventoryProgress.total) && inventoryProgress.total > 0 && Number.isFinite(inventoryProgress.completed) ? inventoryProgress : undefined;
  const arc = measured ? Math.max(0, Math.min(100, 100 * measured.completed / measured.total)) : undefined;
  const percentage = arc === undefined ? undefined : arc === 100 ? 100 : Math.min(99, Math.round(arc));
  const headline = active.headline || message;
  const hint = measured ? (measured.readingSettings ? "Consultando configuración del sistema…" : "Descargando y preparando los datos del servidor") : active.hint || t(slow ? "app.loadingSlow" : "app.loadingHint");

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" aria-live="polite" aria-busy="true" className="nx-loading-premium nx-loading-emerald nx-loading-motion nx-loading-live" data-phase={phase} data-measured={measured ? "true" : "false"}>
      <svg className="nx-loading-premium__waves" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id + "-wave"} x1="0%" y1="0%" x2="85%" y2="95%">
            <stop stopColor="var(--load-wave-deep)" /><stop offset=".63" stopColor="var(--load-wave-mid)" /><stop offset=".92" stopColor="var(--load-wave-light)" /><stop offset="1" stopColor="var(--load-wave-mid)" />
          </linearGradient>
          <linearGradient id={id + "-rim"} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop stopColor="var(--load-wave-light)" stopOpacity=".08" /><stop offset=".42" stopColor="var(--load-highlight)" /><stop offset=".63" stopColor="var(--load-lime)" /><stop offset="1" stopColor="var(--load-wave-light)" stopOpacity=".08" />
          </linearGradient>
          <filter id={id + "-soft"} x="-25%" y="-40%" width="150%" height="180%"><feGaussianBlur stdDeviation="6" /></filter>
        </defs>
        <path d="M0 0H540C386 101 144 64 0 218Z" fill={"url(#" + id + "-wave)"} opacity=".42" />
        <path d="M0 0H420C320 89 123 77 0 150Z" fill={"url(#" + id + "-wave)"} />
        <path d="M0 150C123 77 320 89 420 0" className="nx-load-wave-glow" stroke={"url(#" + id + "-rim)"} filter={"url(#" + id + "-soft)"} fill="none" strokeWidth="9" />
        <path d="M0 150C123 77 320 89 420 0" stroke={"url(#" + id + "-rim)"} fill="none" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
        <path d="M1000 1000H390C567 871 821 918 1000 754Z" fill={"url(#" + id + "-wave)"} opacity=".38" />
        <path d="M1000 1000H520C686 891 866 939 1000 824Z" fill={"url(#" + id + "-wave)"} />
        <path d="M520 1000C686 891 866 939 1000 824" className="nx-load-wave-glow" stroke={"url(#" + id + "-rim)"} filter={"url(#" + id + "-soft)"} fill="none" strokeWidth="9" />
        <path d="M520 1000C686 891 866 939 1000 824" stroke={"url(#" + id + "-rim)"} fill="none" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="nx-loading-premium__card">
        <div className="nx-loading-premium__identity">
          <BrandLogo variant="stacked" className="nx-loading-premium__logo" />
          <span className="nx-load-subtitle">Centro de operaciones</span>
        </div>
        <div className="nx-loading-premium__loader">
          <svg className="nx-loading-motion__ring" viewBox="0 0 160 160" fill="none" aria-hidden="true" focusable="false">
            <defs><linearGradient id={id + "-arc"} x1="0%" y1="100%" x2="100%" y2="0%"><stop stopColor="var(--load-lime)" /><stop offset=".49" stopColor="var(--load-mid)" /><stop offset="1" stopColor="var(--load-highlight)" /></linearGradient></defs>
            <circle className="nx-loading-motion__track" cx="80" cy="80" r="73" strokeWidth="6.5" />
            <circle className="nx-loading-motion__arc" cx="80" cy="80" r="73" pathLength="100" stroke={"url(#" + id + "-arc)"} strokeWidth="6.5" strokeLinecap="round" style={arc === undefined ? undefined : { strokeDasharray: `${arc} ${100 - arc}`, strokeDashoffset: 0, opacity: arc === 0 ? 0 : 1 }} />
            {arc !== undefined && arc > 0 && arc < 100 && (
              <g className="nx-load-mobile-tip" style={{ transform: `rotate(${arc * 3.6}deg)` }}>
                <circle cx="153" cy="80" r="2.1" />
              </g>
            )}
          </svg>
          <div className="nx-loading-premium__loader-core">
            <StageIcon key={phase} aria-hidden="true" strokeWidth={1.55} />
            {percentage !== undefined && <strong className="nx-load-percent" aria-label={percentage + "% de grupos preparados"}>{percentage}%</strong>}
          </div>
        </div>
        <div className="nx-loading-premium__copy">
          <p className="nx-loading-premium__title" key={phase}>{headline}</p>
          <p className="nx-loading-premium__hint">{hint}</p>
        </div>
        {measured && <div className="nx-loading-live__measure">
          <div className="nx-load-stat"><Layers3 aria-hidden="true" strokeWidth={1.65} /><div><strong>{measured.completed} de {measured.total}</strong><span>grupos preparados</span></div></div>
          <div className="nx-load-stat"><Database aria-hidden="true" strokeWidth={1.65} /><div><strong>{measured.receivedRows.toLocaleString("es-CO")}</strong><span>registros recibidos</span></div></div>
        </div>}
      </div>
    </div>
  );
};
