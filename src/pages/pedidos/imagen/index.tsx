import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, ImagePlus, ScanLine, Trash2, Check, Plus, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStore } from "@/hooks/use-store";
import { useApp } from "@/hooks/use-app";
import { useRunAction } from "@/hooks/use-run-action";
import { createOrder } from "@/lib/actions/orders";
import { DomainError } from "@/lib/db";
import { parseImageOrder, findImageOrderCustomer, imageOrderLines, type ImageOrderRow } from "@/lib/image-order";
import { readOrderImage } from "@/lib/image-order-ocr";
import { useOrderCapture } from "@/hooks/use-order-capture";
import { isImageOrderCapture, type ImageOrderCapture as Draft } from "@/lib/order-recovery";

const empty:Draft={rows:[],customerId:"",hint:"",expected:null,warnings:[],raw:"",hash:""};
const selectClass="w-full rounded-lg border border-input bg-background px-2 py-2 text-sm min-w-0";
const loadDraft=(key:string):Draft=>{
  try { const v:unknown=JSON.parse(sessionStorage.getItem(key)||"null"); return isImageOrderCapture(v)?v:empty; }
  catch {return empty;}
};

function PedidoImagenEditor(){
  const {db}=useStore();
  const app=useApp();
  const {user}=app;
  const navigate=useNavigate();
  const runAction=useRunAction();
  const draftKey="nx-image-order-v1:"+user?.id;
  const capture=useOrderCapture(user?.id,"image-order",()=>loadDraft(draftKey),isImageOrderCapture);
  const draft=capture.data;
  const existingOrder=db.orders.find(o=>o.id===capture.orderId);
  const setDraft=(next:Draft|((previous:Draft)=>Draft))=>{
    if(existingOrder)return false;
    const ok=capture.write(typeof next==="function"?next(capture.latest()):next);
    if(ok){try{sessionStorage.removeItem(draftKey);}catch{/* conserva copia anterior */}}
    return ok;
  };
  const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState("");
  const [reading,setReading]=useState(false);
  const [progress,setProgress]=useState(0);
  const [reviewed,setReviewed]=useState(false);
  const [duplicateOk,setDuplicateOk]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [showText,setShowText]=useState(false);
  const busy=useRef(false);
  const fileInput=useRef<HTMLInputElement>(null);
  const customers=db.customers.filter(c=>c.isActive).sort((a,b)=>a.name.localeCompare(b.name));
  const products=db.products.filter(p=>p.isActive).sort((a,b)=>a.name.localeCompare(b.name));
  const total=draft.rows.reduce((n,r)=>n+(Number.isSafeInteger(r.quantity)&&r.quantity>0?r.quantity:0),0);
  const mismatch=draft.expected!==null && total!==draft.expected;
  const previous=draft.hash && db.orders.find(o=>o.customerId===draft.customerId && o.notes?.includes("[imagen:"+draft.hash+"]") && o.status!=="cancelado");
  let invalid="";
  try{imageOrderLines(draft.rows,products);}catch(e){invalid=e instanceof Error?e.message:"Revisa el pedido.";}
  const blocked=!customers.some(c=>c.id===draft.customerId)||!!invalid||!reviewed||Boolean(previous&&!duplicateOk)||reading||saving||Boolean(existingOrder);
  useEffect(()=>{
    if(!file){setPreview("");return;}
    const url=URL.createObjectURL(file);setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  const change=(patch:Partial<Draft>)=>{setDraft(d=>({...d,...patch}));setReviewed(false);setDuplicateOk(false);};
  const interpret=(raw:string,hash:string)=>{
    const parsed=parseImageOrder(raw,products);
    setDraft({rows:parsed.rows,customerId:findImageOrderCustomer(parsed.customer,customers),hint:parsed.customer,expected:parsed.expected,warnings:parsed.warnings,raw,hash});
    setReviewed(false);setDuplicateOk(false);
  };
  const scan=async(image:File)=>{
    if(busy.current||existingOrder)return;
    if(!["image/jpeg","image/png","image/webp"].includes(image.type)||image.size>15*1024*1024||!image.size){setError("Selecciona JPG, PNG o WEBP de hasta 15 MB.");return;}
    busy.current=true;setReading(true);setProgress(0);setError("");setReviewed(false);setDuplicateOk(false);
    try{
      const bytes=await crypto.subtle.digest("SHA-256",await image.arrayBuffer());
      const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
      const result=await readOrderImage(image,setProgress);
      if(!result.text.trim())throw new Error("No se encontró texto legible. Prueba otra imagen.");
      setFile(image);
      interpret(result.text,hash);
      if(result.confidence<65)setError("Lectura poco nítida: revisa cuidadosamente todas las líneas.");
    }catch(e){setError((e instanceof Error?e.message:"No se pudo leer la imagen.")+" Se conserva el borrador anterior.");}
    finally{busy.current=false;setReading(false);}
  };
  const updateRow=(i:number,patch:Partial<ImageOrderRow>)=>change({rows:draft.rows.map((r,j)=>j===i?{...r,...patch}:r)});
  const submit=async()=>{
    if(blocked||busy.current)return;
    busy.current=true;setSaving(true);
    try{
      const snapshot=capture.latest();
      const prepared=capture.prepare(snapshot);
      if(!prepared){toast.error("No se pudo proteger la captura local.");return;}
      try{sessionStorage.removeItem(draftKey);}catch{/* conserva copia anterior */}
      const order=await runAction((latest,actor)=>{
        const existing=snapshot.hash && latest.orders.find(o=>o.customerId===snapshot.customerId&&o.notes?.includes("[imagen:"+snapshot.hash+"]")&&o.status!=="cancelado");
        if(existing && !(duplicateOk && previous && existing.id===previous.id))throw new DomainError("Esta imagen ya tiene un pedido. Revisa el listado.");
        return createOrder(latest,actor,{customerId:snapshot.customerId,lineas:imageOrderLines(snapshot.rows,latest.products),recoveryOrderId:prepared.orderId,nota:snapshot.hash?"Origen: pedido desde imagen [imagen:"+snapshot.hash+"]":"Origen: pedido desde imagen"});
      },{success:"order.created",weighty:true,key:"pedido-imagen-confirmar",deferOptimistic:true});
      if(order){capture.clear(prepared.revision,true);navigate("/pedidos/"+order.id);}
    }catch(e){toast.error(e instanceof Error?e.message:"No se pudo crear el pedido.");}
    finally{busy.current=false;setSaving(false);}
  };
  return <main className="mx-auto max-w-7xl space-y-5 pb-24">
    <Button asChild variant="ghost" size="sm"><Link to="/pedidos"><ArrowLeft/> Volver a pedidos</Link></Button>
    <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
      <div className="space-y-1"><div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-emerald-600 dark:text-emerald-400"><ScanLine className="h-4 w-4"/> Captura visual</div><h1 className="text-3xl font-semibold tracking-tight">Pedido desde imagen</h1><p className="text-sm text-muted-foreground">Fotografía, revisa y pasa directamente a serializar.</p></div>
      <div className="flex gap-5"><div><p className="text-xs text-muted-foreground">Líneas</p><strong className="text-2xl tabular-nums">{draft.rows.length}</strong></div><div><p className="text-xs text-muted-foreground">Unidades</p><strong className="text-2xl tabular-nums text-emerald-600 dark:text-emerald-400">{total}</strong></div></div>
    </header>
    {capture.status==="unavailable"&&<p role="alert" className="text-xs text-destructive">Autoguardado no disponible. Revisa el almacenamiento antes de confirmar.</p>}
    {capture.status==="restored"&&!existingOrder&&<p role="status" className="text-xs text-primary">Captura recuperada. Vuelve a revisar el texto y las referencias antes de confirmar.</p>}
    {existingOrder&&<div className="flex flex-wrap items-center gap-2 text-sm"><span>Este borrador ya tiene un pedido.</span><Button asChild variant="outline" size="sm"><Link to={"/pedidos/"+existingOrder.id}>Abrir {existingOrder.code}</Link></Button><Button variant="ghost" size="sm" onClick={()=>{try{if(app.leerOperacionPendiente?.()){toast.error("Verifica primero la operación pendiente.");return;}}catch{return;}const revision=capture.revision();if(revision)capture.clear(revision,true);}}>Cerrar copia local</Button></div>}
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.4fr)]">
      <section className="space-y-3 lg:sticky lg:top-4">
        <div className="rounded-2xl border bg-muted/20 p-4">
          <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Seleccionar imagen" disabled={reading||saving} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void scan(f);}}/>
          <button type="button" disabled={reading||saving} onClick={()=>fileInput.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f&&!saving)void scan(f);}} className="group flex min-h-48 w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-xl border border-dashed bg-background p-3 text-center transition hover:border-emerald-500 disabled:opacity-60">
            {preview?<img src={preview} alt="Imagen del pedido" className="max-h-[52vh] w-full object-contain"/>:<><ImagePlus className="h-10 w-10 text-emerald-600"/><span className="font-semibold">Subir o arrastrar imagen</span><span className="text-xs text-muted-foreground">JPG, PNG, WEBP · hasta 15 MB</span></>}
          </button>
          {preview&&<Button variant="outline" className="mt-3 w-full" disabled={reading||saving} onClick={()=>fileInput.current?.click()}>Cambiar imagen</Button>}
          {reading&&<div className="mt-4 space-y-2" role="status"><p className="text-sm">Escaneando imagen · {Math.round(progress)}%</p><progress className="h-2 w-full accent-emerald-600" max={100} value={progress}/></div>}
        </div>
        {error&&<p role="alert" className="text-sm text-amber-600 dark:text-amber-400">{error}</p>}
        <Button variant="ghost" size="sm" onClick={()=>setShowText(v=>!v)}>{showText?"Ocultar":"Ver"} texto detectado</Button>
        {showText&&<div className="space-y-2"><textarea className="min-h-48 w-full rounded-lg border bg-background p-3 text-sm" value={draft.raw} disabled={reading||saving} onChange={e=>change({raw:e.target.value})}/><Button variant="outline" disabled={reading||saving||!draft.raw.trim()} onClick={()=>interpret(draft.raw,draft.hash)}>Interpretar texto corregido</Button></div>}
      </section>
      <section className="min-w-0 space-y-4">
        <div className="space-y-2"><label htmlFor="image-customer" className="text-sm font-semibold">Cliente</label>{draft.hint&&<p className="text-xs text-muted-foreground">Detectado: {draft.hint}</p>}<select id="image-customer" className={selectClass} value={draft.customerId} disabled={saving||reading} onChange={e=>change({customerId:e.target.value})}><option value="">Selecciona el destinatario</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        {(mismatch||draft.warnings.length>0)&&<div role="alert" className="space-y-1 rounded-lg border border-amber-500/40 p-3 text-sm"><p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4"/> Revisa la lectura</p>{mismatch&&<p>Total de la imagen: {draft.expected}. Total interpretado: {total}.</p>}{draft.warnings.map((w,i)=><p key={i} className="break-words text-xs">{w}</p>)}</div>}
        <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">Referencias detectadas</h2><Button variant="outline" size="sm" disabled={reading||saving} onClick={()=>change({rows:[...draft.rows,{source:"Manual",reference:"",quantity:1,condition:"",productId:"",color:"",colorHint:""}]})}><Plus/> Añadir línea</Button></div>
        {!draft.rows.length&&<p className="py-10 text-center text-sm text-muted-foreground">Aquí aparecerán las referencias y cantidades de la imagen.</p>}
        <div className="divide-y border-y">{draft.rows.map((row,i)=>{
          const product=products.find(p=>p.id===row.productId);
          return <article key={i} className="space-y-2 py-3">
            <div className="flex items-center gap-2"><span className="min-w-0 flex-1 break-words text-xs text-muted-foreground">{i+1}. {row.source}</span>{product?<Check className="h-4 w-4 shrink-0 text-emerald-600"/>:<span className="text-xs text-amber-600">Vincular</span>}<Button variant="ghost" size="icon" aria-label={"Eliminar línea "+(i+1)} disabled={saving||reading} onClick={()=>change({rows:draft.rows.filter((_,j)=>i!==j)})}><Trash2 className="h-4 w-4"/></Button></div>
            <select aria-label={"Referencia "+(i+1)} className={selectClass} value={row.productId} disabled={saving||reading} onChange={e=>updateRow(i,{productId:e.target.value,color:""})}><option value="">Seleccionar referencia del catálogo</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem] gap-2">
              <select aria-label="Condición" className={selectClass} value={row.condition} disabled={saving||reading} onChange={e=>updateRow(i,{condition:e.target.value as ImageOrderRow["condition"]})}><option value="">Condición</option><option value="seminuevo">Seminuevo</option><option value="nuevo">Nuevo</option></select>
              <select aria-label="Color" className={selectClass} value={row.color} disabled={saving||reading} onChange={e=>updateRow(i,{color:e.target.value,colorHint:e.target.value?row.colorHint:""})}><option value="">{row.colorHint?"Revisar: "+row.colorHint:"Sin color"}</option>{product?.colorVariants?.map(v=><option key={v.color} value={v.color}>{v.color}</option>)}</select>
              <Input aria-label="Cantidad" type="number" min={1} step={1} disabled={saving||reading} value={row.quantity||""} onChange={e=>updateRow(i,{quantity:Number(e.target.value)})}/>
            </div>
            {row.colorHint&&!row.color&&<Button size="sm" variant="ghost" disabled={saving||reading} onClick={()=>updateRow(i,{colorHint:""})}>Confirmar sin color</Button>}
          </article>;
        })}</div>
        {previous&&<div className="space-y-2 rounded-lg border p-3 text-sm"><p>Esta imagen ya se utilizó en el pedido <Link className="underline" to={"/pedidos/"+previous.id}>{previous.code}</Link>.</p><label className="flex gap-2"><input type="checkbox" checked={duplicateOk} onChange={e=>setDuplicateOk(e.target.checked)}/> Deseo crear otro pedido distinto.</label></div>}
        {draft.rows.length>0&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={reviewed} disabled={saving||reading} onChange={e=>setReviewed(e.target.checked)}/> Confirmo que el cliente, las cantidades, condiciones y colores coinciden con el pedido original.</label>}
        {draft.rows.length>0&&invalid&&<p className="text-xs text-muted-foreground">{invalid}</p>}
        <footer className="sticky bottom-0 z-10 space-y-2 border-t bg-background/95 py-3 backdrop-blur">
          <div className="flex justify-between text-sm"><span>Nuevo: {draft.rows.filter(r=>r.condition==="nuevo").reduce((s,r)=>s+r.quantity,0)} · Seminuevo: {draft.rows.filter(r=>r.condition==="seminuevo").reduce((s,r)=>s+r.quantity,0)}</span><strong>{total} unidades</strong></div>
          <Button className="w-full" disabled={blocked} onClick={()=>void submit()}>{saving?"Guardando…":"Crear pedido y serializar"}</Button>
          <p className="text-center text-xs text-muted-foreground">No reserva ni modifica existencias hasta la serialización habitual.</p>
        </footer>
      </section>
    </div>
  </main>;
}

export default function PedidoImagen(){const {user}=useApp();return <PedidoImagenEditor key={user?.id??"no-user"}/>;}
