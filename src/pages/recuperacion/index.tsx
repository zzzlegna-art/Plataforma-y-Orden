import { useCallback, useEffect, useState } from "react";
import { ArrowRight, ArchiveRestore, ClipboardList, PackagePlus, ShieldCheck, RefreshCw, AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useApp } from "@/hooks/use-app";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { discardRecovery, listRecovery, type RecoveryEntry } from "@/lib/recovery-center";
import { currentDraftScope, draftKey } from "@/lib/operation-drafts";

const dateLabel=(time:number|null)=>time===null||!Number.isFinite(new Date(time).getTime())?"Fecha no disponible":new Intl.DateTimeFormat("es-CO",{dateStyle:"medium",timeStyle:"short"}).format(time);

function RecoveryPage(){
  const app=useApp();
  const userId=app.user?.id??"";
  const ctx={userId,role:app.role,db:app.db};
  const [refresh,setRefresh]=useState(0);
  const update=useCallback(()=>setRefresh(n=>n+1),[]);
  // Only local reads, triggered by mounting, actual changes or manual refresh.
  useEffect(()=>{
    const visible=()=>{if(document.visibilityState==="visible")update();};
    window.addEventListener("storage",update);
    window.addEventListener("focus",update);
    document.addEventListener("visibilitychange",visible);
    return()=>{window.removeEventListener("storage",update);window.removeEventListener("focus",update);document.removeEventListener("visibilitychange",visible);};
  },[update]);
  // Read on render (including local refresh events) rather than caching sensitive
  // metadata across authentication changes. No backend fetch.
  const listing=listRecovery(ctx);
  const busy=Boolean(app.estadoConexion?.guardando||app.estadoConexion?.sincronizando||app.estadoConexion?.sincronizacionPendiente);
  let blocked=listing.receiptBlocked||busy||listing.error;
  try{blocked=blocked||Boolean(app.leerOperacionPendiente?.());}catch{blocked=true;}
  const discard=(entry:RecoveryEntry)=>{
    // Recheck live session scope, receipt, state and exact revision after the dialog.
    try{
      if(!app.user||app.estadoConexion?.guardando||app.estadoConexion?.sincronizando||app.estadoConexion?.sincronizacionPendiente||app.leerOperacionPendiente?.()){
        toast.error("Verifica primero los guardados pendientes.");update();return;
      }
      const result=discardRecovery({userId:app.user.id,role:app.role,db:app.db},entry);
      if(result==="removed")toast.success("Copia local descartada. No se modificó el servidor.");
      else toast.error(result==="changed"?"La captura cambió. Revisa la versión más reciente.":"No se pudo descartar de forma segura. Conserva la captura.");
    }catch{toast.error("No se pudo descartar de forma segura.");}
    update();
  };
  return <main className="mx-auto w-full max-w-5xl space-y-6 pb-10 motion-safe:animate-fade-in" data-local-refresh={refresh}>
    <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ArchiveRestore className="size-6" aria-hidden="true"/></span>
        <div><p className="text-xs font-semibold tracking-wide text-primary">Next {listing.scope?.slot??"—"} · En este dispositivo</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Centro de recuperación</h1>
          <p className="mt-1 text-sm text-muted-foreground">Continúa capturas que todavía necesitan revisión o confirmación.</p>
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={update}><RefreshCw className="size-4"/>Actualizar lista local</Button>
    </header>
    {listing.error?<div role="alert" className="flex gap-2 text-sm text-destructive"><AlertTriangle className="size-5 shrink-0"/>No se pudo leer el almacenamiento local. No borres los datos del navegador.</div>:null}
    {blocked&&!listing.error?<div role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/30 p-3 text-sm"><AlertTriangle className="size-5 shrink-0 text-amber-600 dark:text-amber-300"/><div><p className="font-medium">Revisión de guardados pendiente</p><p className="text-xs text-muted-foreground">Abre el indicador de conexión de la barra superior y verifica el resultado. Por seguridad, no se permite descartar capturas hasta completar la revisión.</p></div></div>:null}
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h2 className="text-base font-semibold">Capturas locales</h2><span className="text-sm tabular-nums text-muted-foreground">{listing.entries.length} pendientes de revisar</span></div>
    {!listing.error&&!listing.entries.length?<div className="grid justify-items-center gap-2 border-y py-14 text-center"><ShieldCheck className="size-9 text-primary" aria-hidden="true"/><p className="font-semibold">No hay capturas pendientes</p><p className="max-w-sm text-sm text-muted-foreground">Los borradores de este espacio aparecerán aquí cuando registres información sin terminar.</p><Button variant="outline" asChild size="sm" className="mt-3"><Link to="/panel">Volver al panel</Link></Button></div>:null}
    <div className="divide-y border-y">
      {listing.entries.map(entry=>{
        const Icon=entry.scope.module==="reception"?PackagePlus:entry.scope.module.startsWith("warranty")?ShieldCheck:ClipboardList;
        const label=entry.state==="review"?"Requiere revisión":entry.state==="unreadable"?"No legible":entry.state==="legacy"?"Formato anterior":"Borrador local";
        return <article key={entry.key} className="flex flex-wrap items-start gap-3 py-4 sm:items-center">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-primary"><Icon className="size-5" aria-hidden="true"/></span>
          <div className="min-w-0 flex-1 basis-[12rem] space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h3 className="font-semibold">{entry.title}</h3><span className={entry.state==="review"||entry.state==="unreadable"?"text-xs font-medium text-amber-700 dark:text-amber-300":"text-xs text-muted-foreground"}>{label}</span></div>
            <p className="break-words text-sm text-muted-foreground">{entry.detail}</p>
            <p className="text-xs text-muted-foreground">{dateLabel(entry.updatedAt)}</p>
            {entry.reason?<p className="text-xs text-muted-foreground">{entry.reason}</p>:null}
          </div>
          <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5">
            {entry.to?<Button asChild size="sm" variant="outline"><Link to={entry.to}>Continuar <ArrowRight className="size-4"/></Link></Button>:null}
            <ConfirmDialog trigger={<Button variant="ghost" size="sm" className="text-destructive" disabled={blocked||entry.locked||!entry.revision} aria-label={"Descartar "+entry.title}>Descartar</Button>}
              title={"Descartar "+entry.title.toLowerCase()} description="Se eliminará únicamente esta copia local. Los pedidos, recepciones, garantías y movimientos ya guardados seguirán intactos. Revisa cualquier operación confirmada antes de continuar." confirmLabel="Descartar copia local" contentClassName="nx-emerald-dialog" destructive onConfirm={()=>discard(entry)}/>
          </div>
        </article>;
      })}
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">Solo se muestran las capturas de tu usuario y del Next actual. Para recuperar otro espacio, ábrelo desde su pestaña correspondiente. Los borradores no son reservas ni confirmaciones de inventario.</p>
  </main>;
}
export default function RecoveryCenter(){
  const {user}=useApp();
  const scope=currentDraftScope(user?.id,"order","new");
  return <RecoveryPage key={scope?draftKey(scope):user?.id??"no-user"}/>;
}
