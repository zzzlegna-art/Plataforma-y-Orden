import { lazy, useEffect, useRef, type ComponentType } from "react";
import { Navigate, useRouteError } from "react-router-dom";
import { StartupSettled } from "./store/startup-context";
import { measureModule, startIncident } from "./lib/monitor-session";
import type { MonitorOperation } from "./lib/performance-monitor";

import { RequireModuleData } from "./components/auth/require-module-data";
import { RequireAuth, RequirePermission } from "./components/auth/require-auth";
import { RequireSupplierReception } from "./components/auth/require-supplier-reception";
import { AppLayout } from "./components/layout/app-layout";
import Login from "./pages/login";
import PublicLanding from "./pages/public";
import NotFound from "./pages/NotFound";

// El marcador queda dentro de Suspense: no se monta mientras el import o la página suspendan.
const startupPage = (operation: MonitorOperation, load: () => Promise<{ default: ComponentType }>) => lazy(async () => {
  const { default: Page } = await measureModule(operation, load);
  return { default: function StartupPage() { return <RequireModuleData panel={operation === "module-panel"}><Page /><StartupSettled /></RequireModuleData>; } };
});

const StartupRouteError = () => {
  const error = useRouteError();
  const reported = useRef(false);
  useEffect(() => {
    if (reported.current) return;
    reported.current = true;
    startIncident("ui-error")("render");
  }, [error]);
  // No declarar módulos listos si falló la carga; dejar visible una salida recuperable.
  return <main className="flex min-h-screen items-center justify-center bg-background p-6"><StartupSettled outcome="blocked" /><section className="max-w-md space-y-4 text-center"><h1 className="text-xl font-semibold">No se pudo abrir esta sección</h1><p className="text-sm text-muted-foreground">Comprueba tu conexión y vuelve a intentar.</p><button type="button" className="rounded-lg bg-primary px-4 py-2 text-primary-foreground" onClick={() => window.location.reload()}>Reintentar</button>{error instanceof Error && import.meta.env.DEV ? <p className="text-xs">{error.message}</p> : null}</section></main>;
};

// Only load the pages needed for the current route. Keep authentication,
// permission checks and the shared navigation shell available immediately.
const Administracion = startupPage("module-administracion", () => import("./pages/administracion"));
const Clientes = startupPage("module-clientes", () => import("./pages/clientes"));
const Garantias = startupPage("module-garantias", () => import("./pages/garantias"));
const GarantiaDetalle = startupPage("module-garantia-detalle", () => import("./pages/garantias/detalle"));
const Inventario = startupPage("module-inventario", () => import("./pages/inventario"));
const ProductoDetalle = startupPage("module-producto-detalle", () => import("./pages/inventario/detalle"));
const Panel = startupPage("module-panel", () => import("./pages/panel"));
const Pedidos = startupPage("module-pedidos", () => import("./pages/pedidos"));
const NuevoPedido = startupPage("module-pedido-nuevo", () => import("./pages/pedidos/nuevo"));
const PedidoRapido = startupPage("module-pedido-rapido", () => import("./pages/pedidos/rapido"));
const PedidoImagen = startupPage("module-pedido-imagen", () => import("./pages/pedidos/imagen"));
const PedidoDetalle = startupPage("module-pedido-detalle", () => import("./pages/pedidos/detalle"));
const PedidoHistoricoDetalle = startupPage("module-pedido-historico", () => import("./pages/pedidos/historial/detalle"));
const RecoveryCenter = startupPage("module-recuperacion", () => import("./pages/recuperacion"));
const Recepciones = startupPage("module-recepciones", () => import("./pages/recepcion"));
const NuevaRecepcion = startupPage("module-recepcion-nueva", () => import("./pages/recepcion/nueva"));
const TrazabilidadSeriales = startupPage("module-seriales", () => import("./pages/trazabilidad"));

