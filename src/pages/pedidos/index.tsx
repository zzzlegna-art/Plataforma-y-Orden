import "./pedidos-premium.css";
import "./pedidos-visual-v2.css";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ClipboardList, Download, Eye, FileSpreadsheet, FileText, Plus, Clock3, CircleDot, PackageCheck, Layers3, ScanLine, ImagePlus, ChevronRight } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { DataTable } from "@/components/shared/data-table";
import { SearchField } from "@/components/shared/search-field";
import { OrderStatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { listHistoricalOrders, type HistoricalOrderListItem } from "@/lib/historical-orders";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useStore } from "@/hooks/use-store";
import {
  exportCompanyName,
  exportExcel,
  exportPdf,
  exportSubtitle,
  exportSubtitlePedidos,
} from "@/lib/export-on-demand";
import { formatDate, todayIso } from "@/lib/format";
import { getOrderViews, type OrderView } from "@/lib/selectors";
import type { OrderStatus } from "@/lib/types";

const STATUSES = ["en_preparacion", "preparado", "despachado", "cancelado"] as const;
type UnifiedOrderView = OrderView & { imported: boolean };
const orderPath = (view: UnifiedOrderView) =>
  view.imported ? "/pedidos/historial/" + view.order.id : "/pedidos/" + view.order.id;


