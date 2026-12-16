import "./warranty-premium.css";
import "./warranty-service-lab.css";
import "./warranty-emerald.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ScanLine,
  Bookmark,
  Layers3,
  ArrowDownToLine,
  TriangleAlert,
  FileSpreadsheet,
  FileText,
  BarChart3,
  History,
  PackageSearch,
  PackageCheck,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { PageHeader } from "@/components/shared/page-header";
import { SerialScanInput } from "@/components/shared/serial-scan-input";
import { EmptyState } from "@/components/shared/empty-state";
import { ProductThumbnail } from "@/components/shared/product-thumbnail";
import { Badge, PendingImeiBadge, WarrantyStatusBadge } from "@/components/shared/status-badge";
import { WarrantyOriginBadge } from "@/components/shared/warranty-origin-badge";
import { Button } from "@/components/ui/button";
import { OptionSelect } from "@/components/shared/option-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useApp } from "@/hooks/use-app";
import { useWarrantyCapture } from "@/hooks/use-warranty-capture";
import { currentDraftScope, draftKey } from "@/lib/operation-drafts";
import { applyWarrantySubmission, finishWarrantySubmission, prepareWarrantySubmission, type WarrantyMode, type SerialCapture, type PreviousCapture, type IntakeSubmission, type IntakeRow, type IntakeKind, type IntakeSource } from "@/lib/warranty-recovery";
import { usePermissions } from "@/hooks/use-permissions";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import {
  exportCompanyName,
  exportExcel,
  exportSubtitle,
  exportSubtitleEquipos,
  exportWarrantyPdf,
  type WarrantyCard,
} from "@/lib/export";
import { esCodigoInterno, generarCodigoInterno } from "@/lib/imei";
import { garantiaSinImeiPendiente } from "@/lib/warranty-pending-imei";
import { imprimirEtiquetas } from "@/lib/print-labels";
import {
  contarGarantiasPorEstado,
  devolverGarantiasABodega,
  enviarATecnico,
  isOpenWarranty,
  type WarrantyItemResult,
} from "@/lib/actions/warranties";
import {
  buscarSerialPrevio,
  getUnitOrigen,
  rutaDeRecepcion,
  DIAS_GARANTIA_CRITICA,
  DIAS_GARANTIA_ESTANCADA,
  diasSinMovimiento,
  findUnitBySerial,
  getWarrantyViews,
  type WarrantyView,
} from "@/lib/selectors";
import { formatDate, formatDateTime, todayIso } from "@/lib/format";
import { crearCsv } from "@/lib/csv";
import { getWarrantyOrigin, type WarrantyOrigin } from "@/lib/warranty-origin";
import { unitEstaEnPedidoActivo } from "@/lib/unit-availability";
import {
  FILTRO_REENVIO_VACIO,
  type FiltroReenvio,
  filtrarReenvio,
  hayFiltroReenvio,
} from "@/lib/warranty-reenvio";
import { onEnter } from "@/lib/keys";
import { garantiasNuevasDeUsuario } from "@/lib/warranty-lotes";
import { TABS_GARANTIAS as TABS, tabDesdeParametro, type TabGarantias } from "@/lib/warranty-tabs";
import { CodeLink } from "@/components/shared/code-link";
import { ClienteTecnologiaSelect } from "@/components/shared/cliente-tecnologia-select";
import { getArchivedImeiTrace, type ArchivedImeiTrace } from "@/lib/nexora-archived-imei-trace";
import { FiltrosReenvio } from "./filtros-reenvio";
import { DeshacerEstadoButton } from "./deshacer-estado";
import { SEARCH_INPUT_PROPS } from "@/lib/search-input";
import { cn } from "@/lib/utils";
import {
  compararVistasGarantiaPorReferencia,
  ordenarReferenciasGarantia,
  ordenarVistasGarantiaPorReferencia,
} from "@/lib/warranty-sorting";
import {
  referenciasGarantiaPrevia,
  TIPOS_EQUIPOS_GARANTIA_PREVIA,
  type TipoEquipoGarantiaPrevia,
} from "@/lib/warranty-previa-catalog";
import type { Unit, WarrantyStatus } from "@/lib/types";
import {
  DevolverDialog,
  DevolucionDirectaDialog,
  DiagnosticoDialog,
  EntregarDialog,
  RegistrarImeiDialog,
  TecnicosDialog,
} from "./modals";
import { CamposSinSerial } from "./sin-serial-fields";
import { SelectorDocumentoGarantia } from "./warranty-documents";
import { subirSiHayArchivo } from "./subir-documento-garantia";

type Tab = TabGarantias;
const WORKFLOW_ICONS = { recibir: ArrowDownToLine, recibidos: PackageCheck, servicio: Wrench, reenvio: Send, historial: History, buscar: PackageSearch } as const;
const INTAKE_ICONS = { imei: ScanLine, previa: Bookmark, falla: Layers3 } as const;

/** Lotes desplegados: se recuerdan al ir al detalle de una garantía y volver. */
const CLAVE_LOTES_ABIERTOS = "garantias:lotes-abiertos";

const leerLotesAbiertos = (): Set<string> => {
  try {
    const guardado = JSON.parse(sessionStorage.getItem(CLAVE_LOTES_ABIERTOS) ?? "[]") as unknown;
    return new Set(Array.isArray(guardado) ? guardado.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
};

/** Estados que resume cada pestaña, para el contador de casos. */
const ESTADOS_POR_TAB: Partial<Record<Tab, WarrantyStatus[]>> = {
  recibidos: ["recibido"],
  servicio: ["en_servicio_tecnico"],
  reenvio: ["reenvio_pendiente"],
  historial: ["entregado", "devuelto"],
};

/** Mensaje visible cuando un serial escaneado no se puede recibir (antes fallaba en silencio). */
interface Aviso {
  tone: "error" | "warning" | "info";
  text: string;
  /** Si el serial es de una venta previa, permite saltar al modo "garantía previa". */
  previaSerial?: string;
}

type EvaluacionSerial = { tipo: "ok"; unit: Unit } | { tipo: "aviso"; aviso: Aviso };

const warrantyInfo = (view: WarrantyView) => {
  const serial = view.warranty.unitId ? view.unit?.serial : view.warranty.imeiManual;
  const producto = view.product?.name ?? view.warranty.referenciaManual ?? "—";
  const cliente = view.warranty.clienteManual?.trim() || view.customer?.name || "—";
  return { serial, producto, cliente };
};

/** Lote de garantías recibidas: comparten pedido (o, sin pedido, día/cliente de ingreso). */
interface LoteRecibido {
  key: string;
  title: string;
  subtitle?: string;
  origin: WarrantyOrigin;
  views: WarrantyView[];
}

/** Orden fijo de los lotes: primero falla de inventario, luego garantía normal, luego previa. */
const ORDEN_ORIGEN: Record<WarrantyOrigin, number> = {
  falla_inventario: 0,
  normal: 1,
  previa: 2,
};

/** Hub de garantías: recepción (por IMEI, pedido, previa, falla) y bandeja. */
/**
 * Un lote de garantías (Recibidos y, ahora, En servicio): encabezado con título/origen/cantidad
 * que se abre y cierra, y las tarjetas de sus casos cuando está abierto. `acciones` es lo
 * único que cambia entre pestañas (en Recibidos, seleccionar todos; en Servicio, nada).
 */
const LoteGarantias = ({
  lote,
  cerrado,
  onToggle,
  acciones,
  renderCard,
  t,
  mostrarOrigen = true,
}: {
  lote: LoteRecibido;
  cerrado: boolean;
  onToggle: () => void;
  acciones?: React.ReactNode;
  renderCard: (view: WarrantyView) => React.ReactNode;
  t: (key: string, params?: Record<string, unknown>) => string;
  mostrarOrigen?: boolean;
}) => (
  <section className="nx-warranty-lot nx-service-lot overflow-hidden rounded-lg border">
    <div className="nx-warranty-lot-header nx-service-lot-header flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
      <button
        type="button"
        aria-expanded={!cerrado}
        onClick={onToggle}
        className="nx-warranty-lot-toggle flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 transition-transform duration-200", cerrado && "-rotate-90")}
        />
        <span className="min-w-0">
          <span className="nx-warranty-lot-title block truncate text-sm font-semibold">{lote.title}</span>
          {lote.subtitle ? (
            <span className="nx-warranty-lot-subtitle block truncate text-xs text-muted-foreground">{lote.subtitle}</span>
          ) : null}
        </span>
      </button>
      {mostrarOrigen ? <WarrantyOriginBadge origin={lote.origin} /> : null}
      <Badge label={t("export.unitsCount", { count: lote.views.length })} withDot={false} />
      {acciones}
    </div>
    {cerrado ? null : (
      // El contenedor "lote-expand" despliega el lote hacia abajo al abrirlo; al cerrar se
      // desmonta igual que antes (las pruebas y los lotes recordados dependen de eso).
      <div className="lote-expand">
        <div className="animate-fade-in grid gap-3 p-3 motion-reduce:animate-none lg:grid-cols-2">
          {lote.views.map((view) => renderCard(view))}
        </div>
      </div>
    )}
  </section>
);

