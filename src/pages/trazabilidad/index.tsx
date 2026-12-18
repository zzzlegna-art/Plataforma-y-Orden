import { lazy } from "react";
import "./trazabilidad-premium.css";
import "./trazabilidad-intelligence.css";
import { Archive, History, ScanLine, Unlock } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { RequirePermission } from "@/components/auth/require-auth";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/use-permissions";
const LiberarSeriales = lazy(() => import("@/pages/liberar"));
const HistorialSerial = lazy(() => import("@/pages/seriales"));
const SerialesPrevios = lazy(() => import("@/pages/seriales-previos"));
const Unidades = lazy(() => import("@/pages/unidades"));

type SerialTab = "seriales" | "historial" | "previos" | "liberar";

const isSerialTab = (value: string | null): value is SerialTab =>
  value === "seriales" || value === "historial" || value === "previos" || value === "liberar";

/** Un único espacio para consultar, auditar y operar seriales. */
const TrazabilidadSeriales = () => {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const { can } = usePermissions();
  const canRelease = can("users.manage");
  const requestedTab = params.get("view");
  const activeTab: SerialTab =
    requestedTab === "liberar" && !canRelease
      ? "seriales"
      : isSerialTab(requestedTab)
        ? requestedTab
        : params.has("serial")
          ? "historial"
          : "seriales";

  const changeTab = (tab: SerialTab) => {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (tab === "seriales") {
        next.delete("view");
      } else {
        next.set("view", tab);
      }
      if (tab !== "historial") next.delete("serial");
      return next;
    });
  };

  return (
    <div className={`nx-serial-trace-premium nx-trace-lab nx-serial-emerald space-y-5 stagger${activeTab === "historial" ? " nx-trace-history-view" : activeTab === "seriales" ? " nx-trace-units-view" : activeTab === "previos" ? " nx-trace-previos-view" : " nx-trace-release-view"}`}>
        <header className="nx-history-heading">
          <span className="nx-history-heading-icon">{activeTab === "historial" ? <History aria-hidden="true" /> : activeTab === "previos" ? <Archive aria-hidden="true" /> : activeTab === "liberar" ? <Unlock aria-hidden="true" /> : <ScanLine aria-hidden="true" />}</span>
          <div className="min-w-0">
            <h1>{activeTab === "historial" ? t("serialHistory.title") : activeTab === "previos" ? t("serialesPrevios.title") : activeTab === "liberar" ? t("liberar.title") : t("nav.units")}</h1>
            <p>{activeTab === "historial" ? "Consulta la trazabilidad de un equipo por serial o IMEI." : activeTab === "previos" ? t("serialesPrevios.subtitle") : activeTab === "liberar" ? "Gestiona la liberación de identificadores del inventario." : "Consulta y localiza equipos registrados por serial, IMEI o referencia."}</p>
          </div>
        </header>


      <div
        className="nx-trace-nav grid grid-cols-2 gap-2 rounded-lg border bg-card p-2 shadow-sm sm:grid-cols-4"
        role="group"
        aria-label={t("serialTrace.tabsLabel")}
      >
        <Button
          type="button"
          variant={activeTab === "seriales" ? "default" : "outline"}
          size="sm"
          className="nx-trace-nav-item min-w-0"
          aria-pressed={activeTab === "seriales"}
          onClick={() => changeTab("seriales")}
        >
          <ScanLine className="mr-2 h-4 w-4 shrink-0" />
          {t("nav.units")}
        </Button>
        <Button
          type="button"
          variant={activeTab === "historial" ? "default" : "outline"}
          size="sm"
          className="nx-trace-nav-item min-w-0"
          aria-pressed={activeTab === "historial"}
          onClick={() => changeTab("historial")}
        >
          <History className="mr-2 h-4 w-4 shrink-0" />
          {t("serialHistory.title")}
        </Button>
        <Button
          type="button"
          variant={activeTab === "previos" ? "default" : "outline"}
          size="sm"
          className="nx-trace-nav-item min-w-0"
          aria-pressed={activeTab === "previos"}
          onClick={() => changeTab("previos")}
        >
          <Archive className="mr-2 h-4 w-4 shrink-0" />
          {t("serialesPrevios.title")}
        </Button>
        {canRelease ? (
          <Button
            type="button"
            variant={activeTab === "liberar" ? "default" : "outline"}
            size="sm"
            className="nx-trace-nav-item min-w-0"
            aria-pressed={activeTab === "liberar"}
            onClick={() => changeTab("liberar")}
          >
            <Unlock className="mr-2 h-4 w-4 shrink-0" />
            {t("liberar.title")}
          </Button>
        ) : null}
      </div>

      {activeTab === "seriales" ? <Unidades embedded /> : null}
      {activeTab === "historial" ? <HistorialSerial embedded /> : null}
      {activeTab === "previos" ? <SerialesPrevios embedded /> : null}
      {activeTab === "liberar" ? (
        <RequirePermission permission="users.manage">
          <LiberarSeriales embedded />
        </RequirePermission>
      ) : null}
    </div>
  );
};

export default TrazabilidadSeriales;
