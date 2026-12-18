import { lazy } from "react";
import { useTranslation } from "react-i18next";
import "./administracion-premium.css";
import "./administracion-executive.css";
import "./administracion-catalog-suppliers-v2.css";
import "./administracion-emerald.css";
import { Activity, BookOpenCheck, Building2, Database, FileClock, KeyRound, UsersRound } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { PageHeader } from "@/components/shared/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { usePermissions } from "@/hooks/use-permissions";
const Proveedores = lazy(() => import("../proveedores"));
const AuditTab = lazy(() => import("./AuditTab").then((module) => ({ default: module.AuditTab })));
const CatalogsTab = lazy(() => import("./CatalogsTab").then((module) => ({ default: module.CatalogsTab })));
const DataTab = lazy(() => import("./DataTab").then((module) => ({ default: module.DataTab })));
const UsersTab = lazy(() => import("./UsersTab").then((module) => ({ default: module.UsersTab })));
const RolesTab = lazy(() => import("./RolesTab").then((module) => ({ default: module.RolesTab })));
const MonitoringTab = lazy(() => import("./MonitoringTab").then((module) => ({ default: module.MonitoringTab })));

/**
 * Administración unificada. Personal de bodega administra proveedores sin acceder
 * a cuentas, catálogos, auditoría o configuración reservados al administrador.
 */
const Administracion = () => {
  const { t } = useTranslation();
  const { isAdmin } = usePermissions();
  const [params, setParams] = useSearchParams();
  const selected = params.get("tab");
  const validTabs = isAdmin
    ? ["users", "roles", "catalogs", "suppliers", "audit", "data", "monitoring"]
    : ["suppliers"];
  const activeTab = selected && validTabs.includes(selected)
    ? selected
    : isAdmin ? "users" : "suppliers";

  const sections: Record<string, { title: string; description: string }> = {
    users: { title: "Equipo y usuarios", description: "Directorio de cuentas y asignación de perfiles." },
    roles: { title: "Gobierno de accesos", description: "Consulta los permisos y los perfiles de trabajo." },
    catalogs: { title: "Catálogos maestros", description: "Organiza marcas y tipos de producto." },
    suppliers: { title: "Red de proveedores", description: "Consulta y gestiona las fichas de abastecimiento." },
    audit: { title: "Registro de actividad", description: "Revisa las operaciones registradas en el sistema." },
    monitoring: { title: "Monitoreo del sistema", description: "Rendimiento, sincronización y presupuesto de tráfico." },
    data: { title: "Configuración y datos", description: "Datos de empresa y resumen del almacenamiento." },
  };
  const currentSection = sections[activeTab];

  return (
    <div className="nx-management nx-admin nx-admin-executive nx-admin-emerald stagger">
      <header className="nx-admin-masthead">
        <div className="nx-admin-page-title">
          <PageHeader
            className="nx-admin-page-copy"
            title={t("admin.title")}
            description={isAdmin ? t("admin.subtitle") : "Gestiona los proveedores que abastecen las recepciones."}
          />
        </div>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          const next = new URLSearchParams(params);
          next.set("tab", value);
          setParams(next, { replace: true });
        }}
        className="nx-admin-workspace"
      >
        <aside className="nx-admin-rail" aria-label="Navegación de administración">
          <p className="nx-admin-rail-label">Área de administración</p>
          <TabsList className="nx-admin-nav" aria-label="Secciones administrativas">
            {isAdmin ? <TabsTrigger value="users" aria-label={t("admin.tabUsers")}><UsersRound aria-hidden="true" />{t("admin.tabUsers")}</TabsTrigger> : null}
            {isAdmin ? <TabsTrigger value="roles" aria-label="Roles y permisos"><KeyRound aria-hidden="true" />Roles y permisos</TabsTrigger> : null}
            {isAdmin ? <TabsTrigger value="catalogs" aria-label={t("admin.tabCatalogs")}><BookOpenCheck aria-hidden="true" />{t("admin.tabCatalogs")}</TabsTrigger> : null}
            <TabsTrigger value="suppliers" aria-label={t("admin.tabSuppliers")}><Building2 aria-hidden="true" />{t("admin.tabSuppliers")}</TabsTrigger>
            {isAdmin ? <TabsTrigger value="audit" aria-label={t("admin.tabAudit")}><FileClock aria-hidden="true" />{t("admin.tabAudit")}</TabsTrigger> : null}
            {isAdmin ? <TabsTrigger value="data" aria-label={t("admin.tabData")}><Database aria-hidden="true" />{t("admin.tabData")}</TabsTrigger> : null}
            {isAdmin ? <TabsTrigger value="monitoring" aria-label="Monitoreo"><Activity aria-hidden="true" />Monitoreo</TabsTrigger> : null}
          </TabsList>
        </aside>

        <section className="nx-admin-workarea" aria-label="Contenido de administración">
          {activeTab !== "users" ? (
            <div className="nx-admin-workarea-head">
              <div>
                <h2>{currentSection.title}</h2>
                <p>{currentSection.description}</p>
              </div>
            </div>
          ) : null}
          {isAdmin ? (
            <>
              <TabsContent value="users">{activeTab === "users" ? <UsersTab /> : null}</TabsContent>
              <TabsContent value="roles">{activeTab === "roles" ? <RolesTab /> : null}</TabsContent>
              <TabsContent value="catalogs">{activeTab === "catalogs" ? <CatalogsTab /> : null}</TabsContent>
              <TabsContent value="audit">{activeTab === "audit" ? <AuditTab /> : null}</TabsContent>
              <TabsContent value="data">{activeTab === "data" ? <DataTab /> : null}</TabsContent>
              <TabsContent value="monitoring">{activeTab === "monitoring" ? <MonitoringTab /> : null}</TabsContent>
            </>
          ) : null}
          <TabsContent value="suppliers">{activeTab === "suppliers" ? <Proveedores embedded /> : null}</TabsContent>
        </section>
      </Tabs>
    </div>
  );
};

export default Administracion;