const GarantiasEditor = () => {
  const { t } = useTranslation();
  const { db } = useStore();
  const runAction = useRunAction();
  const app = useApp();
  const capture = useWarrantyCapture(app.user?.id);
  const [sending, setSending] = useState(false);
  const activeRef = useRef(true);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);
  // Cobertura sincrónica de clics repetidos, incluyendo la subida del documento.
  const recepcionEnCursoRef = useRef(false);
  const recibirSinDuplicar = async (accion: () => Promise<void>) => {
    if (recepcionEnCursoRef.current) return;
    recepcionEnCursoRef.current = true;
    setSending(true);
    try {
      await accion();
    } finally {
      recepcionEnCursoRef.current = false;
      if(activeRef.current)setSending(false);
    }
  };
  // Construir primero las vistas evita que los efectos de navegación por foco
  // cierren sobre una declaración todavía no inicializada en el render.
  const vistas = useMemo(() => getWarrantyViews(db), [db]);
  const { isAdmin } = usePermissions();

  // Clientes de tecnología (celulares o ambos) para el selector de garantía previa.
  const clientesTecnologia = db.customers
    .filter((c) => c.isActive && (c.categoriaMayorista ?? "ambos") !== "repuestos")
    .map((c) => c.name)
    .sort((a, b) => a.localeCompare(b));
  const referenciasSinSerial = referenciasGarantiaPrevia(db.products, "celular");

  // La pestaña activa vive en la dirección (?tab=recibidos): así, al ver una garantía y volver
  // (botón "Volver" o "atrás" del navegador), se regresa a la misma pestaña.
  const [params, setParams] = useSearchParams();
  const tab = tabDesdeParametro(params.get("tab"));
  const setTab = (siguiente: Tab) =>
    setParams(
      (previo) => {
        const next = new URLSearchParams(previo);
        if (siguiente === "recibir") next.delete("tab");
        else next.set("tab", siguiente);
        return next;
      },
      { replace: true },
    );
  const { mode: modo, pending } = capture.data;
  const modoDeSerial = modo === "falla" ? "falla" : "imei";
  const group = capture.data[modoDeSerial];
  const persist = (change: Parameters<typeof capture.patch>[0]) => {
    const ok = capture.patch(change);
    if (!ok && !capture.latest().pending) toast.error("No se pudo proteger la captura local. Revisa el almacenamiento.");
    return ok;
  };
  const setModo = (mode: WarrantyMode) => persist(d => ({ ...d, mode }));
  const patchSerial = (change: (group: SerialCapture) => SerialCapture) => persist(d => ({ ...d, [modoDeSerial]: change(d[modoDeSerial]) }));
  const patchPrevious = (change: (p: PreviousCapture) => PreviousCapture) => persist(d => ({ ...d, previa: change(d.previa) }));
  const setSerialField = <K extends keyof SerialCapture,>(key: K, value: SerialCapture[K] | ((p: SerialCapture[K]) => SerialCapture[K])) =>
    patchSerial(g => ({ ...g, [key]: typeof value === "function" ? (value as (p:SerialCapture[K])=>SerialCapture[K])(g[key]) : value }));
  const setPreviousField = <K extends keyof PreviousCapture,>(key: K, value: PreviousCapture[K] | ((p: PreviousCapture[K]) => PreviousCapture[K])) =>
    patchPrevious(p => ({ ...p, [key]: typeof value === "function" ? (value as (v:PreviousCapture[K])=>PreviousCapture[K])(p[key]) : value }));
  const { formMode: imeiMode, reason: motivoUno, noSerial: sinSerialUno, noSerialLot: sinSerialLote, lot: lote, observations: loteObs } = group;
  const unidadEncontrada = db.units.find(unit => unit.id === group.unitId) ?? null;
  const saleLink = unidadEncontrada ? db.orderItemUnits.find(r => r.unitId === unidadEncontrada.id) : undefined;
  const saleItem = saleLink ? db.orderItems.find(i => i.id === saleLink.orderItemId) : undefined;
  const saleOrder = saleItem ? db.orders.find(o => o.id === saleItem.orderId) : undefined;
  const unidadInfo = { folio: saleOrder?.code, cliente: db.customers.find(c => c.id === saleOrder?.customerId)?.name };
  const setImeiMode = (value: SerialCapture["formMode"]) => setSerialField("formMode",value);
  const setMotivoUno = (value: string) => setSerialField("reason",value);
  const setSinSerialUno = (value: SerialCapture["noSerial"]) => setSerialField("noSerial",value);
  const setSinSerialLote = (value: SerialCapture["noSerialLot"]) => setSerialField("noSerialLot",value);
  const setLote = (value: SerialCapture["lot"] | ((p:SerialCapture["lot"])=>SerialCapture["lot"])) => patchSerial(g => {
    const lot = typeof value === "function" ? value(g.lot) : value;
    const serials = new Set(lot.map(r=>r.imei));
    return {...g, lot, observations:Object.fromEntries(Object.entries(g.observations).filter(([s])=>serials.has(s)))};
  });
  // Hoja de "relación" del proveedor (PDF o foto), si la eligieron antes de registrar.
  const [archivoUno, setArchivoUno] = useState<File | null>(null);
  const [archivoLote, setArchivoLote] = useState<File | null>(null);
  const setLoteObs = (value: (p:SerialCapture["observations"])=>SerialCapture["observations"]) => setSerialField("observations",value);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  // Garantía previa: primero elegir tipo de equipo y después modelo.
  // El tipo es una preferencia de presentación: solo se persiste el modelo elegido.
  const {type:previaTipo,lotType:previaLoteTipo,single:previa,formMode:previaMode,lot:lotePrevias,convert:previasPendientesPorImei,row:previaLoteDraft}=capture.data.previa;
  const setPreviaTipo = (value:PreviousCapture["type"])=>setPreviousField("type",value);
  const setPreviaLoteTipo = (value:PreviousCapture["lotType"])=>setPreviousField("lotType",value);
  const referenciasPrevia = useMemo(
    () => referenciasGarantiaPrevia(db.products, previaTipo),
    [db.products, previaTipo],
  );
  const referenciasPreviaLote = useMemo(
    () => referenciasGarantiaPrevia(db.products, previaLoteTipo),
    [db.products, previaLoteTipo],
  );

  const setPrevia = (value:PreviousCapture["single"]|((p:PreviousCapture["single"])=>PreviousCapture["single"]))=>setPreviousField("single",value);
  const [historicoPrevia, setHistoricoPrevia] = useState<{ serial: string; trace: ArchivedImeiTrace | null; buscando: boolean; aviso: string | null }>({ serial: "", trace: null, buscando: false, aviso: null });
  const consultaHistRef = useRef(0);
  const setPreviaMode = (value:PreviousCapture["formMode"])=>setPreviousField("formMode",value);
  const setLotePrevias = (value:PreviousCapture["lot"]|((p:PreviousCapture["lot"])=>PreviousCapture["lot"]))=>patchPrevious(p=>{
    const lot=typeof value==="function"?value(p.lot):value;
    const serials=new Set(lot.map(r=>r.imei.toLowerCase()));
    return {...p,lot,convert:p.convert.filter(s=>serials.has(s))};
  });
  const setPreviaLoteDraft = (value:PreviousCapture["row"]|((p:PreviousCapture["row"])=>PreviousCapture["row"]))=>setPreviousField("row",value);
  const [archivoLotePrevias, setArchivoLotePrevias] = useState<File | null>(null);

  // Bandeja
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  // Lotes de "Recibidos" desplegados: todos empiezan cerrados; se abren al pulsarlos o cuando
  // entra una garantía nueva a ese lote.
  // Al entrar desde el menú empiezan todos cerrados; al volver de un detalle (la dirección trae
  // la pestaña) se recuperan los que estaban desplegados.
  const [lotesAbiertos, setLotesAbiertos] = useState<Set<string>>(() =>
    params.get("tab") ? leerLotesAbiertos() : new Set(),
  );
  useEffect(() => {
    try {
      sessionStorage.setItem(CLAVE_LOTES_ABIERTOS, JSON.stringify([...lotesAbiertos]));
    } catch {
      // Sin almacenamiento: solo se pierde el recuerdo al volver.
    }
  }, [lotesAbiertos]);
  // Filtro "solo estancadas" para las bandejas de casos abiertos
  const [soloEstancadas, setSoloEstancadas] = useState(false);

  // Filtro del historial (independiente de la búsqueda por IMEI)
  const [filtroHistorial, setFiltroHistorial] = useState("");
  const [referenciaHistorial, setReferenciaHistorial] = useState("");
  const [mostrarEstadisticas, setMostrarEstadisticas] = useState(false);
  const [estadisticaDesde, setEstadisticaDesde] = useState("");
  const [estadisticaHasta, setEstadisticaHasta] = useState("");
  const [estadisticaReferencia, setEstadisticaReferencia] = useState("");

  // Filtros de la pestaña Reenvío: lo que se ve es lo que se exporta.
  const [filtroReenvio, setFiltroReenvio] = useState<FiltroReenvio>(FILTRO_REENVIO_VACIO);

  // Buscar IMEI
  const [buscarResultado, setBuscarResultado] = useState<string | null>(null);

  /**
   * Agrupa los casos recibidos por lote: con pedido, el lote es el pedido. Sin pedido,
   * las fallas de inventario se agrupan por día de ingreso y las demás por cliente.
   */
  const infoLote = (view: WarrantyView) => {
    const origin = getWarrantyOrigin(view.warranty, view.order);
    const cliente = view.warranty.clienteManual?.trim() || view.customer?.name;
    let key: string;
    let title: string;
    let subtitle: string | undefined;
    if (view.order) {
      key = `pedido:${view.order.id}`;
      title = `${t("export.pedido")} ${view.order.code}`;
      subtitle = cliente;
    } else if (origin === "falla_inventario") {
      const dia = formatDate(view.warranty.receivedAt);
      key = `falla:${dia}`;
      title = `${t("warranty.origin.falla_inventario")} · ${dia}`;
    } else {
      key = `${origin}:${view.warranty.customerId ?? view.warranty.clienteManual ?? "sin-datos"}`;
      title = origin === "previa" ? t("warranty.origin.previa") : t("warranty.lote.saleNoOrder");
      subtitle = cliente;
    }
    return { key, title, subtitle, origin };
  };

  /** En Historial agrupamos por cliente (todas sus garantías juntas) y separamos inventario propio. */
  const infoHistorial = (view: WarrantyView): Pick<LoteRecibido, "key" | "title" | "subtitle" | "origin"> => {
    const origin = getWarrantyOrigin(view.warranty, view.order);
    if (origin === "falla_inventario") {
      return {
        key: "historial:falla-inventario",
        title: t("warranty.history.inventoryGroup"),
        subtitle: t("warranty.history.inventorySubtitle"),
        origin,
      };
    }
    const cliente = (view.warranty.clienteManual?.trim() || view.customer?.name || t("warranty.history.unknownCustomer")).trim();
    const claveCliente = cliente.toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return {
      key: `historial:cliente:${claveCliente}`,
      title: cliente,
      subtitle: t("warranty.history.customerSubtitle"),
      origin: "normal",
    };
  };

  // Navegación desde Historial de Serial: abrir la bandeja, desplegar el lote
  // correspondiente y localizar visualmente la garantía (sin abrir su ficha).
  const focusId = params.get("focus");
  const focusView = focusId ? vistas.find((v) => v.warranty.id === focusId) : undefined;
  const focusViewId = focusView?.warranty.id;
  const focusLoteKey = focusView
    ? (tab === "historial" ? infoHistorial(focusView).key : infoLote(focusView).key)
    : undefined;
  useEffect(() => {
    if (!focusLoteKey) return;
    setSoloEstancadas(false);
    setFiltroHistorial("");
    setReferenciaHistorial("");
    setFiltroReenvio(FILTRO_REENVIO_VACIO);
    setLotesAbiertos((previous) => new Set([...previous, focusLoteKey]));
  }, [focusId, focusLoteKey]);

  useEffect(() => {
    if (!focusId || !focusViewId) return;
    const timer = window.setTimeout(() => {
      const card = document.getElementById(`garantia-operativa-${focusId}`);
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 160);
    return () => window.clearTimeout(timer);
  }, [focusId, focusViewId, tab]);

  const casosHistorial = useMemo(
    () => ordenarVistasGarantiaPorReferencia(
      vistas.filter((v) => v.warranty.status === "entregado" || v.warranty.status === "devuelto"),
    ),
    [vistas],
  );
  const referenciasHistorial = useMemo(
    () => ordenarReferenciasGarantia([
      ...new Set(casosHistorial.map((v) => (v.product?.name ?? v.warranty.referenciaManual ?? "").trim()).filter(Boolean)),
    ]),
    [casosHistorial],
  );
  const estadisticas = useMemo(() => {
    const casos = vistas.filter(({ warranty, product }) => {
      const fecha = warranty.receivedAt.slice(0, 10);
      return (!estadisticaDesde || fecha >= estadisticaDesde) &&
        (!estadisticaHasta || fecha <= estadisticaHasta) &&
        (!estadisticaReferencia || (product?.name ?? warranty.referenciaManual ?? "Sin referencia") === estadisticaReferencia);
    });
    const conteo = (valor: (typeof casos)[number]) => valor.product?.name ?? valor.warranty.referenciaManual ?? "Sin referencia";
    const referencias = new Map<string, number>();
    const motivos = new Map<string, number>();
    for (const caso of casos) {
      const nombre = conteo(caso);
      referencias.set(nombre, (referencias.get(nombre) ?? 0) + 1);
      const motivo = caso.warranty.reason.trim() || "Sin motivo registrado";
      motivos.set(motivo, (motivos.get(motivo) ?? 0) + 1);
    }
    const ordenar = (mapa: Map<string, number>) => [...mapa.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"));
    const cerradas = casos.filter(({ warranty }) => warranty.status === "entregado" || warranty.status === "devuelto");
    const duraciones = cerradas.map(({ warranty }) => {
      const inicio = Date.parse(warranty.receivedAt);
      const fin = Date.parse(warranty.resolvedAt ?? "");
      return Number.isFinite(inicio) && Number.isFinite(fin) && fin >= inicio ? (fin - inicio) / 86400000 : null;
    }).filter((dias): dias is number => dias !== null);
    return {
      total: casos.length,
      abiertas: casos.length - cerradas.length,
      cerradas: cerradas.length,
      reparadas: casos.filter(({ warranty }) => warranty.resolucion === "reparado").length,
      cambios: casos.filter(({ warranty }) => warranty.resolucion === "cambio").length,
      defectuosas: casos.filter(({ warranty }) => warranty.resolucion === "defectuoso").length,
      sinFalla: casos.filter(({ warranty }) => warranty.resolucion === "sin_falla").length,
      promedioDias: duraciones.length ? duraciones.reduce((total, dias) => total + dias, 0) / duraciones.length : null,
      referencias: ordenar(referencias),
      motivos: ordenar(motivos),
    };
  }, [vistas, estadisticaDesde, estadisticaHasta, estadisticaReferencia]);
  const referenciasEstadisticas = useMemo(() =>
    ordenarReferenciasGarantia([
      ...new Set(vistas.map(({ product, warranty }) => product?.name ?? warranty.referenciaManual ?? "Sin referencia")),
    ]),
    [vistas],
  );
  const exportarEstadisticas = () => {
    const lineas = [
      ["Indicador", "Valor"],
      ["Garantías registradas", estadisticas.total],
      ["Abiertas", estadisticas.abiertas],
      ["Cerradas", estadisticas.cerradas],
      ["Diagnóstico reparado", estadisticas.reparadas],
      ["Diagnóstico cambio", estadisticas.cambios],
      ["Diagnóstico defectuoso", estadisticas.defectuosas],
      ["Diagnóstico sin falla", estadisticas.sinFalla],
      ["Promedio días hasta resolución", estadisticas.promedioDias?.toFixed(1) ?? "Sin datos"],
      ["", ""],
      ["Referencia", "Garantías"],
      ...estadisticas.referencias,
      ["", ""],
      ["Motivo reportado", "Garantías"],
      ...estadisticas.motivos,
    ];
    const csv = crearCsv(lineas);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "nexora-estadisticas-garantias-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const badges = useMemo(
    () => new Map(contarGarantiasPorEstado(db).map((r) => [r.estado, r.cantidad])),
    [db],
  );
  const badgeDeTab = (opcion: Tab) =>
    (ESTADOS_POR_TAB[opcion] ?? []).reduce(
      (suma, estado) => suma + (badges.get(estado) ?? 0),
      0,
    );

  // Al registrar una garantía, se despliega el lote donde quedó. Las que ya existían al abrir
  // la pantalla no cuentan, ni las que registra otra persona.
  const { user } = useApp();
  const conocidasRef = useRef<Set<string> | null>(null);
  if (conocidasRef.current === null) {
    conocidasRef.current = new Set(db.warranties.map((garantia) => garantia.id));
  }
  useEffect(() => {
    const conocidas = conocidasRef.current;
    if (!conocidas) return;
    const nuevas = garantiasNuevasDeUsuario(conocidas, db.warranties, user?.id);
    db.warranties.forEach((garantia) => conocidas.add(garantia.id));
    if (nuevas.length === 0) return;
    const ids = new Set(nuevas.map((garantia) => garantia.id));
    const claves = vistas.filter((view) => ids.has(view.warranty.id)).map((view) => infoLote(view).key);
    if (claves.length > 0) setLotesAbiertos((previo) => new Set([...previo, ...claves]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.warranties]);

  // Casos abiertos con días sin movimiento; los que llevan más tiempo quietos van primero.
  const diasPorCaso = useMemo(
    () => new Map(vistas.filter((v) => v.open).map((v) => [v.warranty.id, diasSinMovimiento(v)])),
    [vistas],
  );
  const totalEstancadas = useMemo(
    () => [...diasPorCaso.values()].filter((dias) => dias >= DIAS_GARANTIA_ESTANCADA).length,
    [diasPorCaso],
  );

  const porTab = (estados: string[]) =>
    vistas
      .filter((v) => estados.includes(v.warranty.status))
      .filter(
        (v) =>
          !soloEstancadas || (diasPorCaso.get(v.warranty.id) ?? 0) >= DIAS_GARANTIA_ESTANCADA,
      )
      .sort((a, b) =>
        compararVistasGarantiaPorReferencia(a, b) ||
        (diasPorCaso.get(b.warranty.id) ?? -1) - (diasPorCaso.get(a.warranty.id) ?? -1) ||
        b.warranty.receivedAt.localeCompare(a.warranty.receivedAt) ||
        b.warranty.code.localeCompare(a.warranty.code, "es", { numeric: true }),
      );

  // ---------- Recepción por IMEI ----------
  const productoDeUnidad = (unit: Unit) =>
    db.products.find((p) => p.id === unit.productId)?.name ?? "—";

  const textoDeFallo = (resultado: WarrantyItemResult) =>
    t(
      resultado.motivo_error ?? "errors.unexpected",
      resultado.motivo_params ?? { serial: resultado.imei },
    );

  /**
   * Valida el serial según el flujo elegido:
   * - Venta registrada: debe estar vendido/entregado por garantía.
   * - Falla de inventario: debe estar disponible en bodega/local.
   * Si no existe en el sistema, solo el flujo de venta registrada puede continuar
   * como garantía previa.
   */
  const evaluarSerial = (serial: string, modoActual: "imei" | "falla"): EvaluacionSerial => {
    const valor = serial.trim();
    const unit = findUnitBySerial(db, valor);

    if (!unit) {
      if (modoActual === "imei") {
        const previo = buscarSerialPrevio(db, valor);
        return {
          tipo: "aviso",
          aviso: {
            tone: "warning",
            text: previo
              ? t("warranty.notice.notFoundPrevio", { serial: valor })
              : t("warranty.notice.notFound", { serial: valor }),
            // También se permite garantía previa cuando la venta anterior no se importó.
            previaSerial: previo?.serial ?? valor,
          },
        };
      }
      return {
        tipo: "aviso",
        aviso: {
          tone: "error",
          text: t("warranty.notice.notFound", { serial: valor }),
        },
      };
    }

    const abierta = db.warranties.find(
      (warranty) => warranty.unitId === unit.id && isOpenWarranty(warranty.status),
    );
    if (abierta) {
      return {
        tipo: "aviso",
        aviso: {
          tone: "warning",
          text: t("warranty.notice.open", { serial: unit.serial, code: abierta.code }),
        },
      };
    }

    const valido =
      modoActual === "falla"
        ? (unit.status === "en_bodega" || unit.status === "en_local") && !unitEstaEnPedidoActivo(db, unit.id)
        : unit.status === "vendido" || unit.status === "entregado_garantia";
    if (!valido) {
      return {
        tipo: "aviso",
        aviso: {
          tone: "warning",
          text: t(
            modoActual === "falla" ? "warranty.notice.notInInventory" : "warranty.notice.notSold",
            { serial: unit.serial, status: t(`unitStatus.${unit.status}`) },
          ),
        },
      };
    }

    return { tipo: "ok", unit };
  };

  const infoDeVenta = (unit: Unit) => {
    const row = db.orderItemUnits.find((r) => r.unitId === unit.id);
    const item = row ? db.orderItems.find((i) => i.id === row.orderItemId) : undefined;
    const order = item ? db.orders.find((o) => o.id === item.orderId) : undefined;
    const customer = order ? db.customers.find((c) => c.id === order.customerId) : undefined;
    return { order, customer };
  };

  const buscarUnidadParaGarantia = (serial: string) => {
    if(capture.latest().pending)return false;
    const evaluacion = evaluarSerial(serial, modoDeSerial);
    if (evaluacion.tipo === "aviso") {
      setAviso(evaluacion.aviso);
      return false;
    }
    setAviso(null);
    return patchSerial(g=>({...g,unitId:evaluacion.unit.id,noSerial:null,reason:""}));
  };

  const agregarLote = (serial: string) => {
    if(capture.latest().pending)return false;
    const valor = serial.trim();
    if (lote.some((item) => item.imei.toLowerCase() === valor.toLowerCase())) {
      setAviso({ tone: "info", text: t("warranty.notice.duplicate", { serial: valor }) });
      return;
    }
    const evaluacion = evaluarSerial(valor, modoDeSerial);
    if (evaluacion.tipo === "aviso") {
      setAviso(evaluacion.aviso);
      return;
    }
    setAviso(null);
    const unit = evaluacion.unit;
    const { order, customer } = infoDeVenta(unit);
    return setLote((previous) => [
      ...previous,
      {
        imei: unit.serial,
        producto: productoDeUnidad(unit),
        folio: order?.code ?? "—",
        cliente: customer?.name ?? "—",
        obs: "",
      },
    ]);
  };

  const nuevoCodigoSinSerial = () => generarCodigoInterno((serial) =>
    db.units.some((unit) => unit.serial === serial) ||
    db.warranties.some((warranty) => warranty.imeiManual === serial) ||
    [...capture.latest().imei.lot,...capture.latest().falla.lot,...capture.latest().previa.lot].some(item=>item.imei===serial) ||
    capture.latest().imei.noSerial?.codigoTemporal===serial || capture.latest().previa.single.imei===serial || capture.latest().previa.row.imei===serial,
  );

  const agregarSinSerialLote = () => {
    if (!sinSerialLote?.cliente.trim() || !sinSerialLote.referencia.trim() || !sinSerialLote.motivo.trim()) {
      toast.error("Selecciona cliente, modelo y observaciones del equipo apagado.");
      return;
    }
    const codigo = nuevoCodigoSinSerial();
    if(!patchSerial(g=>({...g,lot:[...g.lot,{
      imei: codigo, producto: sinSerialLote.referencia.trim(), folio: "IMEI pendiente",
      cliente: sinSerialLote.cliente.trim(), obs: sinSerialLote.motivo.trim(), sinImei: true,
    }],noSerialLot:{ cliente: sinSerialLote.cliente, referencia: "", motivo: "" }})))return;
    setAviso(null);
  };

  /** Completa automáticamente la garantía con el pedido original de Techrez, si existe. */
  const consultarHistoricoPrevia = async (serial: string) => {
    const buscado = serial.trim();
    const secuencia = ++consultaHistRef.current;
    if (buscado.length < 5) return;
    setHistoricoPrevia({ serial: buscado, trace: null, buscando: true, aviso: null });
    try {
      const trace = await getArchivedImeiTrace(buscado);
      if (secuencia !== consultaHistRef.current) return;
      if (!trace) {
        setHistoricoPrevia({ serial: buscado, trace: null, buscando: false, aviso: "Este IMEI no tiene pedido importado. Puedes registrar una garantía previa manualmente." });
        return;
      }
      if (trace.order.status !== "despachado") {
        setHistoricoPrevia({ serial: buscado, trace, buscando: false, aviso: "El pedido histórico NO figura como despachado: verifica la venta antes de recibir una garantía de cliente." });
        return;
      }
      const normalize = (value: string) =>
        value.toLocaleLowerCase("es").replace(/^apple\s+/i, "").replace(/\s+/g, "").trim();
      const matches = db.products.filter(
        (p) => p.categoria === trace.product.category && normalize(p.name) === normalize(trace.product.name),
      );
      const modelo = matches.length === 1 ? matches[0] : undefined;
      const tipo = trace.product.category;
      if (modelo && TIPOS_EQUIPOS_GARANTIA_PREVIA.some((categoria) => categoria === tipo)) {
        setPreviaTipo(tipo as TipoEquipoGarantiaPrevia);
      }
      setPrevia((actual) => actual.imei.trim().toLocaleLowerCase() === buscado.toLocaleLowerCase()
        ? {
            ...actual,
            referencia: modelo?.name ?? actual.referencia,
            cliente: trace.customer.name || actual.cliente,
            fecha: trace.order.orderDate?.slice(0, 10) || actual.fecha,
          }
        : actual);
      setHistoricoPrevia({
        serial: buscado, trace, buscando: false,
        aviso: modelo ? null : "Pedido reconocido, pero la referencia no coincide de forma única con el catálogo. Selecciona la referencia correcta antes de continuar.",
      });
    } catch (error) {
      if (secuencia !== consultaHistRef.current) return;
      setHistoricoPrevia({
        serial: buscado, trace: null, buscando: false,
        aviso: error instanceof Error ? `No se pudo consultar Techrez: ${error.message}` : "No se pudo consultar el historial importado.",
      });
    }
  };

  /** Salta al modo "garantía previa" con el serial ya escrito. */
  const usarComoPrevia = (serial: string) => {
    setTab("recibir");
    if(!persist(d=>({...d,mode:"previa",previa:{...d.previa,single:{...d.previa.single,imei:serial}}})))return;
    void consultarHistoricoPrevia(serial);
    setAviso(null);
  };

  const sendSubmission = async (submission:IntakeSubmission, archivo:File|null) => {
    try {
      if(app.leerOperacionPendiente?.()){
        toast.error("Verifica primero la operación pendiente en el indicador de conexión.");
        return;
      }
    } catch { toast.error("No se pudo verificar la operación pendiente."); return; }
    const outcome=await runAction((db2,actor)=>applyWarrantySubmission(db2,actor,submission),{deferOptimistic:true,key:"garantias-recepcion-recuperable"});
    if(!outcome||!activeRef.current)return;
    const current=capture.latest();
    if(!current.pending || current.pending.rows.map(r=>r.id).join("|")!==submission.rows.map(r=>r.id).join("|"))return;
    const fallidos=outcome.results.filter(r=>!r.ok);
    const recibidos=outcome.results.length-fallidos.length;
    // Complete only after the central server confirmation. Keep the frozen
    // submission if storage fails; the same IDs can be reconciled again.
    if(!capture.write(finishWarrantySubmission(current,submission,outcome.results))){
      toast.error("La respuesta llegó, pero la copia local no pudo actualizarse. Revisa los expedientes antes de reintentar.");
      return;
    }
    if(recibidos){
      toast.success(submission.source==="single"?t("warranty.created"):
        t("warranty.batchReceived")+" · "+t("warranty.lotSummary",{count:recibidos}));
    }
    // Never upload again automatically for cases recovered by stable ID.
    await subirSiHayArchivo(archivo,outcome.newIds,t);
    if(!activeRef.current)return;
    if(submission.hadAttachment && (!archivo||outcome.recoveredIds.length)){
      toast.warning("Revisa los documentos de las garantías recuperadas. Si falta el archivo, adjúntalo desde el detalle.");
    }
    if(recibidos){
      if(submission.kind==="previa"||submission.kind==="convert"){
        if(!fallidos.length)setArchivoLotePrevias(null);
      }else if(submission.source==="single")setArchivoUno(null);
      else if(!fallidos.length)setArchivoLote(null);
    }
    const existentes=fallidos.filter(r=>r.motivo_error==="errors.previaSerialInSystem");
    setAviso(fallidos.length?{
      tone:existentes.length===fallidos.length?"warning":"error",
      text:[t("warranty.lotFailedTitle",{count:fallidos.length}),
        ...(existentes.length?[String(existentes.length)+" IMEI ya están registrados en inventario. Usa «Recibir por IMEI» para procesarlos con sus datos guardados."]:[]),
        ...fallidos.filter(r=>r.motivo_error!=="errors.previaSerialInSystem").map(r=>t("warranty.lotFailed",{serial:r.imei,reason:textoDeFallo(r)}))].join("\n"),
    }:submission.kind==="imei"&&submission.source==="single"&&submission.rows[0].noSerial?{
      tone:"info",text:"Equipo recibido con código temporal "+submission.rows[0].imei+". Registra el IMEI real cuando regrese del servicio técnico antes de cerrar la garantía.",
    }:null);
  };

  const startSubmission=async(kind:IntakeKind,source:IntakeSource,rows:Omit<IntakeRow,"id">[],archivo:File|null)=>{
    if(capture.latest().pending||!rows.length)return;
    if(rows.some(r=>!r.imei.trim()||!r.reason.trim())){toast.error("Completa los seriales y las observaciones.");return;}
    try{if(app.leerOperacionPendiente?.()){toast.error("Verifica primero la operación pendiente en el indicador de conexión.");return;}}catch{return;}
    const submission=prepareWarrantySubmission(kind,source,rows,Boolean(archivo));
    if(!capture.write({...capture.latest(),pending:submission})){
      toast.error("No se pudo proteger la captura local. No se envió ninguna garantía.");
      return;
    }
    await sendSubmission(submission,archivo);
  };

  const recibirUno=async()=>{
    if(modo==="imei"&&sinSerialUno){
      await startSubmission("imei","single",[{imei:sinSerialUno.codigoTemporal,reason:sinSerialUno.motivo,customer:sinSerialUno.cliente,reference:sinSerialUno.referencia,noSerial:true}],archivoUno);
    }else if(unidadEncontrada){
      await startSubmission(modoDeSerial,"single",[{imei:unidadEncontrada.serial,reason:motivoUno}],archivoUno);
    }
  };
  const recibirLote=async()=>startSubmission(modoDeSerial,"lot",lote.map(item=>({
    imei:item.imei,reason:loteObs[item.imei]??item.obs,noSerial:item.sinImei,
    customer:item.sinImei?item.cliente:undefined,reference:item.sinImei?item.producto:undefined,
  })),archivoLote);

  const agregarLotePrevia=()=>{
    const valor=previaLoteDraft.imei.trim();
    if(lotePrevias.some(item=>item.imei.toLowerCase()===valor.toLowerCase())){
      setAviso({tone:"info",text:t("warranty.notice.duplicate",{serial:valor})});return;
    }
    if(!patchPrevious(p=>({...p,lot:[...p.lot,{imei:valor,referencia:p.row.referencia.trim(),cliente:p.row.cliente.trim(),fecha:p.row.fecha,motivo:p.row.motivo.trim()}],
      row:{imei:"",referencia:"",cliente:p.row.cliente,fecha:"",motivo:""}})))return;
    setAviso(null);
  };
  const previousRow=(item:PreviousCapture["single"]):Omit<IntakeRow,"id">=>({imei:item.imei,reason:item.motivo,reference:item.referencia,customer:item.cliente,date:item.fecha||undefined});
  const recibirLotePrevias=async()=>startSubmission("previa","lot",lotePrevias.map(previousRow),archivoLotePrevias);
  const recibirPreviasPendientesPorImei=async()=>{
    const candidates=new Set(previasPendientesPorImei);
    await startSubmission("convert","lot",lotePrevias.filter(item=>candidates.has(item.imei.toLowerCase())).map(previousRow),archivoLotePrevias);
  };
  const recibirPrevia=async()=>startSubmission("previa","single",[previousRow(previa)],null);

  // ---------- Bandeja ----------
  const enviarSeleccionados = async (tecnicoId: string) => {
    if (seleccionados.size === 0) return;
    const result = await runAction(
      (db2, actor) => enviarATecnico(db2, actor, { warrantyIds: [...seleccionados], tecnicoId }),
      { success: "warranty.sentToTecnico" },
    );
    if (result !== null) setSeleccionados(new Set());
  };

  const toggleSeleccion = (id: string) =>
    setSeleccionados((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Solo imprime los casos que siguen en Recibidos y fueron seleccionados. */
  const garantiasRecibidasSeleccionadas = () =>
    vistas.filter((view) => view.warranty.status === "recibido" && seleccionados.has(view.warranty.id));

  const imprimirEtiquetasSeleccionadas = () => {
    const seleccion = garantiasRecibidasSeleccionadas();
    if (seleccion.length === 0) return;

    const etiquetas = seleccion.flatMap((view) => {
      const info = warrantyInfo(view);
      const serial = info.serial?.trim();
      return serial ? [{ producto: info.producto, serial, nota: view.warranty.code }] : [];
    });
    const omitidas = seleccion.length - etiquetas.length;

    if (etiquetas.length === 0) {
      toast.error(t("warranty.labelsNoSerial"));
      return;
    }

    imprimirEtiquetas(etiquetas);
    toast.success(t("warranty.labelsReady", { count: etiquetas.length }));
    if (omitidas > 0) {
      toast.warning(t("warranty.labelsSkippedNoSerial", { count: omitidas }));
    }
  };

  const cantidadEtiquetasSeleccionadas = garantiasRecibidasSeleccionadas().length;

  const toggleLoteAbierto = (key: string) =>
    setLotesAbiertos((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** Marca o desmarca de una vez todos los equipos de un lote. */
  const toggleSeleccionLote = (lote: LoteRecibido) =>
    setSeleccionados((previous) => {
      const next = new Set(previous);
      const ids = lote.views.map((view) => view.warranty.id);
      if (ids.every((id) => next.has(id))) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });

  const devolverSeleccionadosABodega = async (observacionInspeccion: string): Promise<boolean> => {
    const ids = [...seleccionados].filter((id) =>
      vistas.some((view) => view.warranty.id === id && view.warranty.status === "recibido"),
    );
    if (ids.length === 0) return false;
    const result = await runAction(
      (db2, actor) => devolverGarantiasABodega(db2, actor, { warrantyIds: ids, inspeccionAptaVenta: true, observacionInspeccion }),
      { success: "warranty.batchReturnedToStock" },
    );
    if (result !== null) setSeleccionados(new Set());
    return result !== null;
  };

  const agruparEnLotes = (lista: WarrantyView[]): LoteRecibido[] => {
    const lotes = new Map<string, LoteRecibido>();
    for (const view of lista) {
      const { key, title, subtitle, origin } = infoLote(view);
      const actual = lotes.get(key) ?? { key, title, subtitle, origin, views: [] };
      actual.views.push(view);
      lotes.set(key, actual);
    }
    // Ordena también las tarjetas dentro de cada lote, aunque el filtro de origen cambie
    // el orden de entrada. El primer equipo de cada lote define su posición global.
    const lotesOrdenados = [...lotes.values()].map((lote) => {
      const esServicio = lote.views[0]?.warranty.status === "en_servicio_tecnico";
      return {
        ...lote,
        // En Servicio, conserva la antigüedad de recepción dentro de cada referencia.
        // En Recibidos y Reenvío se mantiene primero el caso más reciente.
        views: esServicio
          ? [...lote.views].sort((a, b) =>
              compararVistasGarantiaPorReferencia(a, b) ||
              a.warranty.receivedAt.localeCompare(b.warranty.receivedAt) ||
              a.warranty.code.localeCompare(b.warranty.code, "es", { numeric: true }),
            )
          : ordenarVistasGarantiaPorReferencia(lote.views),
      };
    });
    return lotesOrdenados.sort((a, b) => {
      const referencia = compararVistasGarantiaPorReferencia(a.views[0], b.views[0]);
      if (referencia !== 0) return referencia;
      const origen = ORDEN_ORIGEN[a.origin] - ORDEN_ORIGEN[b.origin];
      if (origen !== 0) return origen;
      const fechaA = a.views[0]?.warranty.receivedAt ?? "";
      const fechaB = b.views[0]?.warranty.receivedAt ?? "";
      const esServicio = a.views[0]?.warranty.status === "en_servicio_tecnico" &&
        b.views[0]?.warranty.status === "en_servicio_tecnico";
      return (esServicio ? fechaA.localeCompare(fechaB) : fechaB.localeCompare(fechaA)) ||
        a.title.localeCompare(b.title, "es");
    });
  };

  const agruparHistorial = (lista: WarrantyView[]): LoteRecibido[] => {
    const lotes = new Map<string, LoteRecibido>();
    for (const view of ordenarVistasGarantiaPorReferencia(lista)) {
      const { key, title, subtitle, origin } = infoHistorial(view);
      const actual = lotes.get(key) ?? { key, title, subtitle, origin, views: [] };
      actual.views.push(view);
      lotes.set(key, actual);
    }
    return [...lotes.values()].sort((a, b) => {
      const referencia = compararVistasGarantiaPorReferencia(a.views[0], b.views[0]);
      if (referencia !== 0) return referencia;
      if (a.origin !== b.origin) return ORDEN_ORIGEN[a.origin] - ORDEN_ORIGEN[b.origin];
      const fechaA = Math.max(...a.views.map((view) => Date.parse(view.warranty.receivedAt) || 0));
      const fechaB = Math.max(...b.views.map((view) => Date.parse(view.warranty.receivedAt) || 0));
      return fechaB - fechaA || a.title.localeCompare(b.title, "es");
    });
  };

  // ---------- Exportar garantías recibidas ----------
  /** Casos a exportar: lo seleccionado si hay selección, si no todos los recibidos. */
  const recibidosParaExportar = () => {
    const recibidos = porTab(["recibido"]);
    const lista =
      seleccionados.size > 0
        ? recibidos.filter((view) => seleccionados.has(view.warranty.id))
        : recibidos;
    if (lista.length === 0) {
      toast.error(t("export.noData"));
      return null;
    }
    return lista;
  };

  /** Agrupa los casos por el pedido en común, conservando el orden de la lista. */
  const lotesRecibidos = () => {
    const lista = recibidosParaExportar();
    if (!lista) return null;

    const lotes = new Map<string, { title: string; items: WarrantyCard[] }>();
    for (const view of lista) {
      const info = warrantyInfo(view);
      // Con pedido, el lote es el pedido. Sin pedido, se agrupa por cliente para
      // que tampoco se mezclen equipos de clientes distintos.
      const clave = view.order
        ? `pedido:${view.order.id}`
        : `sin-pedido:${view.warranty.customerId ?? view.warranty.clienteManual ?? "sin-datos"}`;
      const cliente = view.warranty.clienteManual?.trim() || view.customer?.name;
      const base = view.order
        ? `${t("export.pedido")} ${view.order.code}`
        : t("export.withoutOrder");
      const actual = lotes.get(clave) ?? {
        title: cliente ? `${base} · ${cliente}` : base,
        items: [],
      };
      actual.items.push({
        product: info.producto,
        serial: info.serial,
        receivedAt: view.warranty.receivedAt,
        location: view.unit?.location,
        reason: view.warranty.reason,
      });
      lotes.set(clave, actual);
    }
    return [...lotes.values()];
  };

  const exportarRecibidosPdf = () => {
    const groups = lotesRecibidos();
    if (!groups) return;
    const total = groups.reduce((suma, group) => suma + group.items.length, 0);
    exportWarrantyPdf({
      title: t("export.warrantiesTitle"),
      subtitle: exportSubtitleEquipos(
        total,
        seleccionados.size > 0 ? t("export.selectionNote") : undefined,
      ),
      groups,
      filename: `garantias-recibidas-${todayIso()}.pdf`,
      labels: {
        serial: t("export.serial"),
        received: t("export.received"),
        units: (count) => t("export.unitsCount", { count }),
      },
    });
  };

  const filasExportarRecibidos = () => {
    const lista = recibidosParaExportar();
    if (!lista) return null;
    return lista.map((view) => {
      const info = warrantyInfo(view);
      return [
        view.warranty.code,
        info.serial ?? "—",
        info.producto,
        info.cliente,
        view.order?.code ?? "—",
        formatDateTime(view.warranty.receivedAt),
        view.warranty.reason ?? "—",
        t(`warrantyStatus.${view.warranty.status}`),
        t(`warranty.origin.${getWarrantyOrigin(view.warranty, view.order)}`),
      ];
    });
  };

  const exportarRecibidosExcel = () => {
    const body = filasExportarRecibidos();
    if (!body) return;
    exportExcel({
      filename: `garantias-recibidas-${todayIso()}.xlsx`,
      sheets: [
        {
          name: "Garantías recibidas",
          title: `${t("export.warrantiesTitle")} — ${exportCompanyName(db.settings.companyName)}`,
          subtitle: exportSubtitle(body.length),
          columns: [
            t("warranty.code"),
            t("export.serial"),
            t("export.producto"),
            t("export.cliente"),
            t("export.pedido"),
            t("export.fechaRecepcion"),
            t("warranty.reason"),
            t("export.estado"),
            t("warranty.origin.label"),
          ],
          rows: body,
          wrapColumns: [6],
        },
      ],
    });
  };

  // ---------- Exportar garantías en servicio técnico ----------
  /** Primero por referencia/modelo ascendente; dentro del mismo modelo, los casos más antiguos primero. */
  const enServicioOrdenado = () =>
    [...porTab(["en_servicio_tecnico"])].sort((a, b) =>
      compararVistasGarantiaPorReferencia(a, b) ||
      a.warranty.receivedAt.localeCompare(b.warranty.receivedAt) ||
      a.warranty.code.localeCompare(b.warranty.code, "es", { numeric: true }),
    );

  const servicioParaExportar = () => {
    const lista = enServicioOrdenado();
    if (lista.length === 0) {
      toast.error(t("export.noData"));
      return null;
    }
    return lista;
  };

  /** Mismos lotes que se ven en pantalla (por pedido, falla de inventario o garantía previa),
   * en el mismo orden: falla de inventario, luego normal, luego previa. */
  const lotesServicio = () => {
    const lista = servicioParaExportar();
    if (!lista) return null;

    const lotes = new Map<string, { title: string; origin: WarrantyOrigin; items: WarrantyCard[] }>();
    for (const view of lista) {
      const info = warrantyInfo(view);
      const { key, title, subtitle, origin } = infoLote(view);
      const actual = lotes.get(key) ?? {
        title: subtitle ? `${title} · ${subtitle}` : title,
        origin,
        items: [],
      };
      actual.items.push({
        product: info.producto,
        serial: info.serial,
        receivedAt: view.warranty.receivedAt,
        location: view.unit?.location,
        reason: view.warranty.reason,
        technician: view.tecnico?.nombre,
      });
      lotes.set(key, actual);
    }
    return [...lotes.values()].sort((a, b) => ORDEN_ORIGEN[a.origin] - ORDEN_ORIGEN[b.origin]);
  };

  const exportarServicioPdf = () => {
    const groups = lotesServicio();
    if (!groups) return;
    const total = groups.reduce((suma, group) => suma + group.items.length, 0);
    exportWarrantyPdf({
      title: t("export.servicioTitle"),
      subtitle: exportSubtitleEquipos(total),
      groups,
      filename: `garantias-en-servicio-${todayIso()}.pdf`,
      labels: {
        serial: t("export.serial"),
        received: t("export.received"),
        units: (count) => t("export.unitsCount", { count }),
        technician: t("export.tecnico"),
      },
    });
  };

  const filasExportarServicio = () => {
    const lista = servicioParaExportar();
    if (!lista) return null;
    return lista.map((view) => {
      const info = warrantyInfo(view);
      return [
        view.warranty.code,
        info.serial ?? "—",
        info.producto,
        info.cliente,
        view.order?.code ?? "—",
        view.tecnico?.nombre ?? "—",
        formatDateTime(view.warranty.receivedAt),
        diasPorCaso.get(view.warranty.id) ?? 0,
        view.warranty.reason ?? "—",
        t(`warranty.origin.${getWarrantyOrigin(view.warranty, view.order)}`),
      ];
    });
  };

  const exportarServicioExcel = () => {
    const body = filasExportarServicio();
    if (!body) return;
    exportExcel({
      filename: `garantias-en-servicio-${todayIso()}.xlsx`,
      sheets: [
        {
          name: "Garantías en servicio",
          title: `${t("export.servicioTitle")} — ${exportCompanyName(db.settings.companyName)}`,
          subtitle: exportSubtitle(body.length),
          columns: [
            t("warranty.code"),
            t("export.serial"),
            t("export.producto"),
            t("export.cliente"),
            t("export.pedido"),
            t("export.tecnico"),
            t("export.fechaRecepcion"),
            t("export.diasEnServicio"),
            t("warranty.reason"),
            t("warranty.origin.label"),
          ],
          rows: body,
          wrapColumns: [8],
        },
      ],
    });
  };

  // ---------- Reenvío pendiente: filtros y exportación ----------
  const reenvioTodos = porTab(["reenvio_pendiente"]);
  const reenvioFiltrados = filtrarReenvio(reenvioTodos, filtroReenvio);
  const tecnicosReenvio = (() => {
    const porId = new Map<string, { id: string; nombre: string }>();
    for (const view of reenvioTodos) {
      if (view.tecnico) porId.set(view.tecnico.id, view.tecnico);
    }
    return [...porId.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
  })();

  /** Los filtros activos, escritos para que el archivo diga con qué criterio se generó. */
  const notaFiltrosReenvio = () => {
    if (!hayFiltroReenvio(filtroReenvio)) return undefined;
    const partes: string[] = [];
    if (filtroReenvio.texto.trim()) {
      partes.push(`${t("warranty.reenvio.busqueda")}: "${filtroReenvio.texto.trim()}"`);
    }
    if (filtroReenvio.resolucion) {
      partes.push(`${t("export.resolucion")}: ${t(`warrantyResolution.${filtroReenvio.resolucion}`)}`);
    }
    if (filtroReenvio.origen) {
      partes.push(`${t("warranty.origin.label")}: ${t(`warranty.origin.${filtroReenvio.origen}`)}`);
    }
    if (filtroReenvio.tecnicoId) {
      const nombre = tecnicosReenvio.find((tecnico) => tecnico.id === filtroReenvio.tecnicoId)?.nombre;
      if (nombre) partes.push(`${t("export.tecnico")}: ${nombre}`);
    }
    if (filtroReenvio.desde) partes.push(`${t("export.desde")}: ${filtroReenvio.desde}`);
    if (filtroReenvio.hasta) partes.push(`${t("export.hasta")}: ${filtroReenvio.hasta}`);
    return partes.join(" · ");
  };

  const reenvioParaExportar = () => {
    if (reenvioFiltrados.length === 0) {
      toast.error(t("export.noData"));
      return null;
    }
    return reenvioFiltrados;
  };

  /** Mismos lotes que se ven en pantalla, en el mismo orden (falla de inventario, normal, previa). */
  const lotesReenvio = () => {
    const lista = reenvioParaExportar();
    if (!lista) return null;
    const lotes = new Map<string, { title: string; origin: WarrantyOrigin; items: WarrantyCard[] }>();
    for (const view of lista) {
      const info = warrantyInfo(view);
      const { key, title, subtitle, origin } = infoLote(view);
      const actual = lotes.get(key) ?? {
        title: subtitle ? `${title} · ${subtitle}` : title,
        origin,
        items: [],
      };
      actual.items.push({
        product: info.producto,
        serial: info.serial,
        receivedAt: view.warranty.receivedAt,
        location: view.unit?.location,
        reason: view.warranty.reason,
        technician: view.tecnico?.nombre,
        resolution: view.warranty.resolucion
          ? t(`warrantyResolution.${view.warranty.resolucion}`)
          : undefined,
      });
      lotes.set(key, actual);
    }
    return [...lotes.values()].sort((a, b) => ORDEN_ORIGEN[a.origin] - ORDEN_ORIGEN[b.origin]);
  };

  const exportarReenvioPdf = () => {
    const groups = lotesReenvio();
    if (!groups) return;
    const total = groups.reduce((suma, group) => suma + group.items.length, 0);
    exportWarrantyPdf({
      title: t("export.reenvioTitle"),
      subtitle: exportSubtitleEquipos(total, notaFiltrosReenvio()),
      groups,
      filename: `garantias-reenvio-${todayIso()}.pdf`,
      labels: {
        serial: t("export.serial"),
        received: t("export.received"),
        units: (count) => t("export.unitsCount", { count }),
        technician: t("export.tecnico"),
      },
    });
  };

  const exportarReenvioExcel = () => {
    const lista = reenvioParaExportar();
    if (!lista) return;
    const body = lista.map((view) => {
      const info = warrantyInfo(view);
      const reemplazo = view.warranty.replacementUnitId
        ? db.units.find((unit) => unit.id === view.warranty.replacementUnitId)?.serial
        : undefined;
      return [
        view.warranty.code,
        info.serial ?? "—",
        info.producto,
        info.cliente,
        view.order?.code ?? "—",
        view.tecnico?.nombre ?? "—",
        view.warranty.resolucion ? t(`warrantyResolution.${view.warranty.resolucion}`) : "—",
        reemplazo ?? "—",
        formatDateTime(view.warranty.receivedAt),
        diasPorCaso.get(view.warranty.id) ?? 0,
        view.warranty.reason ?? "—",
        t(`warranty.origin.${getWarrantyOrigin(view.warranty, view.order)}`),
      ];
    });
    exportExcel({
      filename: `garantias-reenvio-${todayIso()}.xlsx`,
      sheets: [
        {
          name: "Garantías en reenvío",
          title: `${t("export.reenvioTitle")} — ${exportCompanyName(db.settings.companyName)}`,
          subtitle: exportSubtitle(body.length, notaFiltrosReenvio()),
          columns: [
            t("warranty.code"),
            t("export.serial"),
            t("export.producto"),
            t("export.cliente"),
            t("export.pedido"),
            t("export.tecnico"),
            t("export.resolucion"),
            t("export.serialReemplazo"),
            t("export.fechaRecepcion"),
            t("export.diasPendiente"),
            t("warranty.reason"),
            t("warranty.origin.label"),
          ],
          rows: body,
          wrapColumns: [10],
        },
      ],
    });
  };

  // ---------- Buscar IMEI ----------
  const buscarPorImei = (serial: string) => {
    const valor = serial.trim();
    if (!valor) return;
    setBuscarResultado(valor);
  };

  const renderAviso = () =>
    aviso ? (
      <div
        role="alert"
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm",
          aviso.tone === "error" && "border-destructive/40 bg-destructive/10 text-destructive",
          aviso.tone === "warning" && "border-warning/40 bg-warning/10 text-warning",
          aviso.tone === "info" && "border-info/40 bg-info/10 text-info",
        )}
      >
        <span className="whitespace-pre-line">{aviso.text}</span>
        {aviso.previaSerial ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => usarComoPrevia(aviso.previaSerial ?? "")}
          >
            {t("warranty.usePrevia")}
          </Button>
        ) : null}
      </div>
    ) : null;

  const renderCard = (view: WarrantyView, compactGroupOrigin?: WarrantyOrigin, serviceCompact = false, historyCompact = false) => {
    const info = warrantyInfo(view);
    const isOpen = view.open;
    const notaFinal = view.events.length > 0 ? view.events[view.events.length - 1].notes ?? "" : "";
    const notaFinalNormalizada = notaFinal.toLocaleLowerCase();
    const finalDisponible = notaFinalNormalizada.includes("disponible en bodega");
    const finalEntregado = notaFinalNormalizada.includes("entregado al cliente");
    const finalRetirado = notaFinalNormalizada.includes("retirado del inventario");
    const estancadaDias = isOpen ? (diasPorCaso.get(view.warranty.id) ?? 0) : 0;
    const identity = (<>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-tabular truncate text-sm font-semibold">
              {view.warranty.code}
            </p>
            <p className="nx-ticket-serial font-tabular mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              {info.serial ?? "—"}
              {info.serial && esCodigoInterno(info.serial) ? <PendingImeiBadge /> : null}
            </p>
          </div>
          <div className="nx-ticket-status flex shrink-0 flex-col items-end gap-1">
            <WarrantyStatusBadge status={view.warranty.status} />
            {!isOpen && finalDisponible ? <Badge label={t("warranty.finalDestination.stock")} withDot={false} /> : null}
            {!isOpen && finalEntregado ? <Badge label={t("warranty.finalDestination.customer")} withDot={false} /> : null}
            {!isOpen && finalRetirado ? <Badge label={t("warranty.finalDestination.retired")} withDot={false} /> : null}
            {compactGroupOrigin !== getWarrantyOrigin(view.warranty, view.order) ? <WarrantyOriginBadge origin={getWarrantyOrigin(view.warranty, view.order)} /> : null}
            {estancadaDias >= DIAS_GARANTIA_ESTANCADA ? (
              <Badge
                tone={estancadaDias >= DIAS_GARANTIA_CRITICA ? "destructive" : "warning"}
                label={t("warranty.stalled", { count: estancadaDias })}
                withDot={false}
              />
            ) : null}
          </div>
        </div>
        <div className="nx-ticket-product mt-2 flex min-w-0 items-center gap-2">
          <ProductThumbnail src={view.product?.imageUrl} alt={info.producto} size="sm" />
          <p className="truncate text-sm">{info.producto}</p>
        </div>
        <p className="nx-ticket-customer truncate text-xs text-muted-foreground">{info.cliente}</p>
    </>);
    const outcome = (<>
        {view.warranty.replacementUnitId ? (
          <p className="mt-1 break-all text-xs font-medium text-primary">
            Serial de reemplazo para el cliente: {db.units.find((unit) => unit.id === view.warranty.replacementUnitId)?.serial ?? "—"}
          </p>
        ) : null}
        {!isOpen && view.events.length > 0 && view.events[view.events.length - 1].notes ? (
          <p className="nx-ticket-final-note mt-2 rounded-md bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground">
            {view.events[view.events.length - 1].notes}
          </p>
        ) : null}
    </>);
    const metadata = (<>
        {serviceCompact || historyCompact ? (
          <div className="nx-service-ticket-meta">
            <p className="nx-ticket-date text-xs text-muted-foreground">{formatDateTime(view.warranty.receivedAt)}</p>
            {view.tecnico ? <p className="nx-ticket-technician text-xs text-muted-foreground">{t("warranty.tecnico")}: {view.tecnico.nombre}</p> : null}
          </div>
        ) : (
          <>
            <p className="nx-ticket-date mt-1 text-xs text-muted-foreground">{formatDateTime(view.warranty.receivedAt)}</p>
            {view.tecnico ? <p className="nx-ticket-technician mt-1 text-xs text-muted-foreground">{t("warranty.tecnico")}: {view.tecnico.nombre}</p> : null}
          </>
        )}
    </>);
    const resolution = (<>
        {view.warranty.resolucion ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge
              label={t(`warrantyResolution.${view.warranty.resolucion}`)}
              withDot={false}
            />
          </div>
        ) : null}
        {view.warranty.diagnostico ? (
          <p className="mt-2 text-xs text-muted-foreground">{view.warranty.diagnostico}</p>
        ) : null}
    </>);
    const actions = (
        <div className="nx-service-ticket-actions mt-3 flex flex-wrap items-center gap-2">
          {isOpen && garantiaSinImeiPendiente(view.warranty) ? (
            <RegistrarImeiDialog warranty={view.warranty}
              trigger={<Button size="sm" className="bg-amber-600 text-white hover:bg-amber-700">Registrar IMEI obligatorio</Button>} />
          ) : null}
          {isOpen ? (
            <>
              {view.warranty.status === "recibido" ? (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={seleccionados.has(view.warranty.id)}
                    onChange={() => toggleSeleccion(view.warranty.id)}
                  />
                  {t("common.select")}
                </label>
              ) : null}
              {view.warranty.status === "en_servicio_tecnico" ? (
                <>
                  <DiagnosticoDialog
                    warranty={view.warranty}
                    trigger={<Button size="sm" variant="outline">{t("warranty.diagnose")}</Button>}
                  />
                  <DevolverDialog
                    warranty={view.warranty}
                    trigger={
                      <Button size="sm" variant="ghost" className="text-destructive">
                        {t("warranty.return")}
                      </Button>
                    }
                  />
                </>
              ) : null}
              {view.warranty.status === "reenvio_pendiente" ? (
                <>
                  <EntregarDialog
                    warranty={view.warranty}
                    trigger={
                      <Button size="sm">
                        {getWarrantyOrigin(view.warranty, view.order) === "falla_inventario"
                          ? (view.warranty.resolucion === "cambio"
                              ? t("warranty.inventoryChangeConfirm")
                              : t("warranty.resolveToStock"))
                          : t("warranty.deliver")}
                      </Button>
                    }
                  />
                  <DevolverDialog
                    warranty={view.warranty}
                    trigger={
                      <Button size="sm" variant="outline" className="text-destructive">
                        {t("warranty.return")}
                      </Button>
                    }
                  />
                </>
              ) : null}
              {view.warranty.status === "recibido" ? (
                <DevolverDialog
                  warranty={view.warranty}
                  trigger={
                    <Button size="sm" variant="ghost" className="text-destructive">
                      {t("warranty.return")}
                    </Button>
                  }
                />
              ) : null}
            </>
          ) : null}
          <DeshacerEstadoButton warranty={view.warranty} />
          <Button size="sm" variant="ghost" asChild>
            <Link to={`/garantias/${view.warranty.id}`}>{t("common.view")}</Link>
          </Button>
        </div>
    );
    return (
      <div id={`garantia-operativa-${view.warranty.id}`} key={view.warranty.id} data-selected={seleccionados.has(view.warranty.id)} data-focused={focusId === view.warranty.id} className={cn("nx-service-ticket surface-hover scroll-mt-24 rounded-lg border bg-card p-4 shadow-sm", focusId === view.warranty.id && "border-primary ring-2 ring-primary/35 shadow-lg shadow-primary/10")}>
        {historyCompact ? (
          <>
            <div className="nx-history-identity">{identity}{metadata}</div>
            <div className="nx-history-outcome">{outcome}{resolution}</div>
            {actions}
          </>
        ) : (
          <>{identity}{outcome}{metadata}{resolution}{actions}</>
        )}
      </div>
    );
  };

  return (
    <div className="nx-management nx-warranties nx-warranties-premium nx-warranties-service nx-warranties-refined nx-warranties-emerald space-y-4 stagger">
      <header className="nx-service-hero">
        <div className="nx-warranty-heading">
          <span className="nx-warranty-heading-icon" aria-hidden="true"><ShieldCheck /></span>
          <PageHeader
            className="nx-service-hero-content"
            title={t("warranty.title")}
            description={t("warranty.subtitle")}
          />
        </div>
        <Button className="nx-warranty-stat-trigger" type="button" variant="default" size="sm" aria-expanded={mostrarEstadisticas} aria-controls="nx-warranty-statistics" onClick={() => setMostrarEstadisticas((actual) => !actual)}>
          <BarChart3 aria-hidden="true" />
          {mostrarEstadisticas ? "Ocultar estadísticas" : "Ver estadísticas"}
        </Button>
      </header>

      <section id="nx-warranty-statistics" className="nx-warranty-stats nx-service-insights space-y-3 rounded-xl border bg-card p-4 shadow-sm" data-expanded={mostrarEstadisticas} hidden={!mostrarEstadisticas}>
        <h2 className="flex items-center gap-2 text-sm font-semibold">Estadísticas de garantías</h2>
        {mostrarEstadisticas ? (
          <div className="space-y-4">
            <div className="nx-service-insight-filters grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs font-medium">Desde
                <Input type="date" value={estadisticaDesde} onChange={(event) => setEstadisticaDesde(event.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">Hasta
                <Input type="date" value={estadisticaHasta} onChange={(event) => setEstadisticaHasta(event.target.value)} />
              </label>
              <label className="space-y-1 text-xs font-medium">Referencia
                <select value={estadisticaReferencia} onChange={(event) => setEstadisticaReferencia(event.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Todas las referencias</option>
                  {referenciasEstadisticas.map((referencia) => <option key={referencia} value={referencia}>{referencia}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">Filtros aplicados por fecha de recepción de la garantía.</p>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => { setEstadisticaDesde(""); setEstadisticaHasta(""); setEstadisticaReferencia(""); }}>Limpiar filtros</Button>
                <Button type="button" size="sm" onClick={exportarEstadisticas} disabled={estadisticas.total === 0}><FileSpreadsheet className="mr-2 h-4 w-4" /> Exportar CSV</Button>
              </div>
            </div>
            <div className="nx-service-insight-metrics grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Registradas", estadisticas.total],
                ["Abiertas", estadisticas.abiertas],
                ["Cerradas", estadisticas.cerradas],
                ["Promedio hasta resolución", estadisticas.promedioDias === null ? "Sin datos" : `${estadisticas.promedioDias.toFixed(1)} días`],
              ].map(([titulo, valor]) => <div key={titulo} className="nx-service-metric rounded-lg border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">{titulo}</p><p className="mt-1 text-xl font-bold tabular-nums">{valor}</p></div>)}
            </div>
            <div className="nx-service-insight-diagnostics grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Reparado", estadisticas.reparadas],
                ["Cambio", estadisticas.cambios],
                ["Defectuoso", estadisticas.defectuosas],
                ["Sin falla", estadisticas.sinFalla],
              ].map(([titulo, valor]) => <div key={titulo} className="nx-service-diagnostic rounded-lg border p-3"><p className="text-xs text-muted-foreground">Diagnóstico: {titulo}</p><p className="mt-1 text-xl font-semibold tabular-nums">{valor}</p></div>)}
            </div>
            <p className="text-xs text-muted-foreground">Los diagnósticos no equivalen al destino de entrega: un reembolso no se clasifica automáticamente como defectuoso. El reembolso no tiene un campo estadístico independiente en los registros actuales.</p>
            <div className="grid gap-4 lg:grid-cols-2">
              {[
                { titulo: "Referencias con más garantías", filas: estadisticas.referencias },
                { titulo: "Motivos de ingreso más frecuentes", filas: estadisticas.motivos },
              ].map(({ titulo, filas }) => (
                <div key={titulo} className="nx-service-ranking overflow-hidden rounded-lg border">
                  <h3 className="border-b bg-muted/30 px-4 py-3 text-sm font-semibold">{titulo}</h3>
                  {filas.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">Sin resultados para estos filtros.</p> : (
                    <div className="max-h-72 overflow-y-auto divide-y">
                      {filas.map(([nombre, cantidad], index) => (
                        <div key={nombre} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                          <span className="min-w-0 break-words"><span className="mr-2 text-xs text-muted-foreground">{index + 1}.</span>{nombre}</span>
                          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums">{cantidad}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <nav className="nx-warranty-tabs nx-service-workflow flex flex-wrap gap-2 rounded-lg border bg-card p-3 shadow-sm" aria-label="Etapas de la gestión de garantías">
        {TABS.map((option) => {
          const TabIcon = WORKFLOW_ICONS[option];
          return <Button
            key={option}
            data-active={tab === option}
            aria-pressed={tab === option}
            className="nx-service-workflow-tab"
            variant={tab === option ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setTab(option);
              setAviso(null);
            }}
          >
            <TabIcon className="nx-warranty-tab-icon" aria-hidden="true" />
            <span className="nx-warranty-tab-label">{t(`warranty.tab.${option}`)}</span>
            {badgeDeTab(option) > 0 ? (
              <span
                key={badgeDeTab(option)}
                className="nx-warranty-tab-count ml-1 animate-pop-in rounded-full bg-background/20 px-1.5 text-xs motion-reduce:animate-none"
              >
                {badgeDeTab(option)}
              </span>
            ) : null}
          </Button>;
        })}
        {totalEstancadas > 0 && (tab === "recibidos" || tab === "servicio" || tab === "reenvio") ? (
          <Button
            variant={soloEstancadas ? "default" : "outline"}
            size="sm"
            aria-pressed={soloEstancadas}
            onClick={() => setSoloEstancadas((activo) => !activo)}
            className="nx-service-stalled ml-auto"
          >
            <TriangleAlert />
            {t("warranty.onlyStalled")}
            <span className="ml-1 rounded-full bg-background/20 px-1.5 text-xs">
              {totalEstancadas}
            </span>
          </Button>
        ) : null}
      </nav>

      {/* ============ RECIBIR ============ */}
      {tab === "recibir" ? (
        <section className="nx-warranty-intake nx-service-intake nx-intake-refined animate-fade-in space-y-3 rounded-lg border bg-card p-4" data-mode={modo}>
          <div className="nx-service-intake-title">
            <span className="nx-service-intake-glyph" aria-hidden="true"><ArrowDownToLine size={22} /></span>
            <h2>Registrar ingreso de garantía</h2>
          </div>
          {capture.status==="unavailable"?<p role="alert" className="text-xs text-destructive">Autoguardado no disponible. Revisa el almacenamiento antes de registrar garantías.</p>:null}
          {capture.status==="restored"&&!pending?<p role="status" className="text-xs text-primary">Capturas locales recuperadas. Revisa los equipos antes de registrar.</p>:null}
          {pending?<div className="space-y-2 rounded-lg border border-primary/25 p-3 text-sm">
            <p className="font-semibold">Recepción pendiente de confirmar · {pending.rows.length} {pending.rows.length===1?"equipo":"equipos"}</p>
            <p className="text-xs text-muted-foreground">No se reenvía automáticamente. Verifica primero el indicador de conexión. Al reintentar, se reconocen los expedientes ya registrados y solo se envían los restantes con sus identificadores originales.</p>
            {pending.hadAttachment?<p className="text-xs text-muted-foreground">Los documentos no se guardan en el borrador. Revisa los archivos en cada expediente.</p>:null}
            {pending.rows.flatMap(row=>{const existing=db.warranties.find(w=>w.id===row.id&&w.createdBy===app.user?.id);return existing?[<Link key={row.id} className="mr-2 text-xs underline" to={"/garantias/"+existing.id}>{existing.code}</Link>]:[];})}
            <Button type="button" size="sm" variant="outline" disabled={sending||runAction.pending} onClick={()=>void recibirSinDuplicar(()=>sendSubmission(pending,null))}>Verificar y reintentar recepción</Button>
          </div>:null}
          <fieldset disabled={Boolean(pending)||sending} className="contents">
          <div className="nx-service-intake-modes flex flex-wrap gap-2">
            {(["imei", "previa", "falla"] as const).map((option) => {
              const ModeIcon = INTAKE_ICONS[option];
              return <Button
                key={option}
                data-active={modo === option}
                aria-pressed={modo === option}
                className="nx-service-intake-mode"
                variant={modo === option ? "secondary" : "ghost"}
                size="sm"
                onClick={() => {
                  if(option===modo || !setModo(option))return;
                  setAviso(null);
                  setArchivoUno(null);
                  setArchivoLote(null);
                }}
              >
                <ModeIcon aria-hidden="true" />
                {t(`warranty.mode.${option}`)}
              </Button>;
            })}
          </div>
          {modo === "falla" ? (
            <p className="text-xs text-muted-foreground">{t("warranty.inventoryFaultHint")}</p>
          ) : (
            <p className="nx-intake-inspection text-xs text-muted-foreground">
              <span>Revisa el equipo antes de recibirlo. Si el daño no tiene reparación, no lo ingreses.</span>
            </p>
          )}

          {modo === "imei" || modo === "falla" ? (
            <div className="space-y-3">
              <div className="nx-intake-capture-mode flex flex-wrap gap-2" role="group" aria-label="Modalidad de recepción">
                <Button
                  variant={imeiMode === "uno" ? "default" : "outline"}
                  aria-pressed={imeiMode === "uno"}
                  size="sm"
                  onClick={() => {
                    setImeiMode("uno");
                    setAviso(null);
                  }}
                >
                  {t("warranty.oneByOne")}
                </Button>
                <Button
                  variant={imeiMode === "lote" ? "default" : "outline"}
                  aria-pressed={imeiMode === "lote"}
                  size="sm"
                  onClick={() => {
                    setImeiMode("lote");
                    setAviso(null);
                  }}
                >
                  {t("warranty.byLot")}
                </Button>
              </div>

              {imeiMode === "uno" ? (
                <div className="space-y-3">
                  <SerialScanInput
                    className="nx-warranty-intake-scanner"
                    onScan={buscarUnidadParaGarantia}
                    hint={t(`warranty.scanHint.${modo}`)}
                  />
                  {modo === "imei" ? (
                    <Button className="nx-warranty-no-serial" type="button" variant="outline" size="sm" aria-pressed={Boolean(sinSerialUno)}
                      onClick={() => {
                        setAviso(null);
                        patchSerial(g=>({...g,unitId:null,reason:"",noSerial:sinSerialUno?null:{codigoTemporal:nuevoCodigoSinSerial(),cliente:"",referencia:"",motivo:""}}));
                      }}>
                      <Plus className="h-4 w-4" /> Apagado / sin serial
                    </Button>
                  ) : null}
                  {sinSerialUno && modo === "imei" ? (
                    <div className="nx-intake-pending space-y-3">
                      <p className="text-sm font-semibold">Recepción sin IMEI legible</p>
                      <p className="text-xs text-muted-foreground">
                        Código temporal: <strong className="font-mono">{sinSerialUno.codigoTemporal}</strong>.
                        Deberás registrar el IMEI real al regresar el celular del técnico.
                      </p>
                      <CamposSinSerial value={sinSerialUno}
                        onChange={(next) => setSinSerialUno({ ...next, codigoTemporal: sinSerialUno.codigoTemporal })}
                        clientes={clientesTecnologia} referencias={referenciasSinSerial} sufijo="uno" />
                      <SelectorDocumentoGarantia archivo={archivoUno} onChange={setArchivoUno} />
                      <Button type="button" loading={runAction.pending}
                        disabled={!sinSerialUno.cliente.trim() || !sinSerialUno.referencia.trim() || !sinSerialUno.motivo.trim()}
                        onClick={() => void recibirSinDuplicar(recibirUno)}>
                        Recibir equipo apagado
                      </Button>
                    </div>
                  ) : null}
                  {renderAviso()}
                  {unidadEncontrada ? (
                    <div
                      className="nx-intake-found space-y-3"
                      onKeyDown={onEnter(() => {
                        if (motivoUno.trim()) void recibirSinDuplicar(recibirUno);
                      })}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-tabular font-semibold">{unidadEncontrada.serial}</p>
                          <p className="text-sm text-muted-foreground">
                            {productoDeUnidad(unidadEncontrada)}
                          </p>
                        </div>
                        <Badge
                          label={t(`unitStatus.${unidadEncontrada.status}`)}
                          withDot={false}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {unidadInfo.folio ? <Badge label={`${t("nav.orders")}: ${unidadInfo.folio}`} withDot={false} /> : null}
                        {unidadInfo.cliente ? <Badge label={unidadInfo.cliente} withDot={false} /> : null}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="motivoUno">{t("warranty.reason")}</Label>
                        <Textarea
                          id="motivoUno"
                          rows={2}
                          value={motivoUno}
                          placeholder={t("warranty.reasonPlaceholder")}
                          onChange={(event) => setMotivoUno(event.target.value)}
                        />
                      </div>
                      <SelectorDocumentoGarantia archivo={archivoUno} onChange={setArchivoUno} />
                      <Button
                        type="button"
                        loading={runAction.pending}
                        disabled={!motivoUno.trim()}
                        onClick={() => void recibirSinDuplicar(recibirUno)}
                      >
                        {t("warranty.create")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-3">
                  <SerialScanInput
                    className="nx-warranty-intake-scanner"
                    onScan={agregarLote}
                    hint={t("warranty.scanContinuous")}
                  />
                  {modo === "imei" ? (
                    <Button className="nx-warranty-no-serial" type="button" variant="outline" size="sm" aria-pressed={Boolean(sinSerialLote)}
                      onClick={() => setSinSerialLote(sinSerialLote ? null : { cliente: "", referencia: "", motivo: "" })}>
                      <Plus className="h-4 w-4" /> Apagado / sin serial
                    </Button>
                  ) : null}
                  {sinSerialLote && modo === "imei" ? (
                    <div className="nx-intake-pending space-y-3">
                      <p className="text-sm font-semibold">Agregar un celular apagado al lote</p>
                      <p className="text-xs text-muted-foreground">
                        Cada celular recibe un código temporal distinto. El IMEI será obligatorio al regresar del taller.
                      </p>
                      <CamposSinSerial value={sinSerialLote} onChange={setSinSerialLote}
                        clientes={clientesTecnologia} referencias={referenciasSinSerial} sufijo="lote" />
                      <Button type="button"
                        disabled={!sinSerialLote.cliente.trim() || !sinSerialLote.referencia.trim() || !sinSerialLote.motivo.trim()}
                        onClick={agregarSinSerialLote}><Plus className="h-4 w-4" /> Agregar apagado al lote</Button>
                    </div>
                  ) : null}
                  {renderAviso()}
                  {lote.length > 0 ? (
                    <>
                      <ul
                        className="nx-intake-lot-list divide-y"
                        onKeyDown={onEnter(() => {
                          if (!lote.some((item) => !(loteObs[item.imei] ?? item.obs).trim())) {
                            void recibirSinDuplicar(recibirLote);
                          }
                        })}
                      >
                        {lote.map((item) => (
                          <li key={item.imei} className="p-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-tabular break-all text-sm">
                                  {item.sinImei ? "Código temporal: " : ""}{item.imei}
                                  {item.sinImei ? <span className="ml-2 text-amber-700 dark:text-amber-300">· IMEI pendiente</span> : null}
                                </p>
                                <p className="break-words text-xs text-muted-foreground">
                                  {item.producto} · {item.folio} · {item.cliente}
                                </p>
                              </div>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-destructive"
                                onClick={() => setLote((previous) => previous.filter((x) => x.imei !== item.imei))}
                              >
                                ✕
                              </Button>
                            </div>
                            <Textarea
                              rows={1}
                              className="mt-2 h-9"
                              placeholder={t("warranty.reason")}
                              value={loteObs[item.imei] ?? item.obs}
                              onChange={(event) =>
                                setLoteObs((previous) => ({ ...previous, [item.imei]: event.target.value }))
                              }
                            />
                          </li>
                        ))}
                      </ul>
                      <SelectorDocumentoGarantia archivo={archivoLote} onChange={setArchivoLote} />
                      <Button
                        type="button"
                        loading={runAction.pending}
                        disabled={lote.some((item) => !(loteObs[item.imei] ?? item.obs).trim())}
                        onClick={() => void recibirSinDuplicar(recibirLote)}
                      >
                        {t("warranty.receiveAll")}
                      </Button>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}

          {modo === "previa" ? (
            <div className="space-y-3">
              <div className="nx-intake-capture-mode flex flex-wrap gap-2" role="group" aria-label="Modalidad de recepción">
                <Button
                  variant={previaMode === "uno" ? "default" : "outline"}
                  aria-pressed={previaMode === "uno"}
                  size="sm"
                  onClick={() => {
                    setPreviaMode("uno");
                    setAviso(null);
                  }}
                >
                  {t("warranty.oneByOne")}
                </Button>
                <Button
                  variant={previaMode === "lote" ? "default" : "outline"}
                  aria-pressed={previaMode === "lote"}
                  size="sm"
                  onClick={() => {
                    setPreviaMode("lote");
                    setAviso(null);
                  }}
                >
                  {t("warranty.byLot")}
                </Button>
              </div>

              {previaMode === "uno" ? (
            <div
              className="nx-intake-previa-fields grid gap-3 sm:grid-cols-2"
              onKeyDown={onEnter(() => {
                if (previa.imei && previa.referencia && previa.cliente && previa.motivo) {
                  void recibirSinDuplicar(recibirPrevia);
                }
              })}
            >
              <div className="space-y-2">
                <Label>{t("warranty.previaSerial")}</Label>
                <Input
                  value={previa.imei}
                  placeholder="IMEI o serial"
                  onChange={(event) => {
                    consultaHistRef.current += 1;
                    setHistoricoPrevia({ serial: "", trace: null, buscando: false, aviso: null });
                    setPrevia({ ...previa, imei: event.target.value });
                  }}
                  className="font-tabular"
                />
                <Button type="button" variant="outline" size="sm"
                  disabled={historicoPrevia.buscando || previa.imei.trim().length < 5}
                  onClick={() => void consultarHistoricoPrevia(previa.imei)}>
                  {historicoPrevia.buscando ? "Consultando pedido…" : "Buscar venta en Techrez"}
                </Button>
                {historicoPrevia.serial.trim().toLowerCase() === previa.imei.trim().toLowerCase()
                  && historicoPrevia.trace ? (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs">
                    <p className="font-semibold">Pedido histórico: {historicoPrevia.trace.order.code}</p>
                    <p>Cliente: {historicoPrevia.trace.customer.name}</p>
                    <p>Referencia: {historicoPrevia.trace.product.name}</p>
                    <p>Estado: {historicoPrevia.trace.order.status}</p>
                  </div>
                ) : null}
                {historicoPrevia.serial.trim().toLowerCase() === previa.imei.trim().toLowerCase()
                  && historicoPrevia.aviso ? (
                  <p role="status" className="text-xs text-amber-700 dark:text-amber-300">{historicoPrevia.aviso}</p>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setPrevia({
                      ...previa,
                      imei: generarCodigoInterno(
                        (serial) =>
                          db.units.some((unit) => unit.serial === serial) ||
                          db.warranties.some((warranty) => warranty.imeiManual === serial),
                      ),
                    })
                  }
                >
                  <Plus />
                  {t("receptions.addPendingImei")}
                </Button>
              </div>
              <div className="space-y-2">
                <Label>{t("warranty.previaTipoEquipo")}</Label>
                <OptionSelect
                  value={previaTipo || undefined}
                  onChange={(tipo) => {
                    setPreviaTipo(tipo as TipoEquipoGarantiaPrevia | "");
                    setPrevia((actual) => ({ ...actual, referencia: "" }));
                  }}
                  options={TIPOS_EQUIPOS_GARANTIA_PREVIA.map((tipo) => ({
                    value: tipo, label: t(`productCat.${tipo}`),
                  }))}
                  emptyLabel={t("warranty.previaTipoPlaceholder")}
                  placeholder={t("warranty.previaTipoPlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("warranty.previaReferencia")}</Label>
                <OptionSelect
                  value={previa.referencia || undefined}
                  onChange={(referencia) => setPrevia((actual) => ({ ...actual, referencia }))}
                  options={referenciasPrevia.map((referencia) => ({ value: referencia, label: referencia }))}
                  placeholder={previaTipo ? t("warranty.previaReferenciaPlaceholder") : t("warranty.previaTipoFirst")}
                  emptyLabel={t("common.select")}
                  disabled={!previaTipo || referenciasPrevia.length === 0}
                />
                {previaTipo && referenciasPrevia.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("warranty.previaSinModelos")}</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label>{t("warranty.previaCliente")}</Label>
                <ClienteTecnologiaSelect
                  value={previa.cliente}
                  clientes={clientesTecnologia}
                  onChange={(cliente) => setPrevia({ ...previa, cliente })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("warranty.previaFecha")}</Label>
                <Input
                  type="date"
                  value={previa.fecha}
                  onChange={(event) => setPrevia({ ...previa, fecha: event.target.value })}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>{t("warranty.reason")}</Label>
                <Textarea
                  rows={2}
                  value={previa.motivo}
                  placeholder={t("warranty.reasonPlaceholder")}
                  onChange={(event) => setPrevia({ ...previa, motivo: event.target.value })}
                />
              </div>
              <Button
                type="button"
                loading={runAction.pending}
                disabled={!previa.imei || !previa.referencia || !previa.cliente || !previa.motivo}
                onClick={() => void recibirSinDuplicar(recibirPrevia)}
                className="nx-intake-submit sm:col-span-2"
              >
                {t("warranty.create")}
              </Button>
            </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className="nx-intake-previa-fields grid gap-3 sm:grid-cols-2"
                    onKeyDown={onEnter(() => {
                      if (
                        previaLoteDraft.imei &&
                        previaLoteDraft.referencia &&
                        previaLoteDraft.cliente &&
                        previaLoteDraft.motivo
                      ) {
                        agregarLotePrevia();
                      }
                    })}
                  >
                    <div className="space-y-2">
                      <Label>{t("warranty.previaSerial")}</Label>
                      <Input
                        value={previaLoteDraft.imei}
                        placeholder="IMEI o serial"
                        onChange={(event) =>
                          setPreviaLoteDraft({ ...previaLoteDraft, imei: event.target.value })
                        }
                        className="font-tabular"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setPreviaLoteDraft({
                            ...previaLoteDraft,
                            imei: generarCodigoInterno(
                              (serial) =>
                                db.units.some((unit) => unit.serial === serial) ||
                                db.warranties.some((warranty) => warranty.imeiManual === serial) ||
                                lotePrevias.some((item) => item.imei === serial),
                            ),
                          })
                        }
                      >
                        <Plus />
                        {t("receptions.addPendingImei")}
                      </Button>
                    </div>
                    <div className="space-y-2">
                      <Label>{t("warranty.previaTipoEquipo")}</Label>
                      <OptionSelect
                        value={previaLoteTipo || undefined}
                        onChange={(tipo) => {
                          setPreviaLoteTipo(tipo as TipoEquipoGarantiaPrevia | "");
                          setPreviaLoteDraft((actual) => ({ ...actual, referencia: "" }));
                        }}
                        options={TIPOS_EQUIPOS_GARANTIA_PREVIA.map((tipo) => ({
                          value: tipo, label: t(`productCat.${tipo}`),
                        }))}
                        emptyLabel={t("warranty.previaTipoPlaceholder")}
                        placeholder={t("warranty.previaTipoPlaceholder")}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("warranty.previaReferencia")}</Label>
                      <OptionSelect
                        value={previaLoteDraft.referencia || undefined}
                        onChange={(referencia) => setPreviaLoteDraft((actual) => ({ ...actual, referencia }))}
                        options={referenciasPreviaLote.map((referencia) => ({ value: referencia, label: referencia }))}
                        placeholder={previaLoteTipo ? t("warranty.previaReferenciaPlaceholder") : t("warranty.previaTipoFirst")}
                        emptyLabel={t("common.select")}
                        disabled={!previaLoteTipo || referenciasPreviaLote.length === 0}
                      />
                      {previaLoteTipo && referenciasPreviaLote.length === 0 ? (
                        <p className="text-xs text-muted-foreground">{t("warranty.previaSinModelos")}</p>
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      <Label>{t("warranty.previaCliente")}</Label>
                      <ClienteTecnologiaSelect
                        value={previaLoteDraft.cliente}
                        clientes={clientesTecnologia}
                        onChange={(cliente) => setPreviaLoteDraft({ ...previaLoteDraft, cliente })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>{t("warranty.previaFecha")}</Label>
                      <Input
                        type="date"
                        value={previaLoteDraft.fecha}
                        onChange={(event) =>
                          setPreviaLoteDraft({ ...previaLoteDraft, fecha: event.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <Label>{t("warranty.reason")}</Label>
                      <Textarea
                        rows={2}
                        value={previaLoteDraft.motivo}
                        placeholder={t("warranty.reasonPlaceholder")}
                        onChange={(event) =>
                          setPreviaLoteDraft({ ...previaLoteDraft, motivo: event.target.value })
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        !previaLoteDraft.imei ||
                        !previaLoteDraft.referencia ||
                        !previaLoteDraft.cliente ||
                        !previaLoteDraft.motivo
                      }
                      onClick={agregarLotePrevia}
                      className="nx-intake-submit sm:col-span-2"
                    >
                      <Plus />
                      {t("common.add")}
                    </Button>
                  </div>

                  {lotePrevias.some((item) =>
                    previasPendientesPorImei.includes(item.imei.toLocaleLowerCase())
                  ) ? (
                    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold">Seriales existentes en inventario</p>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Recíbelos por IMEI conservando el cliente, la referencia y las observaciones del lote.
                          Los que no estén vendidos o entregados por garantía seguirán pendientes.
                        </p>
                      </div>
                      <Button
                        type="button"
                        loading={runAction.pending}
                        disabled={runAction.pending}
                        onClick={() => void recibirSinDuplicar(recibirPreviasPendientesPorImei)}
                      >
                        <PackageCheck className="h-4 w-4" />
                        Recibir {lotePrevias.filter((item) =>
                          previasPendientesPorImei.includes(item.imei.toLocaleLowerCase())
                        ).length} por IMEI
                      </Button>
                    </div>
                  ) : null}
                  {renderAviso()}

                  {lotePrevias.length > 0 ? (
                    <>
                      <ul className="nx-intake-lot-list divide-y">
                        {lotePrevias.map((item) => (
                          <li key={item.imei} className="flex items-start justify-between gap-2 p-3">
                            <div className="min-w-0">
                              <p className="font-tabular break-all text-sm">{item.imei}</p>
                              <p className="break-words text-xs text-muted-foreground">
                                {item.referencia} · {item.cliente}
                                {item.fecha ? ` · ${item.fecha}` : ""}
                              </p>
                              <p className="break-words text-xs text-muted-foreground">{item.motivo}</p>
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              onClick={() =>
                                setLotePrevias((previous) => previous.filter((x) => x.imei !== item.imei))
                              }
                            >
                              ✕
                            </Button>
                          </li>
                        ))}
                      </ul>
                      <SelectorDocumentoGarantia archivo={archivoLotePrevias} onChange={setArchivoLotePrevias} />
                      <Button
                        type="button"
                        loading={runAction.pending}
                        onClick={() => void recibirSinDuplicar(recibirLotePrevias)}
                      >
                        {t("warranty.receiveAll")}
                      </Button>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          ) : null}
          </fieldset>
        </section>
      ) : null}

      {/* ============ RECIBIDOS ============ */}
      {tab === "recibidos" ? (
        <div className="nx-received-refined animate-fade-in space-y-3">
          {porTab(["recibido"]).length > 0 || isAdmin ? (
            <div className="nx-warranty-actions flex flex-wrap items-center gap-2">
              {porTab(["recibido"]).length > 0 ? (
                <>
                  <TecnicosDialog
                    onSelect={(tecnicoId) => void enviarSeleccionados(tecnicoId)}
                    trigger={
                      <Button variant="outline" size="sm" disabled={seleccionados.size === 0}>
                        <Send />
                        {t("warranty.sendSelected", { count: seleccionados.size })}
                      </Button>
                    }
                  />
                  {cantidadEtiquetasSeleccionadas > 0 ? (
                    <Button variant="outline" size="sm" onClick={imprimirEtiquetasSeleccionadas}>
                      <Printer />
                      {t("warranty.printSelectedLabels", { count: cantidadEtiquetasSeleccionadas })}
                    </Button>
                  ) : null}
                  {seleccionados.size > 0 ? (
                    <DevolucionDirectaDialog
                      count={seleccionados.size}
                      trigger={
                        <Button variant="outline" size="sm">
                          <PackageCheck />
                          {t("warranty.returnSelectedToStock", { count: seleccionados.size })}
                        </Button>
                      }
                      onConfirm={devolverSeleccionadosABodega}
                    />
                  ) : null}
                  <Button variant="outline" size="sm" onClick={exportarRecibidosPdf}>
                    <FileText />
                    {t("export.pdf")}
                  </Button>
                  <Button variant="outline" size="sm" onClick={exportarRecibidosExcel}>
                    <FileSpreadsheet />
                    {t("export.excel")}
                  </Button>
                </>
              ) : null}
              {isAdmin ? (
                <TecnicosDialog
                  trigger={
                    <Button variant="ghost" size="sm">
                      {t("warranty.tecnicoManage")}
                    </Button>
                  }
                />
              ) : null}
            </div>
          ) : null}
          {porTab(["recibido"]).length === 0 ? (
            <EmptyState
              icon={PackageSearch}
              title={t("warranty.emptyRecibidos")}
              description={t("warranty.emptyRecibidosHint")}
            />
          ) : (
            <div className="nx-received-lots space-y-3">
              {agruparEnLotes(porTab(["recibido"])).map((lote) => {
                const todosMarcados = lote.views.every((view) => seleccionados.has(view.warranty.id));
                return (
                  <LoteGarantias
                    key={lote.key}
                    lote={lote}
                    cerrado={!lotesAbiertos.has(lote.key)}
                    onToggle={() => toggleLoteAbierto(lote.key)}
                    renderCard={(view) => renderCard(view, lote.origin)}
                    t={t}
                    acciones={
                      <Button type="button" size="sm" variant="outline" onClick={() => toggleSeleccionLote(lote)}>
                        {todosMarcados ? t("warranty.lote.deselectAll") : t("warranty.lote.selectAll")}
                      </Button>
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* ============ EN SERVICIO TÉCNICO ============ */}
      {tab === "servicio" ? (
        <div className="nx-service-queue-refined nx-service-queue-polished animate-fade-in space-y-3">
          {(() => {
            // El modelo/capacidad define el orden principal en todas las bandejas.
            // Dentro de cada referencia, Servicio conserva primero los casos más antiguos.
            const enServicio = enServicioOrdenado();
            return (
              <>
                {enServicio.length > 0 ? (
                  <div className="nx-service-queue-tools flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={exportarServicioPdf}>
                      <FileText />
                      {t("export.pdf")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={exportarServicioExcel}>
                      <FileSpreadsheet />
                      {t("export.excel")}
                    </Button>
                  </div>
                ) : null}
                {enServicio.length === 0 ? (
                  <EmptyState icon={Wrench} title={t("warranty.emptyServicio")} description={t("warranty.emptyServicioDescription")} />
                ) : (
                  <div className="nx-service-queue-lots space-y-3">
                    {agruparEnLotes(enServicio).map((lote) => (
                      <LoteGarantias
                        key={lote.key}
                        lote={lote}
                        cerrado={!lotesAbiertos.has(lote.key)}
                        onToggle={() => toggleLoteAbierto(lote.key)}
                        renderCard={(view) => renderCard(view, lote.origin, true)}
                        t={t}
                      />
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : null}

      {/* ============ REENVÍO PENDIENTE ============ */}
      {tab === "reenvio" ? (
        <div className="animate-fade-in space-y-3">
          {reenvioTodos.length === 0 ? (
            <EmptyState icon={ShieldCheck} title={t("warranty.emptyReenvio")} description={t("warranty.emptyReenvioDescription")} />
          ) : (
            <>
              <FiltrosReenvio
                filtro={filtroReenvio}
                onChange={setFiltroReenvio}
                tecnicos={tecnicosReenvio}
                total={reenvioTodos.length}
                mostrados={reenvioFiltrados.length}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={exportarReenvioPdf}>
                  <FileText />
                  {t("export.pdf")}
                </Button>
                <Button variant="outline" size="sm" onClick={exportarReenvioExcel}>
                  <FileSpreadsheet />
                  {t("export.excel")}
                </Button>
              </div>
              {reenvioFiltrados.length === 0 ? (
                <EmptyState icon={PackageSearch} title={t("warranty.reenvio.sinResultados")} />
              ) : (
                // Mismos lotes plegables que Recibidos y Servicio: cada tarjeta de lote (pedido,
                // día de falla de inventario o cliente) guarda dentro sus casos pendientes de reenvío.
                <div className="space-y-4">
                  {agruparEnLotes(reenvioFiltrados).map((lote) => (
                    <LoteGarantias
                      key={lote.key}
                      lote={lote}
                      cerrado={!lotesAbiertos.has(lote.key)}
                      onToggle={() => toggleLoteAbierto(lote.key)}
                      renderCard={renderCard}
                      t={t}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {/* ============ HISTORIAL ============ */}
      {tab === "historial" ? (
        <div className="nx-service-history nx-history-refined animate-fade-in space-y-3">
          <div className="nx-history-filters">
            <div className="nx-history-query space-y-1">
              <Label htmlFor="historial-busqueda">Buscar garantía</Label>
              <Input
                {...SEARCH_INPUT_PROPS}
                id="historial-busqueda"
                value={filtroHistorial}
                placeholder="Referencia, IMEI, cliente o código"
                onChange={(event) => setFiltroHistorial(event.target.value)}
              />
            </div>
            <div className="nx-history-reference space-y-1">
              <Label htmlFor="historial-referencia">Filtrar por referencia</Label>
              <select
                id="historial-referencia"
                value={referenciaHistorial}
                onChange={(event) => setReferenciaHistorial(event.target.value)}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
              >
                <option value="">Todas las referencias</option>
                {referenciasHistorial.map((referencia) => (
                  <option key={referencia} value={referencia}>{referencia}</option>
                ))}
              </select>
            </div>
            {(filtroHistorial || referenciaHistorial) ? (
              <Button type="button" variant="outline" onClick={() => { setFiltroHistorial(""); setReferenciaHistorial(""); }}>
                Limpiar filtros
              </Button>
            ) : null}
          </div>
          {(() => {
            const q = filtroHistorial.trim().toLowerCase();
            const rows = casosHistorial.filter(
              (v) =>
                (!referenciaHistorial || (v.product?.name ?? v.warranty.referenciaManual ?? "").trim() === referenciaHistorial) &&
                (!q ||
                v.warranty.code.toLowerCase().includes(q) ||
                (v.unit?.serial ?? "").toLowerCase().includes(q) ||
                (v.warranty.imeiManual ?? "").toLowerCase().includes(q) ||
                (v.warranty.clienteManual ?? v.customer?.name ?? "").toLowerCase().includes(q) ||
                (v.customer?.name ?? "").toLowerCase().includes(q) ||
                (v.product?.name ?? v.warranty.referenciaManual ?? "").toLowerCase().includes(q)),
            );
            return (
              <>
                <p className="nx-history-count text-sm text-muted-foreground" aria-live="polite">{rows.length} {rows.length === 1 ? "garantía encontrada" : "garantías encontradas"}</p>
                {rows.length === 0 ? (
                  <EmptyState icon={History} title={t("warranty.emptyTitle")} description={t("warranty.emptyDescription")} />
                ) : (
                  <div className="nx-history-groups space-y-3">
                    {agruparHistorial(rows).map((lote) => (
                      <LoteGarantias
                        key={lote.key}
                        lote={lote}
                        cerrado={!lotesAbiertos.has(lote.key)}
                        onToggle={() => toggleLoteAbierto(lote.key)}
                        renderCard={(view) => renderCard(view, undefined, false, true)}
                        t={t}
                        mostrarOrigen={false}
                      />
                    ))}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : null}

      {/* ============ BUSCAR IMEI ============ */}
      {tab === "buscar" ? (
        <section className="nx-service-search nx-warranty-search-refined animate-fade-in space-y-4">
          <SerialScanInput
            className="nx-warranty-search-scanner"
            stacked
            submitLabel={t("common.search")}
            onScan={buscarPorImei}
            hint={t("warranty.scanHint")}
          />
          {buscarResultado ? (
            (() => {
              const unit = findUnitBySerial(db, buscarResultado);
              const previo = unit ? undefined : buscarSerialPrevio(db, buscarResultado);
              const casos = ordenarVistasGarantiaPorReferencia(
                unit
                  ? vistas.filter((v) => v.warranty.unitId === unit.id)
                  : vistas.filter(
                      (v) => v.warranty.imeiManual?.toLowerCase() === buscarResultado.toLowerCase(),
                    ),
              );
              const product = unit ? db.products.find((candidate) => candidate.id === unit.productId) : undefined;
              const origen = unit ? getUnitOrigen(db, unit) : undefined;
              return (
                <div className="nx-warranty-search-result space-y-3">
                  <div className="nx-warranty-search-summary">
                    <div className="nx-warranty-search-identification">
                      <p className="text-xs text-muted-foreground">Serial / IMEI</p>
                      <p className="nx-warranty-search-imei font-tabular font-semibold">{buscarResultado}</p>
                  {unit ? (
                    <div className="nx-warranty-search-origin flex min-w-0 items-center gap-2">
                      <ProductThumbnail src={product?.imageUrl} alt={product?.name ?? "Referencia"} size="sm" />
                      <p className="text-sm text-muted-foreground">
                        {t("warranty.search.unit", {
                          producto: productoDeUnidad(unit),
                          estado: t(`unitStatus.${unit.status}`),
                        })}
                      </p>
                    </div>
                  ) : previo ? (
                    <div className="nx-warranty-search-origin flex flex-wrap items-center gap-2">
                      <p className="text-sm text-muted-foreground">{t("warranty.search.previo")}</p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => usarComoPrevia(previo.serial)}
                      >
                        {t("warranty.usePrevia")}
                      </Button>
                    </div>
                  ) : null}
                  {origen && (origen.reception || origen.order) ? (
                    <div className="nx-warranty-search-links flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {origen.reception ? (
                        <span>
                          <span className="text-muted-foreground">{t("receptions.title")}: </span>
                          <CodeLink to={rutaDeRecepcion(origen.reception, unit?.serial)}>
                            {origen.reception.code}
                          </CodeLink>
                        </span>
                      ) : null}
                      {origen.order ? (
                        <span>
                          <span className="text-muted-foreground">{t("serialHistory.sale")}: </span>
                          <CodeLink to={`/pedidos/${origen.order.id}`}>{origen.order.code}</CodeLink>
                          {origen.customer ? (
                            <span className="text-muted-foreground"> · {origen.customer.name}</span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                    </div>
                  {unit || previo || casos.length > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        imprimirEtiquetas([{
                          producto:
                            product?.name
                            ?? casos[0]?.product?.name
                            ?? casos[0]?.warranty.referenciaManual
                            ?? previo?.referencia
                            ?? t("product.type"),
                          serial: buscarResultado,
                        }])
                      }
                    >
                      <Printer />
                      {t("serialHistory.printLabel")}
                    </Button>
                  ) : null}
                  </div>
                  {casos.length === 0 ? (
                    <EmptyState
                      title={t(
                        unit || previo ? "warranty.noCasesForImei" : "warranty.search.notRegistered",
                      )}
                    />
                  ) : (
                    <div className="nx-warranty-search-cases nx-history-refined">
                      <div className="nx-warranty-search-cases-heading">
                        <h2 className="text-sm font-semibold">Garantías vinculadas</h2>
                        <span className="text-xs text-muted-foreground">{casos.length} {casos.length === 1 ? "caso" : "casos"}</span>
                      </div>
                      <div className="nx-warranty-search-list">
                        {casos.map((view) => renderCard(view, undefined, false, true))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          ) : null}
        </section>
      ) : null}
    </div>
  );
};

const Garantias = () => {
  const {user}=useApp();
  const scope=currentDraftScope(user?.id,"warranty","new");
  return <GarantiasEditor key={scope?draftKey(scope):user?.id??"no-user"}/>;
};
export default Garantias;
