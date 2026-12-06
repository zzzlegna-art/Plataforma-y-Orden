import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Download, FileSpreadsheet, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { useApp } from "@/hooks/use-app";
import { useStore } from "@/hooks/use-store";
import { useRunAction } from "@/hooks/use-run-action";
import { currentQuickOrderDraftKey } from "@/lib/quick-order-draft";
import { esProductoRepuesto } from "@/lib/products";
import type { UnitCondition } from "@/lib/types";
import { createExcelOrder, emptyExcelDraft, EXCEL_BYTES, EXCEL_COLUMNS, EXCEL_LIMIT, inspectExcelOrder, makeOrderTemplate, parseOrderExcel, type ExcelDraft, type ExcelRow, type TemplateColumn } from "@/lib/order-excel";
import "./pedido-excel.css";

function loadDraft(key: string | null): ExcelDraft {
  if (!key) return emptyExcelDraft();
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as ExcelDraft | null;
    if (!v || v.version !== 1 || typeof v.file !== "string" || typeof v.customerId !== "string" ||
      !Array.isArray(v.rows) || v.rows.length > EXCEL_LIMIT || !v.rows.every(r=>r && typeof r.id==="string" && typeof r.column==="string" && typeof r.header==="string" && r.header.length<=180 && typeof r.serial==="string" && r.serial.length<=100 && (r.error===undefined||typeof r.error==="string")) ||
      new Set(v.rows.map(r=>r.id)).size !== v.rows.length ||
      !Array.isArray(v.excluded) || !v.excluded.every(x=>typeof x==="string") ||
      !Array.isArray(v.reviewed) || !v.reviewed.every(x=>typeof x==="string") ||
      !v.colors || typeof v.colors!=="object" || Array.isArray(v.colors) || !Object.values(v.colors).every(x=>typeof x==="string")) return emptyExcelDraft();
    return {...v,orderId:v.orderId || emptyExcelDraft().orderId};
  } catch { return emptyExcelDraft(); }
}
const PedidoExcel = () => {
  const { user } = useApp();
  const quick = currentQuickOrderDraftKey(user?.id);
  const draftKey = quick?.replace("quick-order-draft", "excel-order-draft") ?? null;
  return <Editor key={draftKey ?? user?.id ?? "no-storage"} draftKey={draftKey}/>;
};

