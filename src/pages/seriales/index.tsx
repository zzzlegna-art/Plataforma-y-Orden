import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronDown, Clock3, Database, Download, FileText, History, LockOpen, PencilLine, Printer, RefreshCw, ShieldAlert, ShoppingCart, Smartphone, Tag, Undo2, UserRound } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CodeLink, TextWithCodeLink } from "@/components/shared/code-link";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { ProductThumbnail } from "@/components/shared/product-thumbnail";
import { PrintLabelsDialog } from "@/components/shared/print-labels-dialog";
import { SerialScanInput } from "@/components/shared/serial-scan-input";
import {
  Badge,
  ConditionBadge,
  UnitStatusBadge,
  WarrantyStatusBadge,
} from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/shared/option-select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePermissions } from "@/hooks/use-permissions";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import {
  corregirUnitSerial,
  asignarColorUnit,
  liberarUnit,
  reingresarUnit,
  pedidoDeSerialDesvinculado,
  recuperarSerialDesvinculado,
  reportarNovedad,
} from "@/lib/actions/units";
import { formatDateTime } from "@/lib/format";
import { describeImeiOrderAssociation } from "@/lib/nexora-imei-order-state";
import { findProductForReference } from "@/lib/product-reference";
import { imprimirEtiquetas } from "@/lib/print-labels";
import {
  buscarSerialPrevio,
  findUnitBySerial,
  getUnitOrigen,
  getUnitSupplierReceptions,
  getUnitTimeline,
  rutaDeRecepcion,
  unitLocation,
} from "@/lib/selectors";
import type { Unit } from "@/lib/types";
import { getArchivedImeiTrace, type ArchivedImeiTrace } from "@/lib/nexora-archived-imei-trace";
import { ArchivedImeiHistoryPanel, buildArchivedTimeline } from "./ArchivedImeiHistoryPanel";
import { listSuppliers, type Supplier } from "@/lib/suppliers";
import { buildUnifiedImeiCsv, collectMultisiteEventsForExport } from "@/lib/nexora-imei-unified-csv";
import "./seriales-premium.css";

