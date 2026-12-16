import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Boxes, Check, ClipboardList, Info, PackagePlus, Plus, Power, ScanLine, Trash2 } from "lucide-react";
import "./nueva-recepcion-premium.css";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { ProductPicker } from "@/components/shared/product-picker";
import { ProductThumbnail } from "@/components/shared/product-thumbnail";
import { inventoryProductPhoto } from "@/lib/product-color-photos";
import { SerialScanInput } from "@/components/shared/serial-scan-input";
import { EmptyState } from "@/components/shared/empty-state";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { PageHeader } from "@/components/shared/page-header";
import { Badge, ConditionBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import {
  confirmReception,
  discardReception,
  removeReceptionItem,
  updateReceptionItem,
} from "@/lib/actions/receptions";
import { todayIso } from "@/lib/format";
import { createId } from "@/lib/db";
import { useApp } from "@/hooks/use-app";
import { createOperationDraft, currentDraftScope } from "@/lib/operation-drafts";
import { applyReceptionHeader, applyReceptionJob, emptyReceptionDraft, isReceptionDraft, receptionHeader, receptionHeaderChanged, receptionJob, receptionPartsJob, type ReceptionDraft, type ReceptionHeader, type ReceptionJob } from "@/lib/reception-recovery";
import { errorDeSerialCelular, generarCodigoInterno, normalizarImei } from "@/lib/imei";
import { esProductoRepuesto, etiquetaTipoProducto, tiposProductoOrdenados } from "@/lib/products";
import type { Product, ProductCategory, Reception, UnitCondition } from "@/lib/types";
import { ReceptionItemChip } from "./ReceptionItemChip";
import { SupplierFormDialog } from "@/pages/proveedores/SupplierFormDialog";
import { listSuppliers, type Supplier } from "@/lib/suppliers";

import type { InvoiceLineSuggestion } from "@/lib/nexora-invoice-parser";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Captura de una recepción: se elige producto y condición y cada lectura agrega
 * un serial/IMEI. La recepción se crea en la primera lectura y se confirma al final.
 */
/** Ícono dentro de un cuadro de color, para los títulos de cada sección. */
const IconoSeccion = ({ children }: { children: ReactNode }) => (
  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&>svg]:h-4 [&>svg]:w-4">
    {children}
  </span>
);