function Editor({draftKey}:{draftKey:string|null}) {
  const {db}=useStore();
  const {refrescar}=useApp();
  const navigate=useNavigate();
  const run=useRunAction();
  const [draft,setDraft]=useState(()=>loadDraft(draftKey));
  const ref=useRef(draft);
  const busy=useRef(false);
  const [working,setWorking]=useState(false);
  const [storageError,setStorageError]=useState(!draftKey);
  const [showTemplate,setShowTemplate]=useState(false);
  const [productId,setProductId]=useState("");
  const [condition,setCondition]=useState<UnitCondition>("nuevo");
  const [color,setColor]=useState("");
  const [columns,setColumns]=useState<TemplateColumn[]>([]);
  const [capacity,setCapacity]=useState("250");
  const [onlyErrors,setOnlyErrors]=useState(true);
  const [filter,setFilter]=useState("");
  const [message,setMessage]=useState("");
  const [dragging,setDragging]=useState(false);
  const picker=useRef<HTMLInputElement>(null);
  const selectedProduct=db.products.find(p=>p.id===productId);
  const products=useMemo(()=>db.products.filter(p=>p.isActive&&!esProductoRepuesto(db,p)).sort((a,b)=>a.name.localeCompare(b.name,"es")),[db]);
  const customers=useMemo(()=>db.customers.filter(c=>c.isActive).sort((a,b)=>a.name.localeCompare(b.name,"es")),[db.customers]);
  const customer=customers.find(c=>c.id===draft.customerId);
  const save=(v:ExcelDraft)=>{
    ref.current=v;setDraft(v);
    try{
      if(!draftKey)throw Error("Sin almacenamiento");
      if(v.rows.length)localStorage.setItem(draftKey,JSON.stringify(v));else localStorage.removeItem(draftKey);
      setStorageError(false);
    }catch{setStorageError(true);}
  };
  const edit=(v:Partial<ExcelDraft>)=>{if(!busy.current)save({...ref.current,...v});};
  useEffect(()=>{
    if(!draft.rows.length||(!storageError&&!working))return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[draft.rows.length,storageError,working]);
  const checks=useMemo(()=>inspectExcelOrder(db,draft),[db,draft]);
  const errors=checks.filter(c=>c.issue);
  const groups=useMemo(()=>{
    const m=new Map<string,{name:string;sku:string;condition:string;color?:string;rows:ExcelRow[]}>();
    for(const c of checks){
      if(!c.input||!c.product||!c.unit)continue;
      const k=[c.product.id,c.unit.condition,c.input.color??""].join("|");
      const g=m.get(k);if(g)g.rows.push(c.row);else m.set(k,{name:c.product.name,sku:c.product.sku,condition:c.unit.condition,color:c.input.color,rows:[c.row]});
    }
    return [...m.values()];
  },[checks]);
  const valid=checks.length-errors.length;
  const existingOrder=db.orders.find(o=>o.id===draft.orderId);
  const canConfirm=Boolean(customer&&checks.length&&!errors.length&&!working&&!run.pending&&!existingOrder);
  const begin=()=>{if(busy.current)return false;busy.current=true;setWorking(true);setMessage("");return true;};
  const end=()=>{busy.current=false;setWorking(false);};
  const upload=async(file?:File)=>{
    if(!file||!begin())return;
    try{
      if(!/\.xlsx$/i.test(file.name)||file.size>EXCEL_BYTES)throw Error("Usa un archivo .xlsx de máximo 2 MB. Convierte los .xls antiguos desde Excel.");
      const rows=parseOrderExcel(await file.arrayBuffer());
      save({...emptyExcelDraft(),file:file.name.slice(0,180),rows});
      setOnlyErrors(true);setFilter("");
      toast.success(rows.length+" seriales detectados. Selecciona el cliente.");
      // Refresh is read-only; the domain action repeats all checks at confirmation.
      await refrescar();
    }catch(e){setMessage(e instanceof Error?e.message:"No se pudo leer el Excel.");}
    finally{end();if(picker.current)picker.current.value="";}
  };
  const addColumn=()=>{
    if(!selectedProduct||columns.length>=EXCEL_COLUMNS)return;
    if(selectedProduct.colorVariants?.length&&!color)return;
    const item:TemplateColumn={sku:selectedProduct.sku,name:selectedProduct.name,condition,color:color||undefined};
    if(columns.some(c=>c.sku===item.sku&&c.condition===item.condition&&c.color===item.color)){toast.error("Esta columna ya está incluida.");return;}
    setColumns(old=>[...old,item]);
  };
  const download=()=>{
    try{
      const bytes=makeOrderTemplate(columns,Number(capacity));
      const blob=new Blob([bytes.slice().buffer as ArrayBuffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
      const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="Plantilla_Pedido_NEXORA.xlsx";link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(e){toast.error(e instanceof Error?e.message:"No se pudo generar la plantilla.");}
  };
  const confirm=async()=>{
    if(!canConfirm||!begin())return;
    const submitted=ref.current;
    save(submitted); // Persiste el identificador antes de cualquier solicitud al servidor.
    try{
      await refrescar();
      const order=await run((latest,actor)=>createExcelOrder(latest,actor,submitted),{key:"crear-pedido-excel",weighty:true,deferOptimistic:true});
      if(order){save(emptyExcelDraft());toast.success("Pedido preparado. Seriales reservados.");navigate("/pedidos/"+order.id);}
      else setMessage("No se confirmó el pedido. El borrador sigue guardado; revisa los pedidos y vuelve a validar antes de reintentar.");
    }catch{setMessage("No se pudo actualizar el inventario. No se borró el borrador.");}
    finally{end();}
  };
  const refresh=async()=>{if(!begin())return;try{await refrescar();}catch{setMessage("No se pudo actualizar el inventario.");}finally{end();}};
  const exclude=(id:string)=>edit({excluded:[...ref.current.excluded,id]});
  const visible=checks.filter(c=>(!onlyErrors||c.issue)&&[c.row.serial,c.row.header,c.product?.name??"",c.issue??""].some(x=>x.toLowerCase().includes(filter.toLowerCase())));
  return <main className="nx-excel-order w-full min-w-0 space-y-4">
    <Button asChild variant="ghost" size="sm"><Link to="/pedidos"><ArrowLeft size={16}/> Volver a pedidos</Link></Button>
    <header className="nx-excel-heading">
      <div><h1>Pedido desde Excel</h1><p>Importa seriales y prepara el pedido.</p></div>
      <Button variant="outline" onClick={()=>setShowTemplate(v=>!v)} aria-expanded={showTemplate} disabled={working}><Download size={16}/> Generar plantilla</Button>
    </header>
    {showTemplate&&<section className="nx-excel-panel space-y-3" aria-label="Generar plantilla Excel">
      <div className="nx-excel-section"><h2>Plantilla personalizada</h2><span>{columns.length}/{EXCEL_COLUMNS} columnas</span></div>
      <div className="nx-excel-template-fields">
        <label>Referencia<select value={productId} onChange={e=>{setProductId(e.target.value);setColor("");}}><option value="">Selecciona referencia</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
        <label>Condición<select value={condition} onChange={e=>setCondition(e.target.value as UnitCondition)}><option value="nuevo">Nuevo</option><option value="seminuevo">Seminuevo</option></select></label>
        {!!selectedProduct?.colorVariants?.length&&<label>Color<select value={color} onChange={e=>setColor(e.target.value)}><option value="">Selecciona color</option>{selectedProduct.colorVariants.map(v=><option key={v.color}>{v.color}</option>)}</select></label>}
        <Button variant="outline" onClick={addColumn} disabled={!selectedProduct||columns.length>=EXCEL_COLUMNS||Boolean(selectedProduct.colorVariants?.length&&!color)}><Plus size={15}/> Añadir columna</Button>
      </div>
      <div className="divide-y">{columns.map((c,i)=><div className="nx-excel-template-row" key={i}><span>{c.name} · {c.condition}{c.color?" · "+c.color:""}</span><Button variant="ghost" size="sm" aria-label={"Quitar columna "+c.name} onClick={()=>setColumns(old=>old.filter((_,j)=>i!==j))}><X size={15}/></Button></div>)}</div>
      <div className="nx-excel-template-fields"><label>Filas por columna<Input type="number" min={1} max={EXCEL_LIMIT} value={capacity} onChange={e=>setCapacity(e.target.value)}/></label><Button onClick={download} disabled={!columns.length||!Number.isSafeInteger(Number(capacity))||Number(capacity)<1||Number(capacity)>EXCEL_LIMIT}><Download size={16}/> Descargar Excel</Button></div>
      <p className="nx-excel-hint">Celdas de texto, encabezados por referencia y aviso de duplicados. Máximo 1.000 seriales por pedido.</p>
    </section>}
    <section className="nx-excel-panel space-y-3">
      <div className="nx-excel-section"><h2>01 · Archivo Excel</h2>{draft.file&&<span>{draft.rows.length} registros</span>}</div>
      <input ref={picker} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={e=>void upload(e.target.files?.[0])}/>
      <div className="nx-excel-drop" data-dragging={dragging} onDragOver={e=>{e.preventDefault();if(!draft.rows.length&&!working)setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={e=>{e.preventDefault();setDragging(false);if(!draft.rows.length&&!working)void upload(e.dataTransfer.files[0]);}}>
        <FileSpreadsheet size={25}/><div className="min-w-0 flex-1"><p className="font-semibold break-all">{draft.file||"Arrastra un archivo Excel o selecciónalo"}</p><p className="nx-excel-hint">.xlsx · máximo 2 MB · referencias en la primera fila</p></div>
        {!draft.rows.length?<Button onClick={()=>picker.current?.click()} disabled={working}>Seleccionar archivo</Button>:<ConfirmDialog trigger={<Button variant="outline" disabled={working}>Cambiar archivo</Button>} title="Cambiar archivo" description="El archivo nuevo reemplazará el borrador si se puede leer correctamente. No se modificará inventario." confirmLabel="Seleccionar otro" onConfirm={()=>picker.current?.click()}/>}
      </div>
      {draft.rows.length>0&&<label className="nx-excel-customer">02 · Cliente del pedido<select value={draft.customerId} disabled={working} onChange={e=>edit({customerId:e.target.value})}><option value="">Selecciona el cliente</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
    </section>
    {existingOrder&&draft.rows.length>0&&<div className="nx-excel-alert">Ya existe un pedido asociado a esta importación. <Link className="underline" to={"/pedidos/"+existingOrder.id}>Consultar pedido</Link></div>}
    {message&&<p role="alert" className="nx-excel-alert">{message}</p>}
    {storageError&&draft.rows.length>0&&<p role="alert" className="nx-excel-alert">El borrador no se pudo guardar en este dispositivo. Evita recargar o salir.</p>}
    {!!draft.rows.length&&<>
      <section className="nx-excel-panel space-y-3">
        <div className="nx-excel-section"><h2>03 · Validación del pedido</h2><Button variant="outline" size="sm" onClick={()=>void refresh()} disabled={working}><RefreshCw size={15}/> Actualizar inventario</Button></div>
        <div className="nx-excel-metrics"><div><span>Detectados</span><strong>{draft.rows.length}</strong></div><div><span>Disponibles</span><strong className="text-primary">{valid}</strong></div><div><span>Por revisar</span><strong className={errors.length?"text-destructive":""}>{errors.length}</strong></div><div><span>Excluidos</span><strong>{draft.rows.length-checks.length}</strong></div></div>
        <div className="h-1.5 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary transition-all" style={{width:(100*valid/Math.max(1,checks.length))+"%"}}/></div>
        {!customer&&<p className="nx-excel-hint">Selecciona un cliente para validar su categoría.</p>}
        <div className="nx-excel-filter"><Input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Buscar serial o referencia"/><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={onlyErrors} onChange={e=>setOnlyErrors(e.target.checked)}/> Solo inconsistencias</label></div>
        <div className="nx-excel-review-list">
          {visible.map(c=><div className="nx-excel-review-row" key={c.row.id}>
            <div className="min-w-0"><p className="font-mono font-semibold break-all text-sm">{c.row.serial||"Celda inválida"}</p><p className="nx-excel-hint break-words">{c.row.id.replace(":"," · ")} · {c.row.header||"Sin encabezado"}</p>{c.product&&<p className="text-xs">{c.product.name} · {c.unit?.condition}</p>}</div>
            <div className="min-w-0">{c.issue?<p className="text-destructive text-xs font-medium">{c.issue}</p>:<p className="text-primary text-xs">Validado{c.input?.color?" · "+c.input.color:""}</p>}
              {c.review&&<Button variant="outline" size="sm" disabled={working} onClick={()=>edit({reviewed:[...ref.current.reviewed,c.row.id]})}>Confirmar referencia real</Button>}
              {c.options&&<select aria-label={"Color de "+c.row.serial} value={draft.colors[c.row.id]??""} disabled={working} onChange={e=>edit({colors:{...ref.current.colors,[c.row.id]:e.target.value}})}><option value="">Seleccionar color</option>{c.options.map(o=><option key={o}>{o}</option>)}</select>}
            </div>
            <Button variant="ghost" size="sm" disabled={working} onClick={()=>exclude(c.row.id)} aria-label={"Excluir "+c.row.serial}>Excluir</Button>
          </div>)}
          {!visible.length&&<p className="nx-excel-hint p-3">{errors.length?"No hay coincidencias.":"No hay inconsistencias en los seriales incluidos."}</p>}
        </div>
        {!!draft.excluded.length&&<details><summary className="cursor-pointer text-sm text-muted-foreground">Seriales excluidos ({draft.excluded.length})</summary>{draft.rows.filter(r=>draft.excluded.includes(r.id)).map(r=><div className="nx-excel-template-row" key={r.id}><span className="break-all">{r.serial||r.id}</span><Button variant="ghost" size="sm" disabled={working} onClick={()=>edit({excluded:ref.current.excluded.filter(id=>id!==r.id)})}>Restaurar</Button></div>)}</details>}
      </section>
      <section className="nx-excel-panel space-y-2">
        <div className="nx-excel-section"><h2>04 · Referencias del pedido</h2><span>{groups.length} grupos</span></div>
        {groups.map(g=><details key={[g.sku,g.condition,g.color].join("|")} className="nx-excel-group"><summary><span><strong>{g.name}</strong><small>{g.sku} · {g.condition}{g.color?" · "+g.color:""}</small></span><strong>{g.rows.length} und.</strong></summary><div className="nx-excel-serials">{g.rows.map(r=><span key={r.id}>{r.serial}</span>)}</div></details>)}
        {!groups.length&&<p className="nx-excel-hint">Todavía no hay referencias válidas.</p>}
      </section>
      <footer className="nx-excel-footer"><div><strong>{valid} unidades · {groups.length} grupos</strong><p className="nx-excel-hint">{customer?.name??"Sin cliente"} · {errors.length?"Revisión pendiente":"Pendiente de confirmar"}</p></div><div className="flex flex-wrap gap-2">
        <ConfirmDialog trigger={<Button variant="ghost" disabled={working}>Descartar borrador</Button>} title="Descartar pedido importado" description="Se eliminará el borrador local, sin modificar inventario." confirmLabel="Descartar" destructive onConfirm={()=>edit(emptyExcelDraft())}/>
        <ConfirmDialog trigger={<Button disabled={!canConfirm}><Check size={16}/> {working?"Procesando…":"Confirmar pedido"}</Button>} title="Confirmar pedido desde Excel" description={"Se reservarán "+valid+" equipos para "+(customer?.name??"el cliente")+". El pedido quedará pendiente de despacho. No se incluirán los seriales excluidos."} confirmLabel="Confirmar pedido" onConfirm={confirm}/>
      </div></footer>
    </>}
  </main>;
}
export default PedidoExcel;
