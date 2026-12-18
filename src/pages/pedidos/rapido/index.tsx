import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Check, FileSpreadsheet, Download, FileText, Package, ScanLine, ShoppingBag, X, Zap } from "lucide-react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { OptionSelect } from "@/components/shared/option-select";
import { PageHeader } from "@/components/shared/page-header";
import { SerialScanInput } from "@/components/shared/serial-scan-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRunAction } from "@/hooks/use-run-action";
import { useStore } from "@/hooks/use-store";
import { useApp } from "@/hooks/use-app";
import { useOrderCapture } from "@/hooks/use-order-capture";
import { isRapidExcelCapture, type RapidExcelCapture } from "@/lib/order-recovery";
import { currentQuickOrderDraftKey, readQuickOrderDraft, clearConfirmedQuickOrderDraft, emptyQuickOrderDraft, type QuickOrderDraft, type QuickOrderColorBatch } from "@/lib/quick-order-draft";
import { crearPedidoRapidoPorSeriales, previewQuickOrderUnit, type QuickOrderSerialInput } from "@/lib/actions/orders-quick";
import { DomainError } from "@/lib/db";
import { pullSerialSnapshot, pullDb } from "@/lib/backend";
import { getArchivedImeiTrace } from "@/lib/nexora-archived-imei-trace";
import { createIntelligentExcelOrder, validateNewExcelUnit } from "@/lib/actions/orders-excel";
import type { Product } from "@/lib/types";
import { mayoristaGroupDeProducto, esProductoRepuesto } from "@/lib/products";
import { normalizarColor, variantePorColor } from "@/lib/color-variants";

import { MAX_ORDER_EXCEL_BYTES, matchesOrderReference, conditionFromReference, type OrderExcelRow } from "@/lib/order-excel-rules";

import "./pedido-rapido.css";
import "./quick-emerald.css";

type QuickGroup = {
  key: string;
  productId: string;
  name: string;
  sku: string;
  imageUrl?: string;
  condition: string;
  color: string;
  serials: QuickOrderSerialInput[];
};

/**
 * Escanea primero, guarda una sola vez. El borrador nunca reserva IMEI ni crea
 * pedidos vacíos. Al confirmar, la acción normal crea, serializa y prepara.
 */
const PedidoRapido = () => {
  const { user } = useApp();
  const draftKey = currentQuickOrderDraftKey(user?.id);
  return <PedidoRapidoEditor key={draftKey ?? user?.id ?? "no-storage"} draftKey={draftKey} />;
};