/** Listado de pedidos a clientes mayoristas. */
const Pedidos = () => {
  const { t } = useTranslation();
  const { db } = useStore();
  const navigate = useNavigate();
  // La búsqueda y el filtro de estado viven en la dirección (?q=...&estado=...): así, al ver
  // un pedido y volver (botón "Volver" o "atrás" del navegador), se regresa con lo mismo que
  // se tenía escrito y filtrado, en vez de reiniciar la pantalla en blanco.
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const status = params.get("estado") ?? "";
  const setSearch = (valor: string) =>
    setParams(
      (previo) => {
        const next = new URLSearchParams(previo);
        if (valor) next.set("q", valor);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );
  const setStatus = (valor: string) =>
    setParams(
      (previo) => {
        const next = new URLSearchParams(previo);
        if (valor) next.set("estado", valor);
        else next.delete("estado");
        return next;
      },
      { replace: true },
    );
  const [exportOpen, setExportOpen] = useState(false);
  const [soloFiltrado, setSoloFiltrado] = useState(true);
  const [historicalOrders, setHistoricalOrders] = useState<HistoricalOrderListItem[]>([]);
  const [historicalError, setHistoricalError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const { items } = await listHistoricalOrders();
        if (active) {
          setHistoricalOrders(items);
          setHistoricalError(null);
        }
      } catch (error) {
        // Una falla de la consulta histórica no debe ocultar pedidos operativos.
        if (active) setHistoricalError(
          error instanceof Error ? error.message : "No se pudo cargar el historial.",
        );
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  const allRows = useMemo<UnifiedOrderView[]>(() => {
    const current: UnifiedOrderView[] = getOrderViews(db)
      .map((view) => ({ ...view, imported: false }));
    const past: UnifiedOrderView[] = historicalOrders.map((entry) => ({
      imported: true,
      order: {
        id: entry.sourceId,
        code: entry.code,
        customerId: "",
        status: entry.status as OrderStatus,
        orderDate: entry.orderDate,
        createdAt: entry.orderDate,
        updatedAt: entry.orderDate,
        createdBy: "",
      },
      customer: {
        id: entry.sourceId,
        name: entry.customerName,
        isActive: false,
        createdAt: entry.orderDate,
      },
      lines: [],
      requested: entry.requestedUnits,
      assigned: entry.assignedUnits ?? entry.serialCount,
    }));
    return [...current, ...past].sort(
      (a, b) =>
        b.order.orderDate.localeCompare(a.order.orderDate) ||
        b.order.code.localeCompare(a.order.code),
    );
  }, [db, historicalOrders]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return allRows
      .filter((view) => (status ? view.order.status === status : true))
      .filter((view) => !needle ||
        view.order.code.toLowerCase().includes(needle) ||
        (view.customer?.name ?? "").toLowerCase().includes(needle),
      );
  }, [allRows, search, status]);

  const statusCounts = useMemo(
    () => STATUSES.reduce((counts, option) => {
      counts[option] = allRows.filter((view) => view.order.status === option).length;
      return counts;
    }, {} as Record<(typeof STATUSES)[number], number>),
    [allRows],
  );

  const summary = useMemo(() => ({
    total: allRows.length,
    inProgress: statusCounts.en_preparacion,
    prepared: statusCounts.preparado,
    dispatched: statusCounts.despachado,
  }), [allRows.length, statusCounts]);

  const exportar = (format: "pdf" | "excel") => {
    const base = soloFiltrado ? rows : allRows;
    if (base.length === 0) {
      toast.error(t("export.noData"));
      return;
    }

    // El listado general es un resumen operativo. Los seriales y el detalle
    // completo se exportan desde la pantalla de cada pedido.
    const body = base.map((view) => [
      view.order.code,
      view.customer?.name ?? t("order.noCustomer"),
      formatDate(view.order.orderDate),
      view.order.status === "despachado" ? view.assigned : 0,
    ]);
    const head = [
      t("order.code"),
      t("order.customer"),
      t("order.orderDate"),
      "Unidades despachadas",
    ];

    if (format === "pdf") {
      exportPdf({
        title: `${t("nav.orders")} — ${exportCompanyName(db.settings.companyName)}`,
        subtitle: exportSubtitle(body.length),
        head,
        body,
        filename: `pedidos-resumen-${todayIso()}.pdf`,
        highlightColumns: [0],
      });
    } else {
      exportExcel({
        filename: `pedidos-resumen-${todayIso()}.xlsx`,
        sheets: [
          {
            name: "Pedidos",
            title: `${t("nav.orders")} — ${exportCompanyName(db.settings.companyName)}`,
            subtitle: exportSubtitle(body.length),
            columns: head,
            rows: body,
            numberFormats: { 3: "#,##0", 4: "#,##0" },
          },
        ],
      });
    }
    setExportOpen(false);
  };

  const renderCard = (view: UnifiedOrderView) => (
    <div className="nx-orders-mobile-row">
      <div className="nx-order-mobile-head">
        <div className="min-w-0">
          <p className="font-tabular truncate font-semibold">{view.order.code}</p>
          <p className="break-words text-sm text-muted-foreground">
            {view.customer?.name ?? t("order.noCustomer")}
          </p>
        </div>
        <OrderStatusBadge status={view.order.status} />
      </div>
      <div className="nx-order-mobile-footer">
        <span className="text-xs text-muted-foreground">{formatDate(view.order.orderDate)}</span>
        <span className="nx-order-mobile-units font-tabular">
          {t("order.serializedOf", { assigned: view.assigned, requested: view.requested })}
        </span>
      <Button size="sm" variant="ghost" className="nx-order-view" asChild>
        {/* stopPropagation: la tarjeta ya navega al tocarla (onRowClick); sin esto, este enlace
           agregaba una SEGUNDA entrada al historial hacia la misma página, y "Volver" solo
           deshacía una, dejando al usuario a mitad de camino en vez de volver a la lista. */}
        <Link to={orderPath(view)} onClick={(event) => event.stopPropagation()}>
          {view.order.status === "en_preparacion" ? t("order.serializeTitle") : t("order.viewDetail")}
          <ChevronRight aria-hidden="true" />
        </Link>
      </Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4 stagger nx-operations nx-operations-pedidos nx-pedidos-compact nx-pedidos-emerald">
      <header className="nx-orders-heading">
        <div className="nx-orders-heading-title">
          <span className="nx-orders-heading-icon"><ClipboardList aria-hidden="true" /></span>
          <div className="min-w-0"><h1>{t("order.title")}</h1><p>{t("order.subtitleMayorista")}</p></div>
        </div>
          <div className="nx-orders-heading-actions flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setExportOpen(true);
              }}
            >
              <Download />
              {t("export.button")}
            </Button>
            <Button variant="outline" asChild className="nx-orders-quick">
              <Link to="/pedidos/rapido">
                <ScanLine />
                Pedido rápido
              </Link>
            </Button>
            <Button variant="outline" asChild><Link to="/pedidos/rapido?excel=1"><FileSpreadsheet /> Pedido desde Excel</Link></Button>
            <Button variant="outline" asChild><Link to="/pedidos/imagen"><ImagePlus /> Pedido desde imagen</Link></Button>
            <Button asChild className="nx-orders-create">
              <Link to="/pedidos/nuevo">
                <Plus />
                {t("order.new")}
              </Link>
            </Button>
          </div>
      </header>

      <section className="nx-pedidos-overview" aria-label="Resumen operativo de pedidos">
        {[
          { label: "Total de pedidos", value: summary.total, hint: "Registros históricos y actuales", tone: "green", icon: Layers3 },
          { label: "En preparación", value: summary.inProgress, hint: "Pendientes de completar", tone: "green", icon: CircleDot },
          { label: "Pendientes de despacho", value: summary.prepared, hint: "Serializados y reservados", tone: "amber", icon: Clock3 },
          { label: "Despachados", value: summary.dispatched, hint: "Pedidos finalizados", tone: "green", icon: PackageCheck },
        ].map(({ label, value, hint, tone, icon: Icon }) => (
          <article className="nx-pedidos-metric" data-tone={tone} key={label}>
            <div className="nx-pedidos-metric-copy">
              <p className="nx-pedidos-metric-label">{label}</p>
              <strong className="nx-pedidos-metric-value">{value.toLocaleString("es-CO")}</strong>
              <span className="sr-only">{hint}</span>
            </div>
            <span className="nx-pedidos-metric-icon" aria-hidden="true"><Icon /></span>
          </article>
        ))}
      </section>

      {historicalError ? (
        <p role="alert" className="text-xs text-muted-foreground">
          Los pedidos de Nexora siguen disponibles. La consulta del historial de Techrez no respondió:
          {" "}{historicalError}
        </p>
      ) : null}
      <div className="nx-pedidos-filters space-y-3">
        <div className="nx-pedidos-filter-titlebar">
          <h2>Buscar pedidos</h2>
          <span>{rows.length.toLocaleString("es-CO")} resultados</span>
        </div>
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t("order.searchPlaceholder")}
          className="nx-orders-search w-full"
        />
        <div className="nx-pedidos-tabs flex flex-wrap gap-2" role="group" aria-label="Filtrar pedidos por estado">
          <Button
            data-active={status === ""}
            aria-pressed={status === ""}
            aria-label={t("common.all")}
            aria-describedby="pedidos-filtro-todos-count"
            variant="ghost"
            size="sm"
            className="nx-pedidos-filter shrink-0"
            onClick={() => setStatus("")}
          >
            {t("common.all")}
            <span id="pedidos-filtro-todos-count" className="nx-pedidos-filter__count">{summary.total.toLocaleString("es-CO")}</span>
          </Button>
          {STATUSES.map((option) => (
            <Button
              key={option}
              data-active={status === option}
              aria-pressed={status === option}
              aria-label={t(`orderStatus.${option}`)}
              aria-describedby={`pedidos-filtro-${option}-count`}
              variant="ghost"
              size="sm"
              className="nx-pedidos-filter shrink-0"
              onClick={() => setStatus(option)}
            >
              {t(`orderStatus.${option}`)}
              <span id={`pedidos-filtro-${option}-count`} className="nx-pedidos-filter__count">{statusCounts[option].toLocaleString("es-CO")}</span>
            </Button>
          ))}
        </div>
      </div>

      <div key={status} className="animate-fade-in">
        <DataTable<UnifiedOrderView>
          className="nx-pedidos-table"
          rows={rows}
          rowKey={(view) => view.order.id}
          onRowClick={(view) => navigate(orderPath(view))}
          emptyTitle={search || status ? t("order.emptyFilteredTitle") : t("order.emptyTitle")}
          emptyDescription={search || status ? t("order.emptyFilteredDescription") : t("order.emptyDescription")}
          emptyIcon={ClipboardList}
          emptyAction={
            !search && !status ? (
              <Button asChild>
                <Link to="/pedidos/nuevo">
                  <Plus />
                  {t("order.new")}
                </Link>
              </Button>
            ) : undefined
          }
          renderCard={renderCard}
          columns={[
          {
            key: "code",
            header: t("order.code"),
            cell: (view) => <span className="nx-pedidos-order-code font-tabular">{view.order.code}</span>,
          },
          {
            key: "customer",
            header: t("order.customer"),
            cell: (view) => (
              <span className="nx-pedidos-customer"><span aria-hidden="true" className="nx-pedidos-avatar">{(view.customer?.name ?? "?").trim().split(/\s+/).slice(0, 2).map((word) => word[0] ?? "").join("").toUpperCase()}</span><span className="text-sm">{view.customer?.name ?? t("order.noCustomer")}</span></span>
            ),
          },
          {
            key: "date",
            header: t("order.orderDate"),
            cell: (view) => (
              <span className="text-sm text-muted-foreground">
                {formatDate(view.order.orderDate)}
              </span>
            ),
          },
          {
            key: "units",
            header: t("order.units"),
            align: "right",
            cell: (view) => (
              <span className="nx-pedidos-units font-tabular">
                {t("order.serializedOf", { assigned: view.assigned, requested: view.requested })}
              </span>
            ),
          },
          {
            key: "status",
            header: t("common.status"),
            cell: (view) => <OrderStatusBadge status={view.order.status} />,
          },
          {
            key: "actions",
            header: t("common.actions"),
            align: "right",
            cell: (view) => (
              <Button size="sm" variant="ghost" className="nx-order-view" asChild>
                {/* Ídem: evita la doble navegación con la fila (ver el comentario en renderCard). */}
                <Link to={orderPath(view)} onClick={(event) => event.stopPropagation()}>
                  <Eye />
                  {t("common.view")}
                </Link>
              </Button>
            ),
          },
        ]}
        />
      </div>

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="nx-premium-export-dialog nx-orders-export-compact nx-emerald-dialog nx-orders-export-emerald sm:max-w-lg">
          <DialogHeader className="nx-premium-export-heading">
            <DialogTitle><span className="nx-premium-export-icon"><Download className="h-5 w-5" /></span>{t("export.button")}</DialogTitle>
            <DialogDescription>{t("export.choose")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <label className="nx-premium-export-scope flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors hover:bg-muted/50">
              <Checkbox
                checked={soloFiltrado}
                onCheckedChange={(value) => setSoloFiltrado(Boolean(value))}
                className="mt-0.5"
              />
              <span>
                <span className="block text-sm font-medium">{t("export.soloFiltrado")}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {t("export.soloFiltradoHint")}
                </span>
              </span>
            </label>

            <div className="nx-premium-export-formats grid grid-cols-2 gap-3">
              <Button type="button" variant="outline" onClick={() => exportar("pdf")}>
                <FileText />
                <span className="nx-export-format-name">{t("export.pdf")}</span>
                <span className="nx-export-format-description">Documento listo para compartir</span>
              </Button>
              <Button type="button" variant="outline" onClick={() => exportar("excel")}>
                <FileSpreadsheet />
                <span className="nx-export-format-name">{t("export.excel")}</span>
                <span className="nx-export-format-description">Hoja de cálculo editable</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Pedidos;