const exportarCsv = (serial: string, fechaIngreso: string, rows: ReturnType<typeof getUnitTimeline>) => {
  const header = `Serial;${serial}\nIngreso;${fechaIngreso}\nFecha;Tipo;Descripcion;Usuario\n`;
  const body = rows
    .map((row) =>
      [row.fecha, row.tipo, `"${row.descripcion.replace(/"/g, '""')}"`, row.usuario ?? ""].join(";"),
    )
    .join("\n");
  const blob = new Blob(["\uFEFF" + header + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `historial-${serial}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

/** Una única acción de exportación en la ficha; el registro inicial solo se
 * consulta al solicitar la hoja de vida completa, sin ocupar espacio en pantalla. */
const SerialExportMenu = ({ unit, timeline }: {
  unit: Unit;
  timeline: ReturnType<typeof getUnitTimeline>;
}) => {
  const { t } = useTranslation();
  const [exporting, setExporting] = useState(false);

  const exportarCompleta = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const multisite = await collectMultisiteEventsForExport(unit.id, unit.serial);
      const csv = buildUnifiedImeiCsv({
        serial: unit.serial, receivedAt: unit.receivedAt, legacy: timeline, multisite,
      });
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `hoja-de-vida-${unit.serial.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "imei"}.csv`;
        document.body.appendChild(anchor);
        try { anchor.click(); } finally { anchor.remove(); }
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (reason: unknown) {
      toast.error((reason instanceof Error ? reason.message : "No fue posible verificar la hoja de vida completa.") +
        " No se descargó ningún archivo incompleto.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={exporting}>
          <Download />
          {exporting ? "Preparando CSV…" : t("serialHistory.export")}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="nx-emerald-dialog nx-serial-select-menu">
        <DropdownMenuItem onSelect={() => exportarCsv(unit.serial, unit.receivedAt, timeline)}>
          Historial del equipo
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void exportarCompleta()}>
          Hoja de vida completa
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Abre la bandeja operativa actual, no la ficha de detalle. */
const rutaOperativaGarantia = (warranty: { id: string; status: string }) => {
  const tab =
    warranty.status === "recibido" ? "recibidos" :
    warranty.status === "en_servicio_tecnico" ? "servicio" :
    warranty.status === "reenvio_pendiente" ? "reenvio" : "historial";
  return `/garantias?tab=${tab}&focus=${encodeURIComponent(warranty.id)}`;
};


/** Ficha y línea de tiempo de un serial/IMEI con acciones de mantenimiento. */
const HistorialSerial = ({ embedded = false }: { embedded?: boolean }) => {
  const { t } = useTranslation();
  const { db, refrescar } = useStore();
  const runAction = useRunAction();
  const { role, isAdmin, can } = usePermissions();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("serial") ?? "");

  useEffect(() => {
    const fromUrl = params.get("serial");
    if (fromUrl) setSearch(fromUrl);
  }, [params]);

  // Los IMEI del archivo original se consultan sin cargarlos al store operativo.
  const historicalSerial = search.trim().toLowerCase();
  const canReadHistorical = role === "admin" || role === "bodeguero";
  const [historicalRetry, setHistoricalRetry] = useState(0);
  const [historicalLookup, setHistoricalLookup] = useState<{
    serial: string;
    trace: ArchivedImeiTrace | null;
    loading: boolean;
    error: string | null;
  }>({ serial: "", trace: null, loading: false, error: null });

  useEffect(() => {
    if (!historicalSerial || !canReadHistorical) return;
    let active = true;
    setHistoricalLookup({ serial: historicalSerial, trace: null, loading: true, error: null });
    const consultHistory = async () => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await getArchivedImeiTrace(historicalSerial);
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          const transient = /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|timed out/i.test(message);
          if (!active || !transient || attempt >= 2) throw error;
          await new Promise<void>((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
          if (!active) throw error;
        }
      }
    };
    void consultHistory().then((trace) => {
      if (active) setHistoricalLookup({
        serial: historicalSerial, trace, loading: false, error: null,
      });
    }).catch((error: unknown) => {
      if (active) setHistoricalLookup({
        serial: historicalSerial, trace: null, loading: false,
        error: error instanceof Error ? error.message : "No fue posible consultar el historial archivado.",
      });
    });
    return () => { active = false; };
  }, [historicalSerial, canReadHistorical, historicalRetry]);

  const currentHistoricalLookup = canReadHistorical && historicalLookup.serial === historicalSerial;
  const historicalTrace = currentHistoricalLookup ? historicalLookup.trace : null;
  const historicalLoading = Boolean(historicalSerial && canReadHistorical
    && (!currentHistoricalLookup || historicalLookup.loading));
  const historicalError = currentHistoricalLookup ? historicalLookup.error : null;

  const unit = useMemo(() => (search ? findUnitBySerial(db, search) : undefined), [db, search]);
  const serialPrevio = useMemo(() => (search ? buscarSerialPrevio(db, search) : undefined), [db, search]);
  const garantiasPorSerialManual = useMemo(
    () => search
      ? db.warranties
          .filter((warranty) => warranty.imeiManual?.trim().toLocaleLowerCase() === search.trim().toLocaleLowerCase())
          .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      : [],
    [db, search],
  );
  const product = unit ? db.products.find((item) => item.id === unit.productId) : undefined;
  const productoVentaPrevia = useMemo(
    () => findProductForReference(db.products, serialPrevio?.referencia),
    [db.products, serialPrevio?.referencia],
  );
  const timeline = useMemo(() => (unit ? getUnitTimeline(db, unit.id) : []), [db, unit]);
  const visibleTimeline = useMemo(() => [
    ...timeline.map((item) => ({ source: "operativo" as const, at: item.fecha, item })),
    ...(historicalTrace ? buildArchivedTimeline(historicalTrace).map((item) => ({ source: "historico" as const, at: item.at, item })) : []),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)), [timeline, historicalTrace]);

  // Recepción, venta, cliente y garantías del equipo (cada una se puede abrir desde aquí).
  const origen = useMemo(() => (unit ? getUnitOrigen(db, unit) : undefined), [db, unit]);
  const reception = origen?.reception;
  const sourceReceptions = useMemo(() => unit ? getUnitSupplierReceptions(db, unit) : [], [db, unit]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const hasSupplier = sourceReceptions.some((entry) => Boolean(entry.supplierId));
  useEffect(() => {
    if (!hasSupplier) return;
    let active = true;
    void listSuppliers().then((entries) => { if (active) setSuppliers(entries); })
      .catch((error: unknown) => console.warn("No se pudo consultar el proveedor del serial", error));
    return () => { active = false; };
  }, [hasSupplier]);
  const supplierName = (supplierId?: string) =>
    suppliers.find((supplier) => supplier.id === supplierId)?.name;
  const order = origen?.order;
  const customer = origen?.customer;
  const enPedidoActivo = Boolean(order && describeImeiOrderAssociation(order.status).assigned);
  const warranties = unit
    ? db.warranties.filter(
        (warranty) =>
          warranty.unitId === unit.id ||
          warranty.imeiManual?.trim().toLocaleLowerCase() === unit.serial.trim().toLocaleLowerCase(),
      )
    : [];
  const reemplazos = unit ? db.warranties.filter((warranty) => warranty.replacementUnitId === unit.id && warranty.unitId !== unit.id) : [];
  const garantiasRelacionadas = [...warranties, ...reemplazos].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));

  // Diálogos
  const [dialog, setDialog] = useState<null | "novedad" | "corregir" | "imprimir">(null);
  const [novedad, setNovedad] = useState("");
  const [nuevoSerial, setNuevoSerial] = useState("");
  const [corregirMotivo, setCorregirMotivo] = useState("");

  const handleScan = (serial: string) => {
    setSearch(serial);
    setHistoricalRetry((previous) => previous + 1);
    setParams({ serial }, { replace: true });
  };

  const liberable = unit && !enPedidoActivo && ["en_bodega", "defectuoso"].includes(unit.status);
  const pedidoRecuperable = isAdmin && unit ? pedidoDeSerialDesvinculado(db, unit) : undefined;

  return (
    <div className="nx-serial-center nx-trace-history space-y-5 stagger">
      {!embedded ? <PageHeader title={t("serialHistory.title")} description={t("serialHistory.subtitle")} /> : null}

      <section className="nx-history-search" aria-label="Consulta de serial o IMEI">
        <div className="nx-history-search-heading">
          <h2>Buscar equipo</h2>
          {search ? <Button type="button" variant="ghost" size="sm" onClick={() => void refrescar()}><RefreshCw className="h-3.5 w-3.5" />Actualizar inventario</Button> : null}
        </div>
        <SerialScanInput onScan={handleScan} />
      </section>

{unit?.status === "vendido" && !order ? (
        <div role="status" className="rounded-lg border border-amber-400/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold">Vendido · sin pedido vinculado</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {pedidoRecuperable
              ? `El IMEI fue retirado del pedido ${pedidoRecuperable.code} antes de su despacho. Si confirmas que está físicamente en bodega, puedes recuperar su disponibilidad sin borrar el historial.`
              : !isAdmin
                ? "La recuperación requiere iniciar sesión como administrador."
                : "El IMEI no está disponible para serializar. La recuperación requiere verificar el historial del retiro, pedidos y garantías. Actualiza el inventario para volver a comprobar."}
          </p>
          {pedidoRecuperable ? (
            <div className="mt-3">
              <ConfirmDialog
                trigger={<Button type="button" size="sm" variant="default" disabled={runAction.pending}><Undo2 /> Recuperar serial desvinculado</Button>}
                title="Confirmar reingreso físico"
                description={`Verifica que tienes físicamente el equipo ${unit.serial} en bodega. Se registrará la devolución del pedido ${pedidoRecuperable.code} y volverá a estar disponible para serializar. No se borrará su historial.`}
                confirmLabel="Confirmo que está en bodega"
                destructive
                onConfirm={() => void runAction(
                  (db2, actor) => recuperarSerialDesvinculado(db2, actor, { id: unit.id, confirmacionFisica: true }),
                  { success: "unit.reingresada", key: `recuperar-desvinculado:${unit.id}`, deferOptimistic: true },
                )}
              />
            </div>
          ) : null}
        </div>
      ) : null}


      {search && !unit && garantiasPorSerialManual.length === 0 && !serialPrevio
        && !historicalTrace && !historicalLoading && !historicalError ? (
        <EmptyState
          icon={ShieldAlert}
          title={t("serialHistory.notFound")}
          description={t("serialHistory.notFoundDescription", { serial: search })}
        />
      ) : null}

      {historicalLoading ? (
        <p role="status" className="text-sm text-muted-foreground">Consultando pedidos históricos del serial…</p>
      ) : null}
      {historicalError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
          <div className="min-w-0 flex-1">
            <p className="font-medium">No se pudo consultar el archivo histórico de Techrez.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {unit
                ? "El registro operativo de NEXORA se muestra abajo con su estado actual. Este aviso no modifica su disponibilidad."
                : "La consulta quedó incompleta. Reintenta antes de concluir que el serial no existe."}
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setHistoricalRetry((previous) => previous + 1)}>
            Reintentar historial
          </Button>
        </div>
      ) : null}
      {historicalTrace && !unit ? <ArchivedImeiHistoryPanel trace={historicalTrace} /> : null}

      {search && !unit && garantiasPorSerialManual.length > 0 ? (
        <section className="space-y-3 rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">{t("serialHistory.priorWarrantyTitle")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("serialHistory.priorWarrantyHint", { serial: search })}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => imprimirEtiquetas([{
                producto: db.products.find((item) => item.id === garantiasPorSerialManual[0].productId)?.name
                  ?? garantiasPorSerialManual[0].referenciaManual
                  ?? search,
                serial: garantiasPorSerialManual[0].imeiManual ?? search,
              }])}
            >
              <Printer />
              {t("serialHistory.printLabel")}
            </Button>
          </div>
          <div className="grid gap-2">
            {garantiasPorSerialManual.map((warranty) => {
              const productoCatalogo = db.products.find((item) => item.id === warranty.productId)
                ?? db.products.find((item) => item.name.trim().toLocaleLowerCase() === warranty.referenciaManual?.trim().toLocaleLowerCase());
              const referencia = productoCatalogo?.name ?? warranty.referenciaManual ?? "—";
              const ultimoEvento = db.warrantyEvents
                .filter((event) => event.warrantyId === warranty.id)
                .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
              return (
                <Link
                  key={warranty.id}
                  to={rutaOperativaGarantia(warranty)}
                  className="rounded-lg border bg-muted/20 p-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-primary">{warranty.code}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge label={t("warranty.origin.previa")} withDot={false} />
                      <WarrantyStatusBadge status={warranty.status} />
                    </div>
                  </div>
                  <div className="mt-3 flex min-w-0 items-start gap-3">
                    <ProductThumbnail
                      src={productoCatalogo?.imageUrl}
                      alt={referencia}
                      size="lg"
                      className="h-20 w-16 sm:h-24 sm:w-20"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{referencia}</p>
                      <p className="mt-1 break-all text-xs text-muted-foreground">
                        {t("warranty.previaCliente")}: {warranty.clienteManual ?? "—"}
                      </p>
                      <p className="mt-1 break-all text-xs text-muted-foreground">
                        Serial: {warranty.imeiManual}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">{ultimoEvento?.notes ?? warranty.reason}</p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      {search && !unit && garantiasPorSerialManual.length === 0 && serialPrevio
        && !historicalTrace && !historicalLoading ? (
        <section className="overflow-hidden rounded-2xl border border-warning/40 bg-gradient-to-br from-warning/[0.08] via-card to-card p-4 shadow-sm sm:p-5">
          <div className="grid gap-4 md:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
            <div className="flex min-h-56 items-center justify-center rounded-xl border border-border/70 bg-background/80 p-3">
              <div className="relative grid h-48 w-44 place-items-center">
                <Smartphone aria-hidden="true" className="h-12 w-12 text-muted-foreground/30" />
                <ProductThumbnail
                  src={productoVentaPrevia?.imageUrl}
                  alt={productoVentaPrevia?.name ?? serialPrevio.referencia ?? "Producto de venta previa"}
                  size="2xl"
                  className="absolute inset-0 h-full w-full rounded-xl border-0 bg-transparent p-1 shadow-none"
                />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-warning/15 text-warning-foreground">
                    <ShoppingCart aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold">{t("serialHistory.priorSaleTitle")}</h2>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      {t("serialHistory.priorSaleDescription", { serial: serialPrevio.serial })}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning" label={t("serialHistory.priorSaleBadge")} withDot={false} />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => imprimirEtiquetas([{
                      producto: productoVentaPrevia?.name ?? serialPrevio.referencia ?? "Serial histórico",
                      serial: serialPrevio.serial,
                    }])}
                  >
                    <Printer />
                    {t("serialHistory.printLabel")}
                  </Button>
                </div>
              </div>

              <div className="mt-4 flex items-start gap-2 rounded-xl border border-border/60 bg-muted/35 px-3 py-2.5 text-xs text-muted-foreground">
                <Clock3 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t("serialHistory.priorSaleImportedAt", { date: formatDateTime(serialPrevio.createdAt) })}</span>
              </div>

              <dl className="mt-2 grid gap-x-6 sm:grid-cols-2">
                {serialPrevio.referencia ? (
                  <div className="flex min-w-0 items-start gap-3 border-b border-border/60 py-3">
                    <Tag aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[100px_minmax(0,1fr)] sm:gap-2">
                      <dt className="text-xs text-muted-foreground">Referencia</dt>
                      <dd className="break-words text-sm font-medium">{productoVentaPrevia?.name ?? serialPrevio.referencia}</dd>
                    </div>
                  </div>
                ) : null}
                {serialPrevio.cliente ? (
                  <div className="flex min-w-0 items-start gap-3 border-b border-border/60 py-3">
                    <UserRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[100px_minmax(0,1fr)] sm:gap-2">
                      <dt className="text-xs text-muted-foreground">Cliente</dt>
                      <dd className="break-words text-sm font-medium">{serialPrevio.cliente}</dd>
                    </div>
                  </div>
                ) : null}
                {serialPrevio.fechaVenta ? (
                  <div className="flex min-w-0 items-start gap-3 border-b border-border/60 py-3">
                    <CalendarDays aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[100px_minmax(0,1fr)] sm:gap-2">
                      <dt className="text-xs text-muted-foreground">Fecha de venta</dt>
                      <dd className="break-words text-sm font-medium">{serialPrevio.fechaVenta}</dd>
                    </div>
                  </div>
                ) : null}
                {serialPrevio.archivoOrigen ? (
                  <div className="flex min-w-0 items-start gap-3 border-b border-border/60 py-3">
                    <FileText aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[100px_minmax(0,1fr)] sm:gap-2">
                      <dt className="text-xs text-muted-foreground">Archivo</dt>
                      <dd className="break-all text-sm font-medium">{serialPrevio.archivoOrigen}</dd>
                    </div>
                  </div>
                ) : null}
                {serialPrevio.hojaOrigen || serialPrevio.filaOrigen ? (
                  <div className="flex min-w-0 items-start gap-3 border-b border-border/60 py-3">
                    <Database aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1 sm:grid sm:grid-cols-[100px_minmax(0,1fr)] sm:gap-2">
                      <dt className="text-xs text-muted-foreground">Origen</dt>
                      <dd className="break-words text-sm font-medium">
                        {serialPrevio.hojaOrigen || "hoja desconocida"}{serialPrevio.filaOrigen ? " · fila " + serialPrevio.filaOrigen : ""}
                      </dd>
                    </div>
                  </div>
                ) : null}
              </dl>
              {serialPrevio.notas ? (
                <p className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{t("common.notes")}:</span> {serialPrevio.notas}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {unit ? (
        <>
          <section className="nx-history-dossier" aria-label="Ficha del equipo">
            <div className="nx-history-identity flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <ProductThumbnail src={product?.imageUrl} alt={product?.name ?? "Referencia"} size="lg" />
                <div className="min-w-0">
                  <h2 className="nx-history-product-name break-words">{product?.name ?? "—"}</h2>
                  <p className="nx-history-serial font-tabular mt-1 break-all">{unit.serial}{product?.sku ? <span className="text-muted-foreground"> · {product.sku}</span> : null}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {enPedidoActivo ? <Badge label="En pedido · no disponible" withDot={false} />
                      : <UnitStatusBadge status={unit.status} />}
                    <ConditionBadge condition={unit.condition} />
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setDialog("imprimir")}
                >
                  <Printer />
                  {t("serialHistory.printLabel")}
                </Button>
                <SerialExportMenu key={unit.id} unit={unit} timeline={timeline} />
              </div>
            </div>

            {(product?.colorVariants?.length ?? 0) > 0 ? (
              <div className="nx-history-color flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-foreground">Color del IMEI</p>
                  <p className="mt-1 text-sm text-muted-foreground">{unit.color || "Sin color asignado"}</p>
                </div>
                {can("inventory.manage") && ["en_bodega","defectuoso"].includes(unit.status) ? (
                  <div className="w-full max-w-[240px]">
                    <OptionSelect className="nx-emerald-dialog nx-serial-select-menu" value={unit.color || undefined}
                      placeholder="Asignar color"
                      options={(product?.colorVariants ?? []).map((v) => ({value:v.color,label:v.color}))}
                      onChange={(color) => void runAction((db2, actor) =>
                        asignarColorUnit(db2, actor, { id: unit.id, color }),
                        { success: "unit.updated" },
                      )}
                    />
                  </div>
                ) : null}
              </div>
            ) : unit.color ? (
              <p className="mt-3 text-sm text-muted-foreground">Color: <strong>{unit.color}</strong></p>
            ) : null}
            <div className="nx-history-facts">
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("unit.location")}
                </p>
                <p className="mt-1 font-medium">{t(`unitLocation.${unitLocation(unit.status)}`)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("unit.receivedAt")}
                </p>
                <p className="mt-1 font-medium">{formatDateTime(unit.receivedAt)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {t("receptions.title")}
                </p>
                <p className="mt-1 font-medium">
                  {reception ? (
                    <CodeLink to={rutaDeRecepcion(reception, unit?.serial)}>{reception.code}</CodeLink>
                  ) : (
                    "—"
                  )}
                </p>
              </div>
              <div className="min-w-0">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Proveedor</p>
              {sourceReceptions.length > 0 ? (
                <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                  {sourceReceptions.map((receipt) => (
                    <span key={receipt.id} className="inline-flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className={receipt.supplierId ? "break-words font-medium" : "text-muted-foreground"}>
                        {receipt.supplierId
                          ? (supplierName(receipt.supplierId) ?? "Proveedor registrado (nombre no disponible)")
                          : "Sin proveedor asignado"}
                      </span>
                      {(sourceReceptions.length > 1 || receipt.id !== reception?.id) ? (
                        <span className="text-xs"><CodeLink to={rutaDeRecepcion(receipt, unit.serial)}>{receipt.code}</CodeLink></span>
                      ) : null}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-muted-foreground">Sin proveedor asignado</p>
              )}
              </div>
            </div>
            {(unit.previousSerials?.length ?? 0) > 0 ? (
              <p className="mt-2 break-all text-xs text-muted-foreground">
                Seriales anteriores: {unit.previousSerials?.join(" · ")}
              </p>
            ) : null}

            {order ? (
              <div className="nx-history-order text-sm">
                <p className="font-semibold text-foreground">
                  {describeImeiOrderAssociation(order.status).label}
                </p>
                <p className="mt-1 text-muted-foreground">
                  Pedido: <CodeLink to={`/pedidos/${order.id}`}>{order.code}</CodeLink>
                  <span className="text-muted-foreground"> · </span>
                  <span className="font-medium">{customer?.name ?? "—"}</span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {describeImeiOrderAssociation(order.status).note}
                </p>
              </div>
            ) : null}

            {historicalTrace ? (
              <div className="nx-history-order text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">Pedido histórico · Techrez</p>
                  <Link className="text-xs font-medium text-primary hover:underline" to={`/pedidos/historial/${historicalTrace.order.sourceId}`}>Ver pedido completo</Link>
                </div>
                <p className="mt-1 break-words text-muted-foreground">
                  <CodeLink to={`/pedidos/historial/${historicalTrace.order.sourceId}`}>{historicalTrace.order.code}</CodeLink> · {historicalTrace.customer.name} · {formatDateTime(historicalTrace.order.orderDate)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Estado histórico: {historicalTrace.order.status.replaceAll("_", " ")}{historicalTrace.order.deliveryDate ? ` · Entrega: ${formatDateTime(historicalTrace.order.deliveryDate)}` : ""} · Cantidad original: {historicalTrace.line.quantity}</p>
                {historicalTrace.warranties.length ? (
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer font-medium">Garantías archivadas ({historicalTrace.warranties.length})</summary>
                    {historicalTrace.warranties.map((warranty) => (
                      <div key={warranty.id} className="mt-2 break-words">
                        <strong>{warranty.code ?? "Garantía histórica"}</strong> · {warranty.status.replaceAll("_", " ")}
                        {warranty.reason ? <p>{warranty.reason}</p> : null}
                        {warranty.replacementSerial ? <p>IMEI de reemplazo: {warranty.replacementSerial}</p> : null}
                      </div>
                    ))}
                  </details>
                ) : null}
              </div>
            ) : null}

            {garantiasRelacionadas.length > 0 ? (
              <div className="nx-history-related">
                <h3 className="nx-history-subtitle">Garantías vinculadas <span className="text-muted-foreground font-normal">({garantiasRelacionadas.length})</span></h3>
                <div className="nx-history-warranty-list">
                  {garantiasRelacionadas.map((warranty) => {
                    const esReemplazo = warranty.replacementUnitId === unit.id && warranty.unitId !== unit.id;
                    const serialOriginal = db.units.find((item) => item.id === warranty.unitId)?.serial ?? warranty.imeiManual ?? "Sin serial original";
                    const serialNuevo = db.units.find((item) => item.id === warranty.replacementUnitId)?.serial;
                    return (
                      <Link key={warranty.id} to={rutaOperativaGarantia(warranty)} className="nx-history-warranty-row">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-sm font-semibold text-primary">{warranty.code}</span>
                          <Badge label={t(`warrantyStatus.${warranty.status}`)} withDot={false} />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {esReemplazo
                            ? (warranty.customerId || warranty.orderId || warranty.clienteManual?.trim()
                                ? "Entregado como reemplazo"
                                : "Seleccionado como reemplazo de inventario")
                            : (warranty.imeiManual ? t("warranty.origin.previa") : "Equipo recibido en garantía")}
                        </p>
                        {serialNuevo ? (
                          <p className="mt-2 break-all text-xs">Original: <span className="font-medium">{serialOriginal}</span> · Reemplazo: <span className="font-medium">{serialNuevo}</span></p>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <div className="nx-history-actions">
              <Button variant="ghost" size="sm" onClick={() => setDialog("novedad")}>
                <ShieldAlert />
                {t("serialHistory.reportIssue")}
              </Button>
              {isAdmin ? (
                <>
                  <Button variant="default" size="sm" onClick={() => {
                    setNuevoSerial(unit.serial);
                    setCorregirMotivo("");
                    setDialog("corregir");
                  }}>
                    <PencilLine />
                    Actualizar serial / correo
                  </Button>
                  {unit.status === "liberado" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void runAction(
                          (db2, actor) =>
                            reingresarUnit(db2, actor, { id: unit.id, status: "en_bodega" }),
                          { success: "unit.reingresada", key: `unidad-reingresar:${unit.id}` },
                        )
                      }
                    >
                      <Undo2 />
                      {t("unit.reingresar")}
                    </Button>
                  ) : liberable ? (
                    <ConfirmDialog
                      trigger={
                        <Button variant="ghost" size="sm" className="nx-history-danger text-destructive">
                          <LockOpen />
                          {t("unit.liberar")}
                        </Button>
                      }
                      title={t("unit.liberarTitle")}
                      description={t("unit.liberarDescription")}
                      confirmLabel={t("unit.liberar")}
                      destructive
                      onConfirm={() =>
                        void runAction(
                          (db2, actor) => liberarUnit(db2, actor, { id: unit.id }),
                          { success: "unit.liberada", key: `unidad-liberar:${unit.id}` },
                        )
                      }
                    />
                  ) : null}
                </>
              ) : null}
            </div>
            <section className="nx-history-timeline" aria-label={t("serialHistory.timeline")}>
            <div className="nx-history-timeline-heading">
              <h3 className="flex items-center gap-2 font-semibold">
                <History className="h-4 w-4 text-primary" />
                {t("serialHistory.timeline")}
              </h3>
              <span className="text-xs text-muted-foreground">{visibleTimeline.length} {visibleTimeline.length === 1 ? "evento" : "eventos"}</span>
            </div>
            {visibleTimeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("serialHistory.noEvents")}</p>
            ) : (
              <ol className="nx-history-events">
                {visibleTimeline.map((entry) => {
                  if (entry.source === "historico") return (
                    <li key={`archived-${entry.item.key}`} className="nx-history-event">
                      <span className="nx-history-event-dot" aria-hidden="true" />
                      <div className="nx-history-event-meta">
                        <span className="nx-history-event-kind">{entry.item.title}</span>
                        <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
                        <span className="text-xs text-muted-foreground">Techrez · Histórico</span>
                      </div>
                      <div className="nx-history-event-body">
                        {entry.item.description ? <p className="text-sm break-words leading-relaxed">{entry.item.description}</p> : null}
                      </div>
                    </li>
                  );
                  const item = entry.item;
                  return (
                  <li key={item.id} className="nx-history-event" data-kind={item.tipo}>
                    <span className="nx-history-event-dot" aria-hidden="true" />
                    <div className="nx-history-event-meta">
                      <span className="nx-history-event-kind">{t(`movement.${item.tipo}`)}</span>
                      <time dateTime={item.fecha}>{formatDateTime(item.fecha)}</time>
                    </div>
                    <div className="nx-history-event-body">
                    <p className="text-sm break-words leading-relaxed">
                      <TextWithCodeLink text={item.descripcion} enlace={item.enlace?.to.startsWith("/garantias/") ? { ...item.enlace, to: rutaOperativaGarantia(db.warranties.find((w) => item.enlace?.to === `/garantias/${w.id}`) ?? { id: item.enlace.to.split("/")[2], status: "entregado" }) } : item.enlace} />
                    </p>
                    {item.usuario ? (
                      <p className="mt-1 text-xs text-muted-foreground break-all">{item.usuario}</p>
                    ) : null}
                    </div>
                  </li>
                  );
                })}
              </ol>
            )}
            </section>
          </section>

          <PrintLabelsDialog
            open={dialog === "imprimir"}
            onOpenChange={(open) => !open && setDialog(null)}
            count={1}
            onConfirm={(nota) =>
              imprimirEtiquetas([{ producto: product?.name ?? unit.serial, serial: unit.serial, nota }])
            }
          />

          <Dialog open={dialog === "novedad"} onOpenChange={(open) => !open && setDialog(null)}>
            <DialogContent className="nx-emerald-dialog sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{t("serialHistory.reportIssue")}</DialogTitle>
                <DialogDescription>{t("serialHistory.reportIssueHint")}</DialogDescription>
              </DialogHeader>
              <Textarea
                rows={3}
                value={novedad}
                placeholder={t("serialHistory.reportIssuePlaceholder")}
                onChange={(event) => setNovedad(event.target.value)}
              />
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  type="button"
                  loading={runAction.pending}
                  onClick={async () => {
                    const result = await runAction(
                      (db2, actor) =>
                        reportarNovedad(db2, actor, { id: unit.id, descripcion: novedad }),
                      { success: "serialHistory.issueReported" },
                    );
                    if (result) {
                      setDialog(null);
                      setNovedad("");
                    }
                  }}
                >
                  {t("serialHistory.report")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={dialog === "corregir"} onOpenChange={(open) => !open && setDialog(null)}>
            <DialogContent className="nx-emerald-dialog sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{t("serialHistory.correctSerial")}</DialogTitle>
                <DialogDescription>{t("serialHistory.correctSerialHint")}</DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label className="text-xs text-muted-foreground">
                    {t("serialHistory.currentSerial")}
                  </Label>
                  <Input value={unit.serial} disabled className="font-tabular" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newSerial">Serial / IMEI original</Label>
                  <Input
                    id="newSerial"
                    value={nuevoSerial}
                    onChange={(event) => setNuevoSerial(event.target.value)}
                    className="font-tabular"
                  />
                </div>
                <div className="space-y-2">
                </div>
                <div className="space-y-2">
                  <Label htmlFor="correctMotivo">{t("common.notes")}</Label>
                  <Input
                    id="correctMotivo"
                    value={corregirMotivo}
                    placeholder={t("serialHistory.correctMotivoPlaceholder")}
                    onChange={(event) => setCorregirMotivo(event.target.value)}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  type="button"
                  loading={runAction.pending}
                  onClick={async () => {
                    const result = await runAction(
                      (db2, actor) =>
                        corregirUnitSerial(db2, actor, {
                          id: unit.id,
                          nuevoSerial: nuevoSerial,
                          motivo: corregirMotivo,
                        }),
                      { success: "serialHistory.corrected" },
                    );
                    if (result) {
                      setDialog(null);
                      setNuevoSerial("");
                      setCorregirMotivo("");
                    }
                  }}
                >
                  {t("common.confirm")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
};

export default HistorialSerial;

