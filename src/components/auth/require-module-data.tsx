import { useContext, useEffect, useState, type ReactNode } from "react";
import { ModuleDataContext } from "@/store/contexts";
import { StartupSettled } from "@/store/startup-context";
import { Button } from "@/components/ui/button";

/** Runs only inside the authenticated, permission-checked page wrapper. */
export function RequireModuleData({ panel = false, children }: { panel?: boolean; children: ReactNode }) {
  const data = useContext(ModuleDataContext);
  const ready = data?.coverage === "full" || (panel && data?.coverage === "panel");
  const load = data?.ensureOperational;
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    setFailed(false);
    if (!load) { setFailed(true); return; }
    void load().then(ok => { if (!cancelled && !ok) setFailed(true); }, () => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [ready, load, attempt]);
  if (ready) return <>{children}</>;
  return <div role={failed ? "alert" : "status"} className="flex min-h-[180px] flex-col items-center justify-center gap-3 rounded-xl border border-border/50 bg-card/40 p-6 text-center text-sm text-muted-foreground">
    {failed ? <><StartupSettled outcome="blocked" /><p>No se pudo completar la carga de esta sección. Tus datos no se han modificado.</p><Button type="button" variant="outline" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Reintentar carga</Button></>
      : <p>Cargando los datos necesarios para esta sección…</p>}
  </div>;
}
