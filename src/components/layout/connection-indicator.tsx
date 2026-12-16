import { useCallback, useContext, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudOff, Loader2, RefreshCw, ShieldAlert, Wifi } from "lucide-react";
import { AppContext } from "@/store/contexts";
import type { OperationReceipt } from "@/lib/operation-receipts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { NextSlot } from "@/lib/next-workspaces";

/** Network hints are not a server health check. No new timers or polling. */
export const ConnectionIndicator = ({ slot }: { slot: NextSlot }) => {
  const app = useContext(AppContext);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [receipt, setReceipt] = useState<OperationReceipt | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reviewed, setReviewed] = useState<OperationReceipt | null>(null);
  const [message, setMessage] = useState("");
  const status = app?.estadoConexion;
  const read = app?.leerOperacionPendiente;
  const actorId = app?.user?.id;
  const refreshLocal = useCallback(() => {
    try {
      setReceipt(read?.() ?? null);
      setStorageError(false);
    } catch {
      setReceipt(null);
      setStorageError(true);
    }
  }, [read]);

  useEffect(() => {
    const network = () => { setOnline(navigator.onLine); refreshLocal(); };
    const visible = () => { if (document.visibilityState === "visible") network(); };
    window.addEventListener("online", network);
    window.addEventListener("offline", network);
    window.addEventListener("storage", refreshLocal);
    window.addEventListener("focus", network);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", network);
      window.removeEventListener("offline", network);
      window.removeEventListener("storage", refreshLocal);
      window.removeEventListener("focus", network);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refreshLocal]);

  useEffect(() => { refreshLocal(); }, [refreshLocal, actorId, slot, status?.guardando, status?.sincronizando, status?.sincronizacionPendiente, open]);

  // The parent keys this component by actor and workspace. Never carry an
  // acknowledgement to another user or Next slot.
  if (!app || !actorId || !status) return null;
  const working = busy || status.guardando || status.sincronizando;
  const pending = Boolean(receipt) || storageError;
  const label = !online ? "Sin conexión" : status.guardando ? "Guardando" :
    busy || status.sincronizando ? "Sincronizando" : pending ? "Operación pendiente" :
    status.sincronizacionPendiente ? "Sincronización pendiente" : "Con conexión";
  const Icon = !online ? CloudOff : working ? Loader2 : pending || status.sincronizacionPendiente ? ShieldAlert : Wifi;
  const color = !online ? "text-destructive" : pending || status.sincronizacionPendiente ? "text-amber-700 dark:text-amber-300" : "text-primary";
  const readyToAcknowledge = Boolean(reviewed && receipt && reviewed.operationId === receipt.operationId &&
    reviewed.status === receipt.status && reviewed.status !== "pending");

  const review = async () => {
    if (working || !online || !app.revisarOperacionPendiente) return;
    setBusy(true); setReviewed(null); setMessage("");
    try {
      const resolved = await app.revisarOperacionPendiente();
      setReviewed(resolved);
      if (!resolved) setMessage("No hay un comprobante pendiente en este espacio.");
    } catch {
      setMessage("No se pudo completar la revisión. El comprobante se conserva; vuelve a intentarlo cuando la conexión sea estable.");
    } finally { refreshLocal(); setBusy(false); }
  };
  const acknowledge = () => {
    if (!reviewed || !readyToAcknowledge || working || !online) return;
    try {
      if (!app.reconocerOperacionPendiente?.(reviewed.operationId)) {
        setMessage("Todavía no se puede liberar el guardado. Revisa el comprobante de nuevo.");
        setReviewed(null);
      } else {
        setMessage("Revisión finalizada. El inventario se ha actualizado.");
        setReviewed(null);
      }
    } catch { setMessage("No se pudo conservar la revisión. Vuelve a verificar."); setReviewed(null); }
    refreshLocal();
  };
  const sync = async () => {
    if (!online || working || pending) return;
    setBusy(true); setMessage("");
    try { await app.refrescar(); }
    catch { setMessage("No se pudo actualizar el inventario."); }
    finally { refreshLocal(); setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) { setOpen(next); if (next) { setMessage(""); refreshLocal(); } } }}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm"
          className={`relative h-9 shrink-0 gap-1.5 px-2 ${color}`}
          aria-label={`Estado de conexión: ${label}`} title={label}>
          <Icon className={`size-[19px] ${working && online ? "motion-safe:animate-spin" : ""}`} aria-hidden="true"/>
          <span className="hidden text-[11px] font-semibold 2xl:inline">{label}</span>
          {pending && <span className="absolute right-1 top-1 size-2 rounded-full bg-amber-500 ring-2 ring-card" aria-hidden="true"/>}
          <span className="sr-only" role="status" aria-live="polite">{label}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Conexión y guardados</DialogTitle>
          <DialogDescription>Next {slot} · Revisa el estado sin repetir capturas.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <Icon className={`size-6 shrink-0 ${color}`} aria-hidden="true"/>
            <div className="min-w-0">
              <p className="font-semibold">{label}</p>
              <p className="text-xs text-muted-foreground">{online ? "El dispositivo detecta acceso a la red. No garantiza por sí solo la disponibilidad del servidor." : "No se permiten nuevos guardados sin conexión."}</p>
            </div>
          </div>
          {storageError ? <p className="text-sm text-destructive" role="alert">No se pudo leer el comprobante local. No borres los datos del navegador ni repitas la operación. Revisa el almacenamiento del dispositivo.</p> : null}
          {receipt ? (
            <section aria-label="Comprobante pendiente" className="space-y-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true"/>
                <div className="min-w-0">
                  <p className="font-semibold text-sm">Operación por revisar</p>
                  <p className="text-xs text-muted-foreground">No vuelvas a enviar la captura antes de conocer su resultado.</p>
                  <p className="mt-2 break-all font-mono text-xs text-muted-foreground">{receipt.operationId}</p>
                </div>
              </div>
              {readyToAcknowledge ? (
                <div role="status" className="flex items-start gap-2 border-l-2 border-primary pl-3 text-sm">
                  <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true"/>
                  <div><p className="font-semibold">{reviewed?.status === "confirmed" ? "Guardado confirmado por el servidor" : "Operación cancelada sin confirmar"}</p>
                    <p className="text-muted-foreground text-xs mt-1">{reviewed?.status === "confirmed" ? "Consulta el registro guardado y descarta cualquier borrador duplicado antes de continuar. No repitas esta captura." : "El servidor impide que la solicitud original llegue a ejecutarse más tarde. Revisa la captura antes de volver a enviarla."}</p></div>
                </div>
              ) : <p className="text-xs text-muted-foreground">Verificar consulta el comprobante y, si no hay confirmación, cancela de forma segura la solicitud original. No vuelve a guardar equipos.</p>}
            </section>
          ) : !storageError && <p className="text-sm text-muted-foreground">{status.sincronizacionPendiente ? "Falta conciliar el inventario con el servidor." : "No hay comprobantes pendientes en este espacio."}</p>}
          {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
        </div>
        <DialogFooter>
          {receipt && !storageError ? readyToAcknowledge ?
            <Button type="button" disabled={!online || working} onClick={acknowledge}>He revisado el resultado</Button> :
            <Button type="button" disabled={!online || working || !app.revisarOperacionPendiente} onClick={() => void review()}><RefreshCw className="mr-2 size-4" aria-hidden="true"/>Verificar operación</Button> :
            <Button type="button" variant="outline" disabled={!online || working || storageError} onClick={() => void sync()}><RefreshCw className="mr-2 size-4" aria-hidden="true"/>Actualizar inventario</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