const NuevaRecepcionCapture = () => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const navigate = useNavigate();
  const { receptionId: routeId } = useParams();
  const [searchParams] = useSearchParams();
  const explicitExisting = searchParams.get("recovery") === "existing";

  const app = useApp();
  // AppLayout mounts this page only after acquiring its Next workspace.
  const [local] = useState(() => {
    const make = (operation: string) => {
      const scope = currentDraftScope(app.user?.id, "reception", operation);
      return scope ? createOperationDraft({ scope, validate: isReceptionDraft }) : null;
    };
    // An existing reception opened from the list may have started at /nueva.
    // Reuse that journal only when the exact reception ID matches.
    const fresh = make("new");
    const freshRead = fresh?.read();
    const engine = routeId && (explicitExisting || !(freshRead?.status === "restored" && freshRead.snapshot.payload.receptionId === routeId))
      ? make("id:" + routeId) : fresh;
    const result = engine?.read();
    const mismatch = result?.status === "restored" && !!routeId && result.snapshot.payload.receptionId !== routeId;
    const restored = result?.status === "restored" && !mismatch ? result.snapshot : null;
    return { engine, restored, blocked: !result || mismatch || result.status === "corrupt" || result.status === "unavailable",
      initial: restored?.payload ?? emptyReceptionDraft(db.receptions.find(r => r.id === routeId), todayIso(), routeId) };
  });
  const [draft, setDraft] = useState<ReceptionDraft>(local.initial);
  const draftRef = useRef(draft);
  const revisionRef = useRef<string | null>(local.restored?.revision ?? null);
  const [draftError, setDraftError] = useState(local.blocked);
  const saveDraft = (next: ReceptionDraft) => {
    const result = local.blocked ? undefined : local.engine?.save(next, revisionRef.current);
    if (result?.status !== "saved") {
      setDraftError(true);
      toast.error("No se pudo actualizar la copia local. Revisa el almacenamiento antes de continuar.");
      return false;
    }
    revisionRef.current = result.snapshot.revision;
    draftRef.current = result.snapshot.payload;
    setDraft(result.snapshot.payload);
    setDraftError(false);
    return true;
  };
  const patchDraft = (patch: Partial<ReceptionDraft>) => saveDraft({ ...draftRef.current, ...patch });
  const setHeader = (patch: Partial<ReceptionHeader>) => { if (!busyRef.current && !procesandoColaRef.current) patchDraft({ header: { ...draftRef.current.header, ...patch } }); };
  const actualReception = db.receptions.find(r => r.id === draft.receptionId);
  const receptionId = actualReception?.id ?? (draft.created ? draft.receptionId : null);
  const { productId, condition, quantity: repuestoQty, category: catFilter } = draft;
  const { reference, supplierId, receivedAt, notes } = draft.header;
  const setProductId = (value: string) => patchDraft({ productId: value });
  const setCatFilter = (value: string) => patchDraft({ category: value });
  const setCondition = (value: UnitCondition) => patchDraft({ condition: value });
  const setRepuestoQty = (value: string) => patchDraft({ quantity: value });
  const setReference = (value: string) => setHeader({ reference: value });
  const setSupplierId = (value: string) => setHeader({ supplierId: value });
  const setReceivedAt = (value: string) => setHeader({ receivedAt: value });
  const setNotes = (value: string) => setHeader({ notes: value });
  const categoriaFiltros = useMemo(
    () => [
      { value: "" as const, label: t("common.all") },
      ...tiposProductoOrdenados(db).map((tipo) => ({ value: tipo.key, label: etiquetaTipoProducto(t, tipo) })),
    ],
    [db, t],
  );
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [suppliersLoading, setSuppliersLoading] = useState(true);
  const [expectedInvoice,setExpectedInvoice]=useState<{
    number:string;lines:InvoiceLineSuggestion[];
  }|null>(null);
  useEffect(()=>{
    if(!receptionId)return;
    let active=true;
    void (async()=>{
      try{
        const {supabase:typed}=await import("@/integrations/supabase/client");
        const supabase=typed as unknown as SupabaseClient;
        const {data,error}=await supabase.from("nexora_invoice_drafts")
          .select("invoice_no,lines").eq("reception_id",receptionId)
          .limit(1).maybeSingle();
        if(!active)return;
        if(error){console.warn("Factura vinculada no disponible",error.message);return;}
        if(!data){setExpectedInvoice(null);return;}
        setExpectedInvoice({number:typeof data.invoice_no==="string"?data.invoice_no:"",
          lines:Array.isArray(data.lines)?data.lines as InvoiceLineSuggestion[]:[]});
      }catch(error){if(active)console.warn("Sin factura asistida:",error);}
    })();
    return()=>{active=false;};
  },[receptionId]);
  const [saving, setSaving] = useState(false);
  const [totalConfirmando, setTotalConfirmando] = useState(0);
  const [busy, setBusy] = useState(false);
  const [ultimoSerialAgregado, setUltimoSerialAgregado] = useState("");
  const busyRef = useRef(false);
  const colaSerialesRef = useRef<ReceptionJob[]>([]);
  const procesandoColaRef = useRef(false);
  const procesarSerialRef = useRef<(job: ReceptionJob) => Promise<boolean>>(async () => false);
  const [pendientes, setPendientes] = useState(0);
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);
  const reception = useMemo(
    () => db.receptions.find((item) => item.id === receptionId),
    [db.receptions, receptionId],
  );

  // Los proveedores se cargan del directorio real: clientes y proveedores no se mezclan.
  useEffect(() => {
    let active = true;
    void listSuppliers().then((results) => {
      if (active) setSuppliers(results);
    }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : "No se pudieron cargar los proveedores");
    }).finally(() => {
      if (active) setSuppliersLoading(false);
    });
    return () => { active = false; };
  }, []);

  const items = useMemo(
    () => db.receptionItems.filter((item) => item.receptionId === receptionId),
    [db.receptionItems, receptionId],
  );
  const products = db.products.filter((product) => product.isActive);
  const productosFiltrados = products.filter((product) => {
    if (!catFilter) return true;
    if (catFilter === "repuesto") return esProductoRepuesto(db, product);
    return product.categoria === catFilter;
  });
  const selectedProduct = products.find((product) => product.id === productId);
  const esRepuesto = esProductoRepuesto(db, selectedProduct);
  const newCount = items.filter((item) => item.condition === "nuevo").length;
  const usedCount = items.length - newCount;
  const confirmed = reception?.status === "confirmada";
  const rechazados = draft.jobs.filter(job => !colaSerialesRef.current.some(queued => queued.id === job.id));
  const closedOrMissing = Boolean(draft.created && (!reception || reception.status !== "captura"));
  const captureDisabled = confirmed || closedOrMissing || local.blocked;

  /** Al cambiar de categoría se limpia el producto si ya no aplica al filtro. */
  const cambiarCategoria = (value: "" | ProductCategory) => {
    if (procesandoColaRef.current || pendientes > 0) return;
    setCatFilter(value);
    if (!value || !selectedProduct) return;
    const sigueVisible =
      value === "repuesto"
        ? esProductoRepuesto(db, selectedProduct)
        : selectedProduct.categoria === value;
    if (!sigueVisible) { setProductId(""); }
  };

  const reconciledHeader = (submitted: ReceptionDraft, result: Reception): Pick<ReceptionDraft, "header" | "baseHeader"> => {
    const server = receptionHeader(result, submitted.header.receivedAt);
    const header = { ...draftRef.current.header };
    for (const key of Object.keys(server) as (keyof ReceptionHeader)[]) {
      if (header[key] === submitted.header[key]) header[key] = server[key];
    }
    return { header, baseHeader: server };
  };
  const persistHeader = async () => {
    if (!receptionId || procesandoColaRef.current || busyRef.current || captureDisabled || draftError || !receptionHeaderChanged(draftRef.current)) return;
    await runExclusivo(async () => {
      const submitted = draftRef.current;
      const result = await runAction((db2, actor) => applyReceptionHeader(db2, actor, submitted), { deferOptimistic: true });
      if (result && activeRef.current) patchDraft(reconciledHeader(submitted, result));
    });
  };

  /**
   * Evita dobles ejecuciones (doble clic o lecturas muy seguidas): mientras una
   * operación está en curso, las demás se ignoran.
   */
  const runExclusivo = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const procesarSerial = async (job: ReceptionJob): Promise<boolean> => {
    if (busyRef.current || !activeRef.current || captureDisabled) return false;
    let success = false;
    await runExclusivo(async () => {
      const submitted = draftRef.current;
      const result = await runAction((db2, actor) => applyReceptionJob(db2, actor, submitted, job), { deferOptimistic: true });
      if (!result || !activeRef.current) return;
      const latest = draftRef.current;
      // Never remove another job or a newer capture after an old reply.
      if (latest.receptionId !== result.id) return;
      success = saveDraft({ ...latest, ...reconciledHeader(submitted, result), created: true, jobs: latest.jobs.filter(j => j.id !== job.id), ...(job.serial === undefined ? { quantity: "1" } : {}) });
      if (success && job.serial) {
        setUltimoSerialAgregado(job.serial);
        toast.success("Equipo agregado correctamente.", { id: "recepcion-lectura" });
      }
    });
    return success;
  };

  procesarSerialRef.current = procesarSerial;
  const drenarCola = async () => {
    if (procesandoColaRef.current || busyRef.current) return;
    procesandoColaRef.current = true;
    try {
      while (colaSerialesRef.current.length && activeRef.current) {
        const next = colaSerialesRef.current[0];
        let completed = false;
        try { completed = await procesarSerialRef.current(next); }
        catch { toast.error("Lectura conservada. Revisa la recepción antes de reintentar."); }
        colaSerialesRef.current.shift();
        if (!completed) break;
        if (activeRef.current) setPendientes(colaSerialesRef.current.length);
      }
    } finally {
      colaSerialesRef.current = [];
      procesandoColaRef.current = false;
      if (activeRef.current) setPendientes(0);
    }
  };

  const encolarTrabajo = (job: ReceptionJob, retry = false): boolean => {
    if (!activeRef.current || captureDisabled) return false;
    const current = draftRef.current;
    if (!retry) {
      if (job.serial && current.jobs.some(j => j.serial?.trim().toUpperCase() === job.serial?.trim().toUpperCase())) {
        toast.warning("Este serial ya está pendiente de revisión.");
        return false;
      }
      if (!saveDraft({ ...current, receptionId: current.receptionId ?? createId(), jobs: [...current.jobs, job] })) return false;
    } else if (!current.jobs.some(j => j.id === job.id)) return false;
    if (colaSerialesRef.current.some(j => j.id === job.id)) return true;
    // If a header edit is in flight, leave the newly persisted job for explicit review.
    if (busyRef.current && !procesandoColaRef.current) return true;
    colaSerialesRef.current.push(job);
    setPendientes(colaSerialesRef.current.length);
    void drenarCola();
    return true;
  };

  const handleScan = (serial: string) => {
    if (!serial.trim() || !productId || captureDisabled) return false;
    return encolarTrabajo(receptionJob({ serial: selectedProduct?.categoria === "celular" ? normalizarImei(serial) : serial, productId, condition }));
  };
  const reintentarLectura = (job: ReceptionJob) => {
    if (procesandoColaRef.current || busyRef.current) return;
    encolarTrabajo(job, true);
  };
  const descartarLectura = (job: ReceptionJob) => {
    if (busyRef.current || procesandoColaRef.current) return;
    try {
      if (app.leerOperacionPendiente?.()) {
        toast.error("Verifica primero la operación en el indicador de conexión.");
        return;
      }
    } catch { return; }
    patchDraft({ jobs: draftRef.current.jobs.filter(j => j.id !== job.id) });
  };

  /** Mantiene sincronizada la protección de duplicados cuando se edita un serial. */
  const handleSerialChange = async (item: (typeof items)[number], serial: string) => {
    const result = await runAction((db2, actor) =>
      updateReceptionItem(db2, actor, { id: item.id, serial }),
    );
    if (result === null) return;

    const anterior = item.serial.trim().toUpperCase();
    if (ultimoSerialAgregado.trim().toUpperCase() === anterior) {
      setUltimoSerialAgregado(serial.trim());
    }
  };

  /** Al quitar una unidad, libera su serial para que pueda capturarse de nuevo. */
  const handleRemoveItem = async (item: (typeof items)[number]) => {
    const result = await runAction((db2, actor) =>
      removeReceptionItem(db2, actor, { id: item.id }),
    );
    if (result === null) return;

    const serialNormalizado = item.serial.trim().toUpperCase();
    if (ultimoSerialAgregado.trim().toUpperCase() === serialNormalizado) {
      const restantes = items.filter((capturado) => capturado.id !== item.id);
      setUltimoSerialAgregado(restantes[restantes.length - 1]?.serial ?? "");
    }
  };

  /**
   * Celular recibido apagado: no se puede leer el IMEI todavía. Se registra con un
   * serial temporal (prefijo "PEND-") para no perder el conteo, y se completa después
   * editando la unidad (aquí mismo o desde Inventario) cuando se encienda.
   */
  const handleAgregarSinSerie = () => {
    const codigo = generarCodigoInterno(
      (serial) =>
        db.units.some((unit) => unit.serial === serial) ||
        items.some((item) => item.serial === serial) || draftRef.current.jobs.some(job => job.serial === serial),
    );
    return handleScan(codigo);
  };

  /** Los repuestos entran por cantidad: se genera un serial interno por unidad. */
  const handleAgregarRepuesto = () => {
    if (!productId || captureDisabled || busyRef.current || procesandoColaRef.current) return;
    if (draftRef.current.jobs.some(j => j.serial === undefined)) {
      toast.warning("Revisa primero la cantidad pendiente de repuestos.");
      return;
    }
    encolarTrabajo(receptionPartsJob(productId, condition, Number(repuestoQty)));
  };

  const clearLocal = (revision: string | null, confirmedSave: boolean) => {
    if (!revision) return;
    const result = confirmedSave ? local.engine?.clearConfirmed(revision) : local.engine?.discard(revision);
    if (result !== "removed" && result !== "empty") toast.warning("El borrador local no pudo eliminarse; revisa su estado antes de repetir la operación.");
    else revisionRef.current = null;
  };

  const handleConfirm = () =>
    runExclusivo(async () => {
      if (!receptionId || procesandoColaRef.current || draftRef.current.jobs.length || captureDisabled || draftError) return;
      const revision = revisionRef.current;
      const submitted = draftRef.current;
      setTotalConfirmando(items.length);
      setSaving(true);
      try {
        const result = await runAction(
          (db2, actor) => {
            applyReceptionHeader(db2, actor, submitted);
            return confirmReception(db2, actor, { id: receptionId });
          },
          { success: "receptions.confirmed", deferOptimistic: true, key: `confirmar-${receptionId}` },
        );
        if (result && activeRef.current) { clearLocal(revision, true); navigate("/recepcion"); }
      } finally {
        setSaving(false);
      }
    });

  const handleDiscard = () =>
    runExclusivo(async () => {
      if (procesandoColaRef.current || local.blocked) return;
      try { if (app.leerOperacionPendiente?.()) { toast.error("Verifica primero la operación pendiente."); return; } } catch { return; }
      const revision = revisionRef.current;
      if (!receptionId) {
        clearLocal(revision, false);
        navigate("/recepcion");
        return;
      }
      const result = await runAction(
        (db2, actor) => discardReception(db2, actor, { id: receptionId }),
        { success: "receptions.discarded" },
      );
      if (result !== null && activeRef.current) { clearLocal(revision, true); navigate("/recepcion"); }
    });

  /** Una única barra de cierre, adaptable y sin duplicar diálogos. */
  const actionButtons = (
    <>
      <ConfirmDialog
        trigger={
          <Button variant="outline" type="button" aria-label={t("receptions.discard")} className="nx-entry-discard" disabled={busy || pendientes > 0 || closedOrMissing || local.blocked}>
            <Trash2 />
            <span className="hidden sm:inline">{t("receptions.discard")}</span>
          </Button>
        }
        title={t("receptions.discardTitle")}
        description={t("receptions.discardDescription")}
        confirmLabel={t("receptions.discard")}
        destructive
        onConfirm={handleDiscard}
      />
      <Button
        type="button"
        loading={saving}
        className="nx-entry-confirm"
        disabled={items.length === 0 || saving || busy || procesandoColaRef.current || pendientes > 0 || draft.jobs.length > 0 || captureDisabled || draftError}
        onClick={() => void handleConfirm()}
      >
        {!saving ? <Check /> : null}
        {saving ? t("receptions.confirmingUnits", { count: totalConfirmando.toLocaleString("es-CO") }) : t("receptions.confirm")}
      </Button>
    </>
  );

  // Las unidades se agrupan por referencia y condición, en el orden en que se fueron capturando.
  const grupos = useMemo(() => {
    const mapa = new Map<
      string,
      { clave: string; product?: Product; esRepuesto: boolean; condition: UnitCondition; items: typeof items }
    >();
    for (const item of items) {
      const product = db.products.find((p) => p.id === item.productId);
      const esRepuesto = product?.categoria === "repuesto";
      const clave = `${item.productId}|${esRepuesto ? "" : item.condition}`;
      const grupo = mapa.get(clave);
      if (grupo) grupo.items.push(item);
      else mapa.set(clave, { clave, product, esRepuesto, condition: item.condition, items: [item] });
    }
    return [...mapa.values()];
  }, [items, db.products]);



  return (
    <div className="nx-reception-entry nx-entry-compact nx-entry-emerald flex flex-1 flex-col gap-4">
      <PageHeader
        className="nx-entry-header nx-page-header flex flex-wrap items-center justify-between gap-2"
        title={
          <span className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="nx-entry-back shrink-0" asChild>
              <Link to="/recepcion" aria-label={t("common.back")}>
                <ArrowLeft />
              </Link>
            </Button>
            {reception ? (
              <span className="font-tabular">{reception.code}</span>
            ) : (
              t("receptions.new")
            )}
          </span>
        }
        description={t("receptions.captureSubtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {reception ? (
              <Badge
                tone={confirmed ? "success" : "primary"}
                label={t(`receptionStatus.${confirmed ? "confirmada" : "captura"}`)}
              />
            ) : null}
          </div>
        }
      />

      {draftError ? <p role="alert" className="text-sm text-destructive">Autoguardado no disponible. No borres los datos del navegador; revisa el almacenamiento antes de continuar.</p> : null}
      {local.restored && !draftError ? <p role="status" className="text-xs text-primary">Captura local recuperada. Revisa las lecturas pendientes antes de confirmar.</p> : null}
      {closedOrMissing && revisionRef.current ? <div className="flex flex-wrap items-center gap-2 text-xs">
        <p className="text-muted-foreground">La recepción ya no está en captura. Revisa el resultado en el servidor antes de descartar el borrador local.</p>
        <ConfirmDialog trigger={<Button type="button" size="sm" variant="outline" disabled={busy || local.blocked}>Cerrar borrador local</Button>}
          title="Cerrar borrador local" description="Esta acción solo elimina la copia de este dispositivo, no modifica la recepción ni las existencias." confirmLabel="Cerrar borrador" destructive onConfirm={() => {
            try { if (app.leerOperacionPendiente?.()) { toast.error("Verifica primero la operación pendiente."); return; } } catch { return; }
            clearLocal(revisionRef.current, false); navigate("/recepcion");
          }}/>
      </div> : null}
      {expectedInvoice?<section aria-label="Factura de referencia" className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-semibold">Factura {expectedInvoice.number} · Comparación de recepción</h2>
        <div className="flex flex-wrap gap-2">
          {expectedInvoice.lines.map((line,i)=>{
            const received=items.filter(item=>item.productId===line.productId).length;
            const product=products.find(p=>p.id===line.productId);
            return <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <span>{product?.name??line.description}: {received}/{line.quantity}</span>
              {!confirmed&&product?<Button size="sm" variant="outline"
                onClick={()=>{setProductId(product.id);setRepuestoQty(String(Math.max(1,line.quantity-received)));}}>
                Usar referencia
              </Button>:null}
            </div>;
          })}
        </div>
      </section>:null}
      <div className="nx-reception-entry__workspace">
          <section className="nx-reception-entry__capture nx-entry-card space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <IconoSeccion>
                <ScanLine />
              </IconoSeccion>
              {t("receptions.captureTitle")}
            </h3>

            <div className="space-y-2">
              <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t("receptions.categoryTitle")}
              </Label>
              <div className="nx-entry-categories flex flex-wrap gap-2">
                {categoriaFiltros.map((option) => (
                  <Button
                    key={option.value || "all"}
                    type="button"
                    size="sm"
                    variant={catFilter === option.value ? "default" : "ghost"}
                    aria-pressed={catFilter === option.value}
                    disabled={confirmed}
                    onClick={() => cambiarCategoria(option.value)}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>

            {!esRepuesto ? (
              <div className="space-y-2">
                <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t("receptions.conditionTitle")}
                </Label>
                <ToggleGroup
                  type="single"
                  value={condition}
                  onValueChange={(value) => value && pendientes === 0 && setCondition(value as UnitCondition)}
                  className="nx-entry-condition justify-start"
                >
                  <ToggleGroupItem value="nuevo" className="flex-1" disabled={confirmed}>
                    {t("condition.nuevo")}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="seminuevo" className="flex-1" disabled={confirmed}>
                    {t("condition.seminuevo")}
                  </ToggleGroupItem>
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">{t("receptions.conditionHint")}</p>
              </div>
            ) : null}

            <div className="space-y-2">
              <Label>{t("receptions.productModel")}</Label>
              <ProductPicker
                products={productosFiltrados}
                value={productId}
                onChange={(id) => { if (pendientes === 0) { setProductId(id);  } }}
                placeholder={t("product.select")}
              />
              {productosFiltrados.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("receptions.noProductsInCategory")}
                </p>
              ) : null}
            </div>

            {esRepuesto ? (
              <div className="space-y-2">
                <Label>{t("receptions.quantity")}</Label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    value={repuestoQty}
                    disabled={confirmed || !productId}
                    onChange={(event) => setRepuestoQty(event.target.value)}
                    className="w-24"
                    aria-label={t("receptions.quantity")}
                  />
                  <Button
                    type="button"
                    disabled={captureDisabled || !productId || busy || pendientes > 0}
                    onClick={() => void handleAgregarRepuesto()}
                  >
                    <Plus />
                    {t("receptions.addUnits")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>{t("receptions.serialScan")}</Label>
                <SerialScanInput
                  className="nx-entry-scanner"
                  stacked
                  hidePhoto
                  submitLabel={t("receptions.add")}
                  onScan={handleScan}
                  // Los celulares solo aceptan IMEI de 15 dígitos con dígito de control válido.
                  validate={(serial) => {
                    if (selectedProduct?.categoria !== "celular") return null;
                    const errorImei = errorDeSerialCelular(serial);
                    return errorImei ? t(errorImei) : null;
                  }}
                  disabled={captureDisabled || !productId}
                  placeholder={t("receptions.serialPlaceholder")}
                  hint={productId ? undefined : t("receptions.selectProductFirst")}
                />
                {(items.length > 0 || rechazados.length > 0 || pendientes > 0) ? <div className="nx-entry-scan-summary grid grid-cols-3 gap-2 text-center text-xs"><div><strong className="block text-lg text-primary">{items.length}</strong>Registrados</div><div><strong className="block text-lg text-destructive">{rechazados.length}</strong>Rechazados</div><div><strong className="block text-lg">{pendientes}</strong>Pendientes</div></div> : null}
                {pendientes > 0 ? <p role="status" aria-live="polite" className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm font-medium text-primary">Procesando {pendientes} {pendientes === 1 ? "lectura" : "lecturas"}… Puedes seguir escaneando; espera antes de confirmar.</p> : null}
                {ultimoSerialAgregado ? <p role="status" className="nx-entry-last-scan flex flex-wrap items-center gap-1.5 text-xs text-primary"><Check className="h-4 w-4 shrink-0" /> Último equipo registrado: <strong className="break-all">{ultimoSerialAgregado}</strong></p> : null}
                {selectedProduct?.categoria === "celular" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={captureDisabled || !productId || busy}
                    onClick={() => void handleAgregarSinSerie()}
                  >
                    <Power />
                    {t("receptions.addPendingImei")}
                  </Button>
                ) : null}
              </div>
            )}

            {rechazados.length > 0 ? (
              <div className="space-y-2 rounded-lg border border-amber-500/25 p-3 text-xs">
                <p className="font-medium">Lecturas pendientes guardadas en este dispositivo. No se reenvían automáticamente.</p>
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {rechazados.map(job => (
                    <div key={job.id} className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1"><p className="break-all font-semibold">{job.serial ?? (job.itemIds.length + " repuestos")}</p><p className="text-muted-foreground">{products.find(p => p.id === job.productId)?.name ?? "Referencia no disponible"} · {job.condition}</p></div>
                      <Button type="button" size="sm" variant="outline" disabled={captureDisabled || busy || pendientes > 0} onClick={() => reintentarLectura(job)}>Reintentar</Button>
                      <ConfirmDialog trigger={<Button type="button" size="sm" variant="ghost" disabled={busy || pendientes > 0}>Descartar lectura</Button>} title="Descartar lectura local" description="No elimina unidades guardadas en el servidor. ¿Descartar esta captura pendiente?" confirmLabel="Descartar" destructive onConfirm={() => descartarLectura(job)} />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <p className="border-t pt-3 text-xs text-muted-foreground">
              {t(esRepuesto ? "receptions.repuestoHint" : "receptions.serialNote")}
            </p>
          </section>

        <div className="nx-entry-right">
          <section className="nx-reception-entry__details nx-entry-card space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <IconoSeccion>
                <ClipboardList />
              </IconoSeccion>
              {t("receptions.headerTitle")}
            </h3>
            <div className="nx-entry-supplier space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="reception-supplier">Proveedor</Label>
                {!confirmed ? (
                  <SupplierFormDialog
                    onSaved={(created) => {
                      setSuppliers((current) =>
                        [...current.filter((item) => item.id !== created.id), created]
                          .sort((a, b) => a.name.localeCompare(b.name)));
                      setSupplierId(created.id);
                      if (receptionId) void persistHeader();
                    }}
                    trigger={
                      <Button type="button" size="sm" variant="outline" disabled={saving || busy}>
                        <Plus className="h-3.5 w-3.5" /> Crear proveedor
                      </Button>
                    }
                  />
                ) : null}
              </div>
              <select
                id="reception-supplier"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                value={supplierId}
                disabled={captureDisabled || saving || busy || suppliersLoading}
                onChange={(event) => {
                  const next = event.target.value;
                  setSupplierId(next);
                  if (receptionId) void persistHeader();
                }}
              >
                <option value="">{suppliersLoading ? "Cargando proveedores..." : "Selecciona un proveedor (opcional)"}</option>
                {suppliers.filter((provider) => provider.isActive || provider.id === supplierId)
                  .map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}{provider.isActive ? "" : " (inactivo)"}
                    </option>
                  ))}
              </select>
              <p className="text-xs text-muted-foreground">
                El proveedor se guarda con la recepción.
              </p>
            </div>
            <div className="nx-entry-reference space-y-2">
              <Label htmlFor="reference">{t("receptions.reference")}</Label>
              <Input
                id="reference"
                value={reference}
                disabled={captureDisabled || busy || pendientes > 0}
                placeholder="REM-4471"
                onChange={(event) => setReference(event.target.value)}
                onBlur={() => void persistHeader()}
              />
            </div>
            <div className="nx-entry-date space-y-2">
              <Label htmlFor="receivedAt">{t("receptions.receivedAt")}</Label>
              <Input
                id="receivedAt"
                type="date"
                value={receivedAt}
                disabled={captureDisabled || busy || pendientes > 0}
                onChange={(event) => setReceivedAt(event.target.value)}
                onBlur={() => void persistHeader()}
              />
            </div>
            <div className="nx-entry-notes space-y-2">
              <Label htmlFor="notes">{t("common.notes")}</Label>
              <Textarea
                id="notes"
                rows={2}
                value={notes}
                disabled={captureDisabled || busy || pendientes > 0}
                onChange={(event) => setNotes(event.target.value)}
                onBlur={() => void persistHeader()}
              />
            </div>
          </section>

        <section className="nx-reception-entry__manifest nx-entry-card flex flex-col overflow-hidden">
          <div className="nx-reception-entry__manifest-head flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <IconoSeccion>
                <Boxes />
              </IconoSeccion>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold">{t("receptions.itemsTitle")}</h3>
                <p className="truncate text-xs text-muted-foreground">
                  {t("receptions.itemsSummary", { total: items.length, nuevo: newCount, seminuevo: usedCount })}
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-primary tabular-nums">{t("receptions.itemsCount", { count: items.length })}</span>
          </div>

          {items.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={PackagePlus}
                title={t("receptions.noItemsTitle")}
                description={t("receptions.noItemsDescription")}
                className="border-0 bg-transparent"
              />
            </div>
          ) : (
            <>
              <div className="nx-reception-entry__manifest-list min-h-0 flex-1 overflow-y-auto">
                {grupos.map((grupo) => (
                  <div key={grupo.clave}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProductThumbnail src={inventoryProductPhoto(grupo.product?.imageUrl, grupo.product?.colorVariants)} alt={grupo.product?.name ?? "Referencia"} size="md" className="h-12 w-12" />
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold">{grupo.product?.name ?? "—"}</p>
                          <p className="font-tabular truncate text-xs text-muted-foreground">
                            {grupo.product?.sku ?? ""}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {grupo.esRepuesto ? null : <ConditionBadge condition={grupo.condition} />}
                        <span className="font-tabular text-xs font-semibold">
                          {grupo.items.length}
                        </span>
                      </div>
                    </div>
                    <ul className="nx-reception-entry__serial-grid grid grid-cols-[repeat(auto-fill,minmax(9.75rem,1fr))] gap-1.5">
                      {grupo.items.map((item) => (
                        <ReceptionItemChip
                          key={item.id}
                          item={item}
                          product={grupo.product}
                          readOnly={captureDisabled || busy || pendientes > 0}
                          onSerialChange={(serial) => void handleSerialChange(item, serial)}
                          onConditionChange={(next) =>
                            void runAction((db2, actor) =>
                              updateReceptionItem(db2, actor, { id: item.id, condition: next }),
                            )
                          }
                          onRemove={() => void handleRemoveItem(item)}
                        />
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="nx-reception-entry__manifest-foot flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <Info className="h-4 w-4 shrink-0" />
                  {t("receptions.verifyHint")}
                </span>
                <span className="font-tabular font-medium text-foreground">
                  {t("receptions.totalUnits", { count: items.length })}
                </span>
              </div>
            </>
          )}
        </section>
        </div>
      </div>

      {!confirmed ? (
        <div className="nx-entry-checkout">
          <div className="min-w-0 text-sm">
            <p className="font-semibold">
              {t("receptions.itemsCount", { count: items.length })}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {t("receptions.itemsSummary", { total: items.length, nuevo: newCount, seminuevo: usedCount })}
            </p>
          </div>
          <div className="nx-entry-checkout-actions">{actionButtons}</div>
        </div>
      ) : null}
    </div>
  );
};

const NuevaRecepcion = () => {
  const { receptionId } = useParams();
  const { user } = useApp();
  return <NuevaRecepcionCapture key={(user?.id ?? "no-user") + ":" + (receptionId ?? "new")} />;
};
export default NuevaRecepcion;
