import { useEffect, useState } from "react";
import { Check, Package } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BrandLogo } from "@/components/shared/brand-logo";
import "./loading-screen-premium.css";

export type LoadingPhase = "connection" | "inventory" | "modules" | "finish";
const STEPS: { phase: LoadingPhase; title: string; detail: string }[] = [
  { phase: "connection", title: "Conectando", detail: "a la base de datos" },
  { phase: "inventory", title: "Cargando", detail: "inventario" },
  { phase: "modules", title: "Preparando", detail: "módulos" },
  { phase: "finish", title: "Finalizando", detail: "inicio" },
];

/** One indeterminate spinner. The stages reflect the startup work, never a timer. */
export const LoadingScreen = ({ message, phase = "connection" }: { message: string; phase?: LoadingPhase }) => {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const current = STEPS.findIndex(step => step.phase === phase);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div role="status" aria-live="polite" aria-busy="true" className="nx-loading-premium nx-loading-emerald">
      <div className="nx-loading-premium__waves" aria-hidden="true">
        <span /><span />
      </div>
      <div className="nx-loading-premium__card">
        <div className="nx-loading-premium__identity">
          <BrandLogo variant="stacked" className="nx-loading-premium__logo" />
          <span>Centro de operaciones</span>
        </div>
        <div className="nx-loading-premium__loader" aria-hidden="true">
          <span className="nx-loading-premium__loader-core"><Package strokeWidth={1.7} /></span>
        </div>
        <div className="nx-loading-premium__copy">
          <p className="nx-loading-premium__title">{message}</p>
          <p className="nx-loading-premium__hint">{t(slow ? "app.loadingSlow" : "app.loadingHint")}</p>
        </div>
        <ol className="nx-loading-premium__stages" aria-label="Etapas de inicio">
          {STEPS.map((step, index) => (
            <li key={step.phase} data-state={index < current ? "done" : index === current ? "current" : "pending"} aria-current={index === current ? "step" : undefined}>
              <span className="nx-loading-premium__stage-icon" aria-hidden="true">{index < current ? <Check strokeWidth={2.5} /> : index === current ? <span /> : null}</span>
              <span className="nx-loading-premium__stage-label"><strong>{step.title}</strong><span>{step.detail}</span></span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
};
