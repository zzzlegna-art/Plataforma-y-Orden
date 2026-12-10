import { useId } from "react";
import { createPortal } from "react-dom";
import { LockKeyhole } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BrandLogo } from "@/components/shared/brand-logo";
import "./logout-screen-emerald.css";

/** Vista de despedida: se monta exclusivamente mientras el cierre real está en curso.
 * El portal cubre toda la aplicación, incluso si el encabezado usa backdrop-filter.
 */
export const LogoutScreen = () => {
  const { t } = useTranslation();
  const gradientId = useId();
  return createPortal(
    <div role="status" aria-live="polite" aria-busy="true" className="nx-logout-emerald">
      <svg className="nx-logout-waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradientId+"-wave"} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop stopColor="var(--logout-wave-deep)" />
            <stop offset=".62" stopColor="var(--logout-wave-mid)" />
            <stop offset="1" stopColor="var(--logout-wave-light)" />
          </linearGradient>
          <linearGradient id={gradientId+"-rim"} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop stopColor="var(--logout-accent)" stopOpacity=".12" />
            <stop offset=".52" stopColor="var(--logout-glint)" />
            <stop offset="1" stopColor="var(--logout-accent)" stopOpacity=".18" />
          </linearGradient>
        </defs>
        <path d="M0 0H665C380 25 140 170 0 420Z" fill={`url(#${gradientId}-wave)`} opacity=".24" />
        <path d="M0 0H520C298 51 113 161 0 318Z" fill={`url(#${gradientId}-wave)`} />
        <path d="M0 318C113 161 298 51 520 0" fill="none" stroke={`url(#${gradientId}-rim)`} strokeWidth="2.5" className="nx-logout-wave-rim" />
        <path d="M690 900C1100 817 1410 670 1600 366V900Z" fill={`url(#${gradientId}-wave)`} opacity=".25" />
        <path d="M1005 900C1295 804 1490 650 1600 550V900Z" fill={`url(#${gradientId}-wave)`} />
        <path d="M1005 900C1295 804 1490 650 1600 550" fill="none" stroke={`url(#${gradientId}-rim)`} strokeWidth="2.5" className="nx-logout-wave-rim" />
      </svg>
      <div className="nx-logout-content">
        <BrandLogo variant="horizontal" className="nx-logout-brand" />
        <div className="nx-logout-loader" aria-hidden="true">
          <svg className="nx-logout-ring" viewBox="0 0 180 180" fill="none" focusable="false">
            <defs>
              <linearGradient id={gradientId+"-arc"} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop stopColor="var(--logout-accent)" stopOpacity=".28" />
                <stop offset=".62" stopColor="var(--logout-accent)" />
                <stop offset="1" stopColor="var(--logout-glint)" />
              </linearGradient>
            </defs>
            <circle className="nx-logout-track" cx="90" cy="90" r="82" strokeWidth="5" />
            <circle className="nx-logout-arc" cx="90" cy="90" r="82" pathLength="100" stroke={`url(#${gradientId}-arc)`} strokeWidth="7" strokeLinecap="round" strokeDasharray="28 72" />
          </svg>
          <BrandLogo variant="symbol" alt="" className="nx-logout-symbol" />
        </div>
        <div className="nx-logout-copy">
          <p className="nx-logout-title">{t("auth.loggingOut")}</p>
          <p className="nx-logout-hint">{t("auth.loggingOutHint")}</p>
        </div>
        <div className="nx-logout-secure"><LockKeyhole aria-hidden="true" /><span>{t("auth.loggingOutSecure")}</span></div>
      </div>
    </div>,
    document.body,
  );
};