export const routers = [
  {
    path: "/",
    name: "public-home",
    element: <><PublicLanding /><StartupSettled outcome="blocked" /></>,
  },
  {
    path: "/login",
    name: "login",
    element: <Login />,
  },
  {
    // All operational routes stay behind the same authentication gate.
    // The public root above is intentionally NOT nested here.
    element: <RequireAuth />,
    errorElement: <StartupRouteError />,
    children: [
      {
        element: <AppLayout />,
        children: [
          {
            path: "panel",
            name: "panel",
            element: <RequirePermission permission="dashboard.view"><Panel /></RequirePermission>,
          },
          {
            path: "recuperacion",
            name: "recuperacion",
            element: <RequirePermission permission="workspace.view"><RecoveryCenter /></RequirePermission>,
          },
          {
            path: "recepcion",
            name: "recepciones",
            element: <RequirePermission permission="receptions.manage"><RequireSupplierReception><Recepciones /></RequireSupplierReception></RequirePermission>,
          },
          {
            path: "recepcion/nueva",
            name: "recepcion-nueva",
            element: <RequirePermission permission="receptions.manage"><RequireSupplierReception><NuevaRecepcion /></RequireSupplierReception></RequirePermission>,
          },
          {
            path: "recepcion/nueva/:receptionId",
            name: "recepcion-captura",
            element: <RequirePermission permission="receptions.manage"><RequireSupplierReception><NuevaRecepcion /></RequireSupplierReception></RequirePermission>,
          },
          {
            path: "inventario",
            name: "inventario",
            element: <RequirePermission permission="inventory.view"><Inventario /></RequirePermission>,
          },
          {
            path: "inventario/:productId",
            name: "inventario-detalle",
            element: <RequirePermission permission="inventory.view"><ProductoDetalle /></RequirePermission>,
          },
          {
            path: "unidades",
            name: "unidades-legacy",
            element: <Navigate to="/seriales" replace />,
          },
          {
            path: "seriales",
            name: "trazabilidad-seriales",
            element: <RequirePermission permission="inventory.view"><TrazabilidadSeriales /></RequirePermission>,
          },
          {
            path: "liberar",
            name: "liberar-seriales-legacy",
            element: (
              <RequirePermission permission="users.manage">
                <Navigate to="/seriales?view=liberar" replace />
              </RequirePermission>
            ),
          },
          {
            path: "seriales-previos",
            name: "seriales-previos-legacy",
            element: <Navigate to="/seriales?view=previos" replace />,
          },
          {
            path: "pedidos",
            name: "pedidos",
            element: <RequirePermission permission="orders.manage"><Pedidos /></RequirePermission>,
          },
          {
            path: "pedidos/historial/:sourceId",
            name: "pedido-historico-detalle",
            element: <RequirePermission permission="orders.manage"><PedidoHistoricoDetalle /></RequirePermission>,
          },
          {
            path: "pedidos/nuevo",
            name: "pedido-nuevo",
            element: <RequirePermission permission="orders.manage"><NuevoPedido /></RequirePermission>,
          },
          {
            path: "pedidos/rapido",
            name: "pedido-rapido",
            element: <RequirePermission permission="orders.manage"><PedidoRapido /></RequirePermission>,
          },
          {
            path: "pedidos/imagen",
            name: "pedido-imagen",
            element: <RequirePermission permission="orders.manage"><PedidoImagen /></RequirePermission>,
          },
          {
            path: "pedidos/:orderId",
            name: "pedido-detalle",
            element: <RequirePermission permission="orders.manage"><PedidoDetalle /></RequirePermission>,
          },
          {
            path: "clientes",
            name: "clientes",
            element: <RequirePermission permission="customers.manage"><Clientes /></RequirePermission>,
          },
          {
            path: "proveedores",
            name: "proveedores-legacy",
            element: (
              <RequirePermission permission="receptions.manage">
                <Navigate to="/administracion?tab=suppliers" replace />
              </RequirePermission>
            ),
          },
          {
            path: "garantias",
            name: "garantias",
            element: <RequirePermission permission="warranties.manage"><Garantias /></RequirePermission>,
          },
          {
            path: "garantias/:warrantyId",
            name: "garantia-detalle",
            element: <RequirePermission permission="warranties.manage"><GarantiaDetalle /></RequirePermission>,
          },
          {
            path: "administracion",
            name: "administracion",
            element: (
              <RequirePermission permission="receptions.manage">
                <Administracion />
              </RequirePermission>
            ),
          },
        ],
      },
    ],
  },
  /* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */
  {
    path: "*",
    name: "404",
    element: <><NotFound /><StartupSettled outcome="blocked" /></>,
  },
];

declare global {
  interface Window {
    __routers__: typeof routers;
  }
}

window.__routers__ = routers;