const PedidoRapidoEditor = ({ draftKey }: { draftKey: string | null }) => {
  const { db } = useStore();
  const app = useApp();
  const { refrescarSerial, refrescar } = app;
  const [legacy] = useState(() => readQuickOrderDraft(draftKey));
  const capture = useOrderCapture(app.user?.id, "quick-order", (): RapidExcelCapture => ({ quick: legacy.draft, excel: { customerId: legacy.draft.customerId, name: "", rows: [] } }), isRapidExcelCapture, () => ({quick:emptyQuickOrderDraft(),excel:{customerId:"",name:"",rows:[]}}));
  const existingOrder = db.orders.find(o => o.id === capture.orderId);
  const legacyMigrated = useRef(legacy.status === "empty");
  const migrateLegacy = () => {
    if (legacyMigrated.current) return true;
    if (legacy.status !== "restored") return false;
    legacyMigrated.current = clearConfirmedQuickOrderDraft(draftKey, legacy.draft);
    return legacyMigrated.current;
  };
  const latestDbRef = useRef(db);
  const renderedDbRef = useRef(db);
  if (renderedDbRef.current !== db) {
    renderedDbRef.current = db;
    latestDbRef.current = db;
  }
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const excelMode = searchParams.get("excel") === "1";
  const [showExcel, setShowExcel] = useState(excelMode || Boolean(capture.data.excel.name));
  const excelRows = capture.data.excel.rows;
  const excelName = capture.data.excel.name;
  const saveExcel = (name:string, rows:OrderExcelRow[]) => {
    if (existingOrder) return false;
    const current=capture.latest();
    const saved=capture.write({...current,excel:{...current.excel,name,rows}});
    if(saved)migrateLegacy();
    return saved;
  };
  const [excelError, setExcelError] = useState("");
  const [excelReading, setExcelReading] = useState(false);
  const [excelFilter, setExcelFilter] = useState<"all" | "errors" | "valid" | "new">("all");
  const [physicalConfirmed, setPhysicalConfirmed] = useState(false);
  const [missingChecks, setMissingChecks] = useState<Record<string, string>>({});
  const [receptionAllowed, setReceptionAllowed] = useState(false);
  const [excelProgress, setExcelProgress] = useState("");
  const excelReadRef = useRef(false);
  const runAction = useRunAction();
  const [initial] = useState(() => ({draft:capture.data.quick,status:capture.status}));
  const [customerId, setCustomerId] = useState(initial.draft.customerId);
  const customerRef = useRef(initial.draft.customerId);
  const [serials, setSerials] = useState<QuickOrderSerialInput[]>(initial.draft.serials);
  const serialsRef = useRef<QuickOrderSerialInput[]>(initial.draft.serials);
  const draftStatus = capture.status;
  const [pendingSerial, setPendingSerial] = useState(initial.draft.pendingSerial);
  const pendingRef = useRef(initial.draft.pendingSerial);
  const [colorBatch, setColorBatch] = useState(initial.draft.colorBatch);
  const batchRef = useRef(initial.draft.colorBatch);
  const [batchColor, setBatchColor] = useState("");
  const [batchQuantity, setBatchQuantity] = useState("1");
  const updatePending = (serial?: string) => { pendingRef.current = serial; setPendingSerial(serial); };
  const updateBatch = (batch?: QuickOrderColorBatch) => { batchRef.current = batch; setColorBatch(batch); };
  const saveDraft = (customer: string, entries: QuickOrderSerialInput[]) => {
    if(existingOrder)return false;
    const current=capture.latest();
    const saved=capture.write({quick:{version:1,customerId:customer,serials:entries,pendingSerial:pendingRef.current,colorBatch:batchRef.current},excel:{...current.excel,customerId:customer}});
    if(saved)migrateLegacy();
    else {
      const previous=capture.latest().quick;
      customerRef.current=previous.customerId;setCustomerId(previous.customerId);
      serialsRef.current=previous.serials;setSerials(previous.serials);
      updatePending(previous.pendingSerial);updateBatch(previous.colorBatch);
      toast.error("No se pudo proteger la captura local. Revisa el almacenamiento.");
    }
    return saved;
  };
  const changeCustomer = (next: string) => {
    if (confirmingRef.current || existingOrder || pendingRef.current || batchRef.current) return;
    setPhysicalConfirmed(false);
    customerRef.current = next;
    setCustomerId(next);
    saveDraft(next, serialsRef.current);
  };
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);

  useEffect(() => {
    if (!excelName && (!(customerId || serials.length) || (draftStatus !== "unavailable" && !confirming))) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [customerId, serials.length, draftStatus, confirming, excelName]);

  const customers = useMemo(() => db.customers
    .filter((customer) => customer.isActive)
    .sort((a, b) => a.name.localeCompare(b.name, "es")), [db.customers]);
  const customer = customers.find((item) => item.id === customerId);

  const activeReservations = useMemo(() => {
    const orders = new Set(db.orders.filter(o => o.status === "en_preparacion" || o.status === "preparado").map(o => o.id));
    const items = new Set(db.orderItems.filter(i => orders.has(i.orderId)).map(i => i.id));
    return new Set(db.orderItemUnits.filter(a => items.has(a.orderItemId)).map(a => a.unitId));
  }, [db.orders, db.orderItems, db.orderItemUnits]);

  const validateAvailable = (raw: string): string | null => {
    const serial = raw.trim();
    const source = latestDbRef.current;
    const selected = source.customers.find(item => item.id === customerRef.current && item.isActive);
    if (!selected) return "Primero selecciona un cliente activo.";
    if (!serial) return "Escribe o escanea un IMEI.";
    if (serialsRef.current.some((entry) => entry.serial.toLocaleLowerCase("es") === serial.toLocaleLowerCase("es"))) {
      return "Ese serial ya está agregado al pedido.";
    }
    const preview = previewQuickOrderUnit(source, serial);
    if (!preview) return "IMEI no encontrado en el inventario disponible. Verifica su ingreso y número.";
    if (!preview.product.isActive) return "Esta referencia no está activa.";
    if (preview.unit.status !== "en_bodega") return "El serial no está disponible en bodega.";
    const reserved = source === db ? activeReservations.has(preview.unit.id) : source.orderItemUnits.some(a => {
      if (a.unitId !== preview.unit.id) return false;
      const line = source.orderItems.find(i => i.id === a.orderItemId);
      const order = line && source.orders.find(o => o.id === line.orderId);
      return order?.status === "en_preparacion" || order?.status === "preparado";
    });
    if (reserved) return "Este serial ya está reservado en otro pedido.";
    if (esProductoRepuesto(source, preview.product)) return "Los repuestos se agregan por cantidad en Pedido normal.";
    if (selected.categoriaMayorista && selected.categoriaMayorista !== "ambos" &&
      mayoristaGroupDeProducto(source, preview.product) !== selected.categoriaMayorista) {
      return "El cliente no tiene habilitada esa categoría de productos.";
    }
    return null;
  };

  const refreshExcelStock = async (rows: OrderExcelRow[]) => {
    setExcelProgress("Actualizando inventario…");
    setMissingChecks({});
    setReceptionAllowed(false);
    setPhysicalConfirmed(false);
    if (refrescar) await refrescar();
    const missing = rows.filter(row => {
      const preview = previewQuickOrderUnit(latestDbRef.current, row.serial);
      return !preview || preview.unit.status !== "en_bodega";
    });
    // Every unresolved row is checked, regardless of its position in the file.
    // Users without reception permission can still import available stock.
    let canReceive = false;
    if (missing.length) {
      try {
        const { supabase } = await import("@/integrations/supabase/client");
        const { data, error } = await supabase.rpc("nexora_supplier_reception_access");
        canReceive = !error && data === true;
      } catch { /* fail closed for new receipts, not for existing stock */ }
    }
    setReceptionAllowed(canReceive);
    const checks: Record<string,string> = {};
    const batch = missing;
    for (let i=0;i<batch.length;i+=6) {
      setExcelProgress("Verificando IMEI " + Math.min(i+6,batch.length) + " de " + batch.length);
      await Promise.all(batch.slice(i,i+6).map(async row => {
        try {
          const actual=await pullSerialSnapshot(row.serial);
          if(actual) { checks[row.serial]="El IMEI existe; verifica su ubicación y estado."; return; }
          if(!canReceive) { checks[row.serial]="La recepción requiere autorización de sede principal."; return; }
          const historical=await getArchivedImeiTrace(row.serial);
          checks[row.serial]=historical ? "El IMEI tiene historial archivado. No se puede recibir automáticamente." : "ok";
        } catch { checks[row.serial]="No se pudo verificar el IMEI en el servidor."; }
      }));
      // Apply fresh inventory rows through the existing serialized store helper.
      if(refrescarSerial) for(const row of batch.slice(i,i+6)) if(checks[row.serial]==="El IMEI existe; verifica su ubicación y estado.") {
        try { const actual=await refrescarSerial(row.serial); if(actual) latestDbRef.current=actual; } catch { /* blocked */ }
      }
    }
    setMissingChecks(checks);
  };
  const retryExcelStock = async () => {
    if (excelReadRef.current || confirmingRef.current) return;
    excelReadRef.current = true;
    setExcelReading(true);
    try { await refreshExcelStock(excelRows); setExcelError(""); }
    catch { setExcelError("No se pudo actualizar el inventario. Intenta nuevamente."); }
    finally { excelReadRef.current = false; setExcelReading(false); setExcelProgress(""); }
  };
  const readExcel = async (file: File) => {
    if (existingOrder || confirmingRef.current || excelReadRef.current) return;
    excelReadRef.current = true;
    setExcelReading(true);
    setExcelError("");
    setPhysicalConfirmed(false);setMissingChecks({});
    try {
      if (!/\.xlsx$/i.test(file.name) || file.size > MAX_ORDER_EXCEL_BYTES) throw new Error("Selecciona un archivo .xlsx de hasta 2 MB.");
      const { parseOrderExcel } = await import("@/lib/order-excel");
      const rows = parseOrderExcel(await file.arrayBuffer());
      setExcelFilter("all");
      if(!saveExcel(file.name,rows))throw new Error("No se pudo proteger el Excel localmente. Revisa el almacenamiento.");
      await refreshExcelStock(rows);
    } catch (error) {
      setExcelError(error instanceof Error ? error.message : "No se pudo leer el Excel.");
    } finally {
      excelReadRef.current = false;
      setExcelReading(false);
      setExcelProgress("");
    }
  };

  const eligibleCatalog = db.products.filter(product=>product.isActive && product.categoria==="celular" && !esProductoRepuesto(db,product));
  const updateExcelRow = (serial:string, patch:Partial<OrderExcelRow>) => {
    if(excelReadRef.current || confirmingRef.current) return;
    setPhysicalConfirmed(false);
    saveExcel(excelName,excelRows.map(row=>row.serial===serial?{...row,...patch}:row));
  };
  type Evaluation = {row:OrderExcelRow;preview:ReturnType<typeof previewQuickOrderUnit>;error:string;entry?:QuickOrderSerialInput;newProduct?:Product;newReady?:boolean};
  const evaluateExcelRow = (row: OrderExcelRow):Evaluation => {
    const source=latestDbRef.current;
    const preview = previewQuickOrderUnit(source, row.serial);
    const problem = customer ? validateAvailable(row.serial) : "Selecciona el cliente del pedido.";
    if(!preview) {
      const condition=row.condition || conditionFromReference(row.reference);
      const candidates=source.products.filter(product=>product.isActive && product.categoria==="celular" && !esProductoRepuesto(source,product) && row.reference.trim() && matchesOrderReference(row.reference,product.name,product.sku,condition||"nuevo"));
      const newProduct=candidates.length===1?candidates[0]:undefined;
      const fail=(error:string):Evaluation=>({row,preview,error,newProduct});
      if(!customer) return fail("Selecciona el cliente del pedido.");
      if(excelReading) return fail("Verificando inventario e historial…");
      if(!receptionAllowed) return fail("La recepción requiere autorización de sede principal.");
      if(missingChecks[row.serial]!=="ok") return fail(missingChecks[row.serial] || "Pendiente de verificar ausencia e historial.");
      try {
        const item=validateNewExcelUnit(source,customerRef.current,row);
        return {row,preview,error:"",newProduct:item.product,newReady:true,entry:{serial:item.serial,color:item.color}};
      } catch(error) {return fail(error instanceof DomainError ? error.key : "No se pudo validar la recepción.");}
    }
    if (problem) return { row, preview, error: problem };
    if (!/^\d{15}$/.test(row.serial) || !matchesOrderReference(row.reference, preview.product.name, preview.product.sku, preview.unit.condition) || (row.condition && row.condition!==preview.unit.condition)) {
      return { row, preview, error: "Referencia o condición distinta. Revisa el modelo físico o corrige la fila." };
    }
    const variant = variantePorColor(preview.product, row.color || preview.suggestedColor);
    if (preview.colors.length && (!variant || (preview.unit.color && normalizarColor(preview.unit.color).toLocaleLowerCase("es") !== normalizarColor(variant.color).toLocaleLowerCase("es")))) {
      return { row, preview, error: "Indica un color compatible en el Excel." };
    }
    if (!preview.colors.length && row.color) return { row, preview, error: "La referencia no tiene variantes de color." };
    const entry: QuickOrderSerialInput = { serial: preview.unit.serial, color: variant?.color };
    return { row, preview, entry, error: "" };
  };
  const excelPreview = excelRows.map(evaluateExcelRow);
  const excelProblems = excelPreview.filter(item => item.error).length;
  const newCount=excelPreview.filter(item=>item.newReady).length;
  const filteredExcel = excelPreview.filter(item => excelFilter === "all" || (excelFilter === "errors" ? Boolean(item.error) : excelFilter==="new" ? Boolean(item.newReady) : !item.error));
  const importExcel = () => {
    if (existingOrder || confirmingRef.current || excelReadRef.current || pendingRef.current || batchRef.current || !excelRows.length || excelError) return;
    const evaluated = excelRows.map(evaluateExcelRow);
    if (evaluated.some(item => item.error || !item.entry || item.newReady)) { toast.error("Corrige los errores del Excel antes de importar."); return; }
    const entries = evaluated.flatMap(item => item.entry ? [item.entry] : []);
    const next=[...serialsRef.current,...entries];
    const customerId=customerRef.current;
    if(!capture.write({quick:{version:1,customerId,serials:next},excel:{customerId,name:"",rows:[]}})){toast.error("No se pudo proteger la importación.");return;}
    migrateLegacy();
    serialsRef.current=next;setSerials(next);
    setExcelError("");
    toast.success(entries.length + " seriales añadidos al borrador. Revisa y confirma el pedido.");
  };
  const confirmIntelligentExcel=async()=>{
    if(existingOrder || confirmingRef.current || excelReadRef.current || serialsRef.current.length || pendingRef.current || batchRef.current || !physicalConfirmed || !receptionAllowed || excelError) return;
    const evaluation=excelRows.map(evaluateExcelRow);
    if(evaluation.some(item=>item.error || !item.entry)) {toast.error("Revisa todos los equipos antes de confirmar.");return;}
    const newSerials=evaluation.filter(item=>item.newReady).map(item=>item.row.serial);
    if(!newSerials.length) return;
    const submitted=excelRows.map(row=>({...row}));const selectedCustomer=customerRef.current;
    const prepared=capture.prepare(capture.latest());
    if(!prepared || !migrateLegacy()){toast.error("No se pudo proteger la captura o migrar el borrador anterior.");return;}
    confirmingRef.current=true;setConfirming(true);
    try {
      const order=await runAction(async (latest,actor)=>{
        if(latest.orders.some(o=>o.id===prepared.orderId))throw new DomainError("Este borrador ya tiene un pedido. Abre el pedido existente.");
        const {supabase}=await import("@/integrations/supabase/client");
        const {data,error}=await supabase.rpc("nexora_supplier_reception_access");
        if(error || data!==true) throw new DomainError("No tienes autorización de recepción en sede principal.");
        // Recheck authoritative live and archived data immediately before mutation.
        const fresh=await pullDb();
        for(let i=0;i<newSerials.length;i+=6){
          await Promise.all(newSerials.slice(i,i+6).map(async serial=>{
            const row=submitted.find(item=>item.serial===serial);
            if(!row) throw new DomainError("El archivo cambió.");
            validateNewExcelUnit(fresh,selectedCustomer,row);
            if(await pullSerialSnapshot(serial) || await getArchivedImeiTrace(serial)) throw new DomainError("Un IMEI ya existe o tiene historial. Actualiza el inventario.");
          }));
        }
        return createIntelligentExcelOrder(latest,actor,{customerId:selectedCustomer,rows:submitted,newSerials,physicalConfirmed:true,recoveryOrderId:prepared.orderId});
      },{key:"crear-pedido-excel-inteligente",weighty:true,deferOptimistic:true});
      if(order){capture.clear(prepared.revision,true);toast.success("Recepción y pedido confirmados. Los equipos quedaron reservados.");navigate("/pedidos/"+order.id);}
    } finally {confirmingRef.current=false;setConfirming(false);}
  };

  const validateSerial = (raw: string): string | null => {
    if (existingOrder) return "Este borrador ya tiene un pedido."; 
    if (confirmingRef.current) return "Se está confirmando el pedido.";
    if (excelName) return "Termina o retira el archivo Excel antes de escanear.";
    if (pendingRef.current) return "Define el color y la cantidad del lote antes de seguir.";
    const problem = validateAvailable(raw);
    if (problem) return problem;
    const batch = batchRef.current;
    if (batch) {
      const preview = previewQuickOrderUnit(latestDbRef.current, raw);
      if (!preview || preview.product.id !== batch.productId || preview.unit.condition !== batch.condition)
        return "Este IMEI no corresponde a la referencia y condición del lote activo.";
      if (!variantePorColor(preview.product, batch.color) || (preview.unit.color &&
          normalizarColor(preview.unit.color).toLocaleLowerCase("es") !== normalizarColor(batch.color).toLocaleLowerCase("es")))
        return "Este IMEI tiene un color diferente al lote activo.";
    }
    return null;
  };

  const recoverValidation = async (serial: string, problem: string): Promise<string | null> => {
    if (!refrescarSerial || !(/no existe en inventario|no encontrado en el inventario|no está disponible en bodega|reservado en otro pedido/.test(problem))) return problem;
    const actual = await refrescarSerial(serial);
    if (!actual) return problem;
    latestDbRef.current = actual;
    return validateSerial(serial);
  };

  const appendEntry = (entry: QuickOrderSerialInput) => {
    serialsRef.current = [...serialsRef.current, entry];
    setSerials(serialsRef.current);
    return saveDraft(customerRef.current, serialsRef.current);
  };

  const addScan = (raw: string) => {
    if (confirmingRef.current || existingOrder) return false;
    const serial = raw.trim();
    const problem = validateSerial(serial);
    if (problem) { toast.error(problem); return false; }
    const preview = previewQuickOrderUnit(latestDbRef.current, serial);
    if (!preview) return false;
    const batch = batchRef.current;
    if (batch) {
      const captured = [...batch.serials, preview.unit.serial];
      const complete = captured.length === batch.quantity;
      updateBatch(complete ? undefined : { ...batch, serials: captured });
      if(!appendEntry({ serial: preview.unit.serial, color: batch.color })) return false;
      toast.success(complete ? "Lote completado · " + batch.color : captured.length + "/" + batch.quantity + " · " + batch.color, { duration: 1350 });
      return;
    }
    if (preview.colors.length) {
      updatePending(preview.unit.serial);
      setBatchColor(preview.suggestedColor ?? "");
      setBatchQuantity("1");
      return saveDraft(customerRef.current, serialsRef.current);
    }
    if(!appendEntry({ serial: preview.unit.serial }))return false;
    toast.success(preview.product.name + " agregado", { duration: 1350 });
  };

  const pendingPreview = pendingSerial ? previewQuickOrderUnit(db, pendingSerial) : null;
  const chosenColor = batchColor || pendingPreview?.suggestedColor || "";
  const startBatch = () => {
    const serial = pendingRef.current;
    if (!serial || confirmingRef.current) return;
    const problem = validateAvailable(serial);
    const preview = previewQuickOrderUnit(latestDbRef.current, serial);
    const color = variantePorColor(preview?.product, chosenColor)?.color;
    const quantity = Number(batchQuantity);
    if (problem || !preview || !color || !Number.isSafeInteger(quantity) || quantity < 1 ||
        (preview.unit.color && normalizarColor(preview.unit.color).toLocaleLowerCase("es") !== normalizarColor(color).toLocaleLowerCase("es"))) {
      toast.error(problem || "Selecciona un color compatible y una cantidad entera mayor que cero.");
      return;
    }
    updatePending(undefined);
    updateBatch(quantity > 1 ? { productId: preview.product.id, condition: preview.unit.condition, color, quantity, serials: [preview.unit.serial] } : undefined);
    if(!appendEntry({ serial: preview.unit.serial, color }))return;
    toast.success(quantity === 1 ? "Lote completado" : "Primer IMEI incluido · faltan " + (quantity - 1));
  };
  const cancelPending = () => {
    updatePending(undefined);
    saveDraft(customerRef.current, serialsRef.current);
  };
  const finishBatch = () => {
    updateBatch(undefined);
    saveDraft(customerRef.current, serialsRef.current);
  };

  const changeEntries = (next: QuickOrderSerialInput[]) => {
    if (confirmingRef.current || existingOrder) return;
    const batch = batchRef.current;
    if (batch) {
      const remaining = batch.serials.filter((serial) => next.some((entry) => entry.serial === serial && entry.color === batch.color));
      updateBatch(remaining.length ? { ...batch, serials: remaining } : undefined);
    }
    serialsRef.current = next;
    setSerials(next);
    saveDraft(customerRef.current, next);
  };

  const discardDraft = () => {
    if (confirmingRef.current || excelReadRef.current) return;
    try{if(app.leerOperacionPendiente?.()){toast.error("Verifica primero la operación pendiente.");return;}}catch{return;}
    if(!migrateLegacy()){toast.error("No se pudo migrar el borrador anterior.");return;}
    const revision=capture.revision();
    if(revision&&!capture.clear(revision,Boolean(existingOrder))){toast.error("No se pudo cerrar el borrador local.");return;}
    setExcelError(""); setPhysicalConfirmed(false); setMissingChecks({});
    updatePending(undefined);
    updateBatch(undefined);
    customerRef.current = "";
    serialsRef.current = [];
    setCustomerId("");
    setSerials([]);
    if(!revision)capture.write({quick:emptyQuickOrderDraft(),excel:{customerId:"",name:"",rows:[]}});
  };

  const copySerial = async (serial: string) => {
    try {
      await navigator.clipboard.writeText(serial);
      toast.success("IMEI copiado", { duration: 1000 });
    } catch {
      toast.error("No se pudo copiar el IMEI.");
    }
  };

  const changeColor = (serial: string, color: string) => {
    changeEntries(serialsRef.current.map((entry) => entry.serial === serial ? { ...entry, color } : entry));
  };

  const groups = useMemo(() => {
    const mapping = new Map<string, QuickGroup>();
    for (const entry of serials) {
      const preview = previewQuickOrderUnit(db, entry.serial);
      if (!preview) continue;
      const color = entry.color ?? preview.suggestedColor ?? "";
      const key = [preview.product.id, preview.unit.condition, color].join("|");
      const prev = mapping.get(key);
      if (prev) prev.serials.push(entry);
      else mapping.set(key, {
        key,
        productId: preview.product.id,
        name: preview.product.name,
        sku: preview.product.sku,
        imageUrl: preview.product.imageUrl,
        condition: preview.unit.condition,
        color,
        serials: [entry],
      });
    }
    return [...mapping.values()];
  }, [db, serials]);

  const missingColors = serials.filter((entry) => {
    const preview = previewQuickOrderUnit(db, entry.serial);
    return Boolean(preview?.colors.length && !normalizarColor(entry.color || preview.suggestedColor));
  }).length;
  const missingEntries = serials.filter((entry) => !previewQuickOrderUnit(db, entry.serial));
  const changedStock = serials.some((entry) => {
    const preview = previewQuickOrderUnit(db, entry.serial);
    return !preview || !preview.product.isActive || preview.unit.status !== "en_bodega" || activeReservations.has(preview.unit.id);
  });
  const canSubmit = Boolean(!existingOrder && customer && serials.length && !missingColors && !changedStock && !pendingSerial && !colorBatch && !excelName && !excelReading && !confirming && !runAction.pending);

  const confirm = async () => {
    if (confirmingRef.current || !canSubmit) return;
    confirmingRef.current = true;
    setConfirming(true);
    const submitted: QuickOrderDraft = { version: 1, customerId: customerRef.current, serials: [...serialsRef.current] };
    try {
      const prepared=capture.prepare({quick:submitted,excel:{customerId:submitted.customerId,name:"",rows:[]}});
      if(!prepared || !migrateLegacy()){toast.error("No se pudo proteger la captura o migrar el borrador anterior.");return;}
      const order = await runAction(
        (latestDb, actor) => crearPedidoRapidoPorSeriales(latestDb, actor, {
          customerId: submitted.customerId,
          serials: submitted.serials,
          recoveryOrderId: prepared.orderId,
        }),
        { key: "crear-pedido-rapido", weighty: true, deferOptimistic: true },
      );
      if (order) {
        capture.clear(prepared.revision,true);
        toast.success("Pedido preparado. Los IMEI quedaron reservados.");
        navigate("/pedidos/" + order.id);
      }
    } finally {
      confirmingRef.current = false;
      setConfirming(false);
    }
  };

  return (
    <main className={"nx-quick-order nx-quick-compact nx-quick-emerald space-y-4 " + (excelMode ? "nx-excel-order" : "")}>
      <Button asChild variant="ghost" size="sm" className="nx-quick-back">
        <Link to="/pedidos"><ArrowLeft className="h-4 w-4" /> Volver a pedidos</Link>
      </Button>

      <header className="nx-quick-hero">
        <PageHeader
          className="nx-quick-hero-heading flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          title={<span className="nx-quick-heading-title">{excelMode ? <FileSpreadsheet className="h-5 w-5" /> : <Zap className="h-5 w-5" aria-hidden="true" />}{excelMode ? "Pedido desde Excel" : "Pedido rápido por seriales"}</span>}
          description={excelMode ? "Carga el archivo, selecciona el cliente, valida y confirma." : "Selecciona el cliente, escanea los equipos y confirma."}
          actions={<>
            {customerId || serials.length || draftStatus === "unavailable" ? (
          <ConfirmDialog contentClassName="nx-emerald-dialog nx-quick-confirm-dialog"
            trigger={<Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={confirming}>Descartar borrador</Button>}
            title="Descartar borrador"
            description="Se eliminarán el cliente y los IMEI capturados en este espacio Next. No se modificará el inventario."
            confirmLabel="Descartar borrador"
            destructive
            onConfirm={discardDraft}
          />
        ) : null}
            <Button variant="outline" size="sm" asChild><Link to="/pedidos/nuevo"><ShoppingBag className="h-4 w-4" /> Pedido normal</Link></Button>
          </>}
        />
      </header>

      {existingOrder && <div className="flex flex-wrap items-center gap-2 text-sm"><span>Este borrador ya tiene un pedido.</span><Button asChild variant="outline" size="sm"><Link to={"/pedidos/"+existingOrder.id}>Abrir {existingOrder.code}</Link></Button><Button variant="ghost" size="sm" onClick={discardDraft}>Cerrar copia local</Button></div>}
      {excelName && capture.status==="restored" && <p role="status" className="text-xs text-primary">Excel recuperado. Actualiza el inventario y vuelve a revisar las filas.</p>}
      {draftStatus === "unavailable" ? (
        <section className="nx-quick-draft" data-warning={true} aria-label="Borrador del pedido rápido">
          <div role="status" className="min-w-0 text-xs">
            <p className="font-semibold text-warning">No se pudo recuperar o guardar el borrador</p>
            <p className="text-muted-foreground">No salgas ni recargues: el borrador puede no estar guardado. Revisa el almacenamiento antes de confirmar.</p>
          </div>
        </section>
      ) : null}

      <section className="nx-quick-customer">
        <div className="nx-quick-section-title">
          <span className="nx-quick-section-number">01</span>
          <div><h2>Cliente del pedido</h2></div>
        </div>
        <OptionSelect
          value={customerId}
          onChange={changeCustomer}
          disabled={confirming || Boolean(pendingSerial || colorBatch)}
          options={customers.map((item) => ({ value: item.id, label: item.name }))}
          placeholder="Selecciona un cliente"
          emptyLabel="Selecciona un cliente"
          triggerClassName="nx-quick-customer-picker"
          className="nx-emerald-dialog"
        />
        {customer?.categoriaMayorista ? <p className="nx-quick-customer-hint">Categoría habilitada: {customer.categoriaMayorista === "ambos" ? "Tecnología y repuestos" : customer.categoriaMayorista}</p> : null}
      </section>

      <section className="nx-excel-panel" data-expanded={showExcel || excelMode} aria-label="Importar pedido desde Excel">
        <div className="nx-excel-header">
          <div className="flex items-center gap-3"><span className="nx-excel-symbol"><FileSpreadsheet size={23}/></span><div><h2>Centro de importación</h2><p>Hasta 500 equipos · sin cambios en inventario hasta confirmar</p></div></div>
          {!excelMode && <Button type="button" size="sm" variant="outline" className="nx-quick-import-toggle" aria-expanded={showExcel} onClick={() => setShowExcel(!showExcel)}>{showExcel ? "Ocultar" : "Abrir importación"}</Button>}
        </div>
        {(showExcel || excelMode) && <>
          <div className="nx-excel-steps"><span data-active={!excelName}>01 · Preparar archivo</span><span data-active={Boolean(excelName)}>02 · Validar equipos</span><span data-active={serials.length > 0 && !excelName}>03 · Confirmar pedido</span></div>
          <div className="nx-excel-file" aria-label="Recepción automática activada">
            <div className="flex items-center gap-3"><Package size={20} aria-hidden="true"/><div><strong>Recepción automática activada</strong><p className="text-xs text-muted-foreground">Los IMEI nuevos se reciben en bodega y se asignan al pedido al confirmar. Los existentes se usan si están disponibles.</p></div></div>
          </div>
          <div className="nx-excel-intake">
            <div className="nx-excel-tile"><Download size={22}/><h3>Plantilla inteligente</h3><p>Cinco pestañas, desplegables, resumen y colores automáticos. Pega solo valores para conservar las validaciones.</p><Button type="button" variant="outline" onClick={async () => { try { const { downloadOrderExcelTemplate } = await import("@/lib/order-excel"); downloadOrderExcelTemplate(db.products.filter(product => product.isActive && !esProductoRepuesto(db,product)).map(product => ({name:product.name,sku:product.sku,colors:(product.colorVariants ?? []).map(v => v.color),swatches:(product.colorVariants ?? []).map(v => ({color:v.color,hex:v.swatchHex}))})).sort((a,b) => a.name.localeCompare(b.name,"es"))); } catch { toast.error("No se pudo descargar la plantilla."); } }}><Download size={16}/> Descargar plantilla</Button></div>
            <div className="nx-excel-tile"><FileSpreadsheet size={22}/><h3>Cargar pedido</h3><p>Selecciona tu Excel .xlsx de hasta 2 MB. No necesitas volver a escribir nombres si solo tienes IMEI.</p><label className="block text-xs font-medium"><span className="sr-only">Archivo Excel</span><Input type="file" accept=".xlsx" disabled={confirming || excelReading || Boolean(pendingSerial || colorBatch)} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void readExcel(file); }} /></label></div>
          </div>
          {excelName && <div className="nx-excel-file"><div className="min-w-0"><strong className="break-all">{excelName}</strong><p className="text-xs text-muted-foreground">Archivo cargado · revisión previa</p></div><Button type="button" variant="ghost" size="sm" disabled={excelReading || confirming} onClick={() => { if(saveExcel("",[]))setExcelError(""); }}>Quitar archivo</Button></div>}
          {excelReading && <p role="status" className="text-sm text-primary">{excelProgress || "Leyendo Excel…"}</p>}
          {excelError && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{excelError}</p>}
          {excelRows.length > 0 && <>
            <div className="nx-excel-metrics nx-excel-metrics-v3" role="status"><div><span>Total en archivo</span><strong>{excelRows.length}</strong></div><div><span>En bodega</span><strong className="text-primary">{excelRows.length-excelProblems-newCount}</strong></div><div><span>Por recibir</span><strong className="text-warning">{newCount}</strong></div><div><span>Requieren revisión</span><strong className={excelProblems ? "text-destructive" : ""}>{excelProblems}</strong></div></div>
            {!customer && <p className="text-sm font-medium text-primary">Selecciona el cliente arriba para validar los equipos.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-1">{(["all","errors","valid","new"] as const).map((filter,index) => <Button key={filter} type="button" size="sm" variant={excelFilter === filter ? "default" : "outline"} onClick={() => setExcelFilter(filter)}>{["Todos","Con errores","Válidos","Por recibir"][index]}</Button>)}</div><Button type="button" size="sm" variant="outline" onClick={() => void retryExcelStock()} disabled={excelReading || confirming}>Actualizar inventario</Button></div>
            <div className="nx-excel-table">
              <table><thead><tr><th>Fila / IMEI</th><th>Referencia Excel</th><th>Inventario / recepción</th><th>Condición</th><th>Color</th><th>Validación</th></tr></thead><tbody>
                {filteredExcel.map(({row,preview,error,newProduct,newReady})=>{
                  const editingNew=!preview;
                  const colors=preview?.colors || newProduct?.colorVariants?.map(v=>v.color) || [];
                  return <tr key={row.serial}><td><span className="text-muted-foreground text-xs">{row.row}</span><strong className="block font-mono">{row.serial}</strong></td>
                    <td>{editingNew?<><p className="text-xs text-muted-foreground">{row.reference || "Sin referencia"}</p><OptionSelect className="nx-emerald-dialog" value={newProduct?.sku || ""} options={eligibleCatalog.map(p=>({value:p.sku,label:p.name+" · "+p.sku}))} onChange={reference=>updateExcelRow(row.serial,{reference,color:undefined})} placeholder="Referencia oficial" disabled={excelReading || confirming}/></>:row.reference || "Automática"}</td>
                    <td>{preview?.product.name || newProduct?.name || "Sin identificar"}{newReady && <span className="block text-xs text-warning">Recepción nueva</span>}</td>
                    <td>{editingNew?<OptionSelect className="nx-emerald-dialog" value={row.condition || conditionFromReference(row.reference) || ""} options={[{value:"nuevo",label:"Nuevo"},{value:"seminuevo",label:"Seminuevo"}]} onChange={condition=>updateExcelRow(row.serial,{condition:condition==="nuevo"?"nuevo":"seminuevo"})} placeholder="Condición" disabled={excelReading || confirming}/>:preview?.unit.condition || row.condition || "—"}</td>
                    <td>{colors.length && (!preview || !preview.unit.color)?<OptionSelect className="nx-emerald-dialog" value={row.color || preview?.suggestedColor || (colors.length===1?colors[0]:"")} onChange={color=>updateExcelRow(row.serial,{color})} options={colors.map(color=>({value:color,label:color}))} placeholder="Elegir" disabled={excelReading || confirming}/>:row.color || preview?.suggestedColor || "—"}</td>
                    <td><span className={"nx-excel-status "+(error?"text-destructive":newReady?"text-warning":"text-primary")}>{error || (newReady?"Listo para recibir":"Disponible")}</span></td></tr>;
                })}
                {!filteredExcel.length && <tr><td colSpan={6} className="text-center text-muted-foreground">No hay filas en este filtro.</td></tr>}
              </tbody></table>
            </div>
            {newCount>0 && <div className="rounded-xl border border-warning/40 p-4 space-y-3"><strong>Recepción + pedido · {newCount} equipos por recibir</strong><p className="text-xs text-muted-foreground">Se registrará una recepción sin proveedor asignado y se vinculará al pedido. Los equipos quedan preparados, no despachados. No se reactivan IMEI vendidos, liberados, en garantía ni con historial.</p>{serials.length>0 && <p className="text-sm text-destructive">Termina o descarta el borrador de pedido rápido antes de confirmar una recepción inteligente.</p>}<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={physicalConfirmed} disabled={confirming || excelReading} onChange={event=>setPhysicalConfirmed(event.target.checked)}/>Confirmo que los equipos están físicamente en bodega y revisé su referencia, condición y color.</label></div>}
            <div className="nx-excel-action"><p>{excelProblems ? "Revisa las filas marcadas. No se admiten registros parciales." : newCount ? "Se realizará una recepción y un pedido en la misma operación." : "Todos los equipos están listos para pasar al resumen del pedido."}</p>{newCount>0?<ConfirmDialog contentClassName="nx-emerald-dialog nx-quick-confirm-dialog" trigger={<Button type="button" disabled={Boolean(existingOrder || excelProblems || excelError || !customer || !physicalConfirmed || serials.length || confirming || pendingSerial || colorBatch || excelReading || runAction.pending)} loading={confirming}><Check size={16}/> Confirmar recepción y pedido</Button>} title="Confirmar recepción y pedido" description={"Se recibirán "+newCount+" equipos nuevos y se preparará un pedido de "+excelRows.length+" IMEI para "+(customer?.name||"el cliente")+". No se realizará el despacho."} confirmLabel="Confirmar operación" onConfirm={confirmIntelligentExcel}/>:<Button type="button" disabled={Boolean(excelProblems || excelError || !customer || confirming || pendingSerial || colorBatch || excelReading)} onClick={importExcel}><Check size={16}/> Añadir {excelRows.length} seriales</Button>}</div>
          </>}
        </>}
      </section>

      <div className={"nx-quick-workspace " + (excelMode ? "nx-excel-summary" : "")}>
        <section className="nx-quick-scan-panel" hidden={excelMode && !pendingSerial && !colorBatch}>
          <div className="nx-quick-section-title">
            <span className="nx-quick-section-number">02</span>
            <div><h2>Escanear serial</h2><p>Lector, cámara o teclado.</p></div>
          </div>
          {pendingSerial ? (
            <div className="nx-quick-batch space-y-3" aria-label="Configurar lote de color">
              <div>
                <p className="text-sm font-semibold">Configurar lote de color</p>
                <p className="text-xs text-muted-foreground">{pendingPreview?.product.name ?? "Referencia no disponible"} · {pendingPreview?.unit.condition ?? ""}</p>
                <p className="break-all font-mono text-xs">{pendingSerial}</p>
              </div>
              <div className="space-y-1 text-xs font-medium">
                <p>Color del lote</p>
                <OptionSelect className="nx-emerald-dialog" value={chosenColor} onChange={setBatchColor}
                  options={(pendingPreview?.colors ?? []).filter((color) => !pendingPreview?.unit.color ||
                    normalizarColor(color).toLocaleLowerCase("es") === normalizarColor(pendingPreview.unit.color).toLocaleLowerCase("es")).map((color) => ({ value: color, label: color }))}
                  placeholder="Seleccionar color" />
              </div>
              <label className="block space-y-1 text-xs font-medium">
                <span>Cantidad total del lote (incluye el primer IMEI)</span>
                <Input type="number" min={1} step={1} value={batchQuantity} onChange={(e) => setBatchQuantity(e.target.value)} />
              </label>
              <Button type="button" className="w-full" onClick={startBatch} disabled={!chosenColor || !pendingPreview || !Number.isSafeInteger(Number(batchQuantity)) || Number(batchQuantity) < 1}>Iniciar lote</Button>
              <Button type="button" variant="outline" className="w-full" onClick={cancelPending}>Cancelar primer IMEI</Button>
            </div>
          ) : (
          <div className="nx-quick-scanner">
            <SerialScanInput
              className="nx-quick-scan-controls"
              onScan={addScan}
              validate={validateSerial}
              recoverValidation={recoverValidation}
              autoFocus={Boolean(customer)}
              disabled={!customer || confirming || Boolean(existingOrder) || Boolean(excelName)}
              placeholder="Escanea IMEI y presiona Enter"
              hint="Enter o cámara para añadir una unidad."
              stacked
              submitLabel="Agregar serial"
            />
          </div>
          )}
          {colorBatch ? (
            <div className="nx-quick-batch space-y-2" aria-label="Lote de color activo">
              <p className="text-xs font-medium text-primary">LOTE ACTIVO · {colorBatch.color}</p>
              <p className="text-sm font-semibold">{db.products.find((p) => p.id === colorBatch.productId)?.name ?? "Referencia"} · {colorBatch.condition}</p>
              <p className="text-xl font-bold tabular-nums" role="status">{colorBatch.serials.length} / {colorBatch.quantity}</p>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: (100 * colorBatch.serials.length / colorBatch.quantity) + "%" }} /></div>
              <p className="text-xs text-muted-foreground">Faltan {colorBatch.quantity - colorBatch.serials.length} IMEI de este color.</p>
              <ConfirmDialog contentClassName="nx-emerald-dialog nx-quick-confirm-dialog" trigger={<Button type="button" variant="outline" size="sm" className="w-full">Finalizar lote antes de tiempo</Button>}
                title="Finalizar lote" description="Se conservarán solamente los IMEI ya capturados. El siguiente escaneo iniciará un lote nuevo."
                confirmLabel="Finalizar lote" onConfirm={finishBatch} />
            </div>
          ) : null}
          <p className="nx-quick-scan-footnote"><ScanLine size={14} />Los equipos se reservan solo al confirmar.</p>
        </section>

        <section className="nx-quick-review-panel">
          <div className="nx-quick-review-top">
            <div className="nx-quick-section-title">
              <span className="nx-quick-section-number">03</span>
              <div><h2>Seriales del pedido</h2><p>Agrupados por referencia, condición y color.</p></div>
            </div>
            <div className="nx-quick-review-actions">
              <div className="nx-quick-summary" role="status" aria-live="polite">
                <span><strong>{serials.length}</strong> IMEI</span>
                <span><strong>{groups.length}</strong> {groups.length === 1 ? "referencia" : "referencias"}</span>
              </div>
              {serials.length > 0 && !confirming ? (
                <Button type="button" size="sm" variant="ghost" className="nx-quick-clear" onClick={() => changeEntries([])}>Limpiar lista</Button>
              ) : null}
            </div>
          </div>

          {missingEntries.length > 0 ? (
            <div className="mt-3 rounded-lg border border-warning/40 p-3 text-xs text-warning">
              <p className="font-semibold">IMEI del borrador que ya no aparecen en inventario</p>
              {missingEntries.map((entry) => <div key={entry.serial} className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="break-all font-mono">{entry.serial}</span>
                <Button type="button" variant="ghost" size="sm" disabled={confirming} onClick={() => changeEntries(serialsRef.current.filter((item) => item.serial !== entry.serial))}>Quitar IMEI</Button>
              </div>)}
            </div>
          ) : null}

          {groups.length === 0 ? (
            <div className="nx-quick-empty">
              <span><Package size={27} /></span>
              <h3>Aún no has escaneado equipos</h3>
              <p>Las referencias y cantidades aparecerán aquí automáticamente, agrupadas por modelo, condición y color.</p>
            </div>
          ) : (
            <div className="nx-quick-groups" role="region" aria-label="Seriales agrupados por referencia" tabIndex={0}>
              {groups.map((group) => (
                <article className="nx-quick-group" key={group.key}>
                  <div className="nx-quick-group-head">
                    <div className="nx-quick-thumb">
                      {group.imageUrl ? <img src={group.imageUrl} alt="" loading="lazy" /> : <Package size={22}/>}
                    </div>
                    <div className="nx-quick-product-info">
                      <h3>{group.name}</h3>
                      <p>{group.sku} · {group.condition === "nuevo" ? "Nuevo" : "Seminuevo"}{group.color ? " · " + group.color : ""}</p>
                    </div>
                    <span className="nx-quick-quantity">{group.serials.length} {group.serials.length === 1 ? "unidad" : "unidades"}</span>
                  </div>
                  <ul className="nx-quick-serial-list" aria-label={"IMEI de " + group.name}>
                    {group.serials.map((entry) => {
                      const preview = previewQuickOrderUnit(db, entry.serial);
                      const needsColor = Boolean(preview?.colors.length && !entry.color);
                      return (
                        <li className="nx-quick-serial-chip" key={entry.serial}>
                          <button
                            type="button"
                            className="nx-quick-chip-copy"
                            aria-label={"Copiar serial " + entry.serial}
                            title={"Copiar IMEI " + entry.serial}
                            onClick={() => void copySerial(entry.serial)}
                          >
                            <span className="nx-quick-imei">{entry.serial}</span>
                          </button>
                          <button
                            type="button"
                            className="nx-quick-chip-remove"
                            aria-label={"Quitar serial " + entry.serial}
                            title="Quitar IMEI"
                            disabled={confirming}
                            onClick={() => changeEntries(serialsRef.current.filter((item) => item.serial !== entry.serial))}
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                          {preview?.colors.length && !preview.unit.color && !entry.color ? (
                            <div className="nx-quick-color-picker">
                              <OptionSelect className="nx-emerald-dialog"
                                value={entry.color}
                                onChange={(color) => changeColor(entry.serial, color)}
                                options={preview.colors.map((color) => ({ value: color, label: color }))}
                                placeholder="Seleccionar color"
                                disabled={confirming}
                                triggerClassName={needsColor ? "nx-quick-color-missing" : ""}
                              />
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="nx-quick-confirm-bar">
        <div className="nx-quick-confirm-copy">
          <strong>{serials.length} IMEI · {groups.length} referencias</strong>
          {pendingSerial || colorBatch || missingColors || changedStock || excelName ? (
            <span role="status">{excelName ? "Importa o retira el Excel antes de confirmar." : pendingSerial ? "Define el lote del primer IMEI." : colorBatch ? "Completa o finaliza el lote activo antes de confirmar." : missingColors ? "Selecciona los " + missingColors + " colores pendientes." : "Revisa seriales: alguno ya no está disponible."}</span>
          ) : null}
        </div>
        <ConfirmDialog contentClassName="nx-emerald-dialog nx-quick-confirm-dialog"
          trigger={<Button size="lg" disabled={!canSubmit} loading={confirming || runAction.pending}><Check /> {excelMode ? "Confirmar pedido Excel" : "Confirmar pedido rápido"}</Button>}
          title={excelMode ? "Confirmar pedido Excel" : "Confirmar pedido rápido"}
          description={"Se creará un pedido para " + (customer?.name ?? "el cliente") +
            " con " + serials.length + " seriales agrupados en " + groups.length +
            " referencias. Los IMEI quedarán reservados; el despacho físico se confirma después. Podrás descargar el PDF de relación de seriales desde el detalle."}
          confirmLabel="Crear y confirmar preparación"
          onConfirm={confirm}
        />
      </section>
      <p className="nx-quick-footer-note"><FileText size={14} aria-hidden="true" /> PDF y despacho disponibles en el detalle del pedido.</p>
    </main>
  );
};

export default PedidoRapido;
