/** Local, passive synchronization diagnostics. Never controls retries or writes. */
export type SyncResult = "success" | "error" | "cancelled" | "offline" | "deferred";
export type SyncKind = "inventory" | "save" | "receipt";
export type RealtimeState = "unknown" | "connecting" | "connected" | "degraded" | "closed";
type SyncCounters = { successes: number; errors: number; cancellations: number; offline: number; deferred: number; lastSuccessAt: number | null; lastDurationMs: number | null };
const emptyCounters = (): SyncCounters => ({successes:0, errors:0, cancellations:0, offline:0, deferred:0, lastSuccessAt:null,lastDurationMs:null});
const increment = (n: number) => Math.min(Number.MAX_SAFE_INTEGER,n+1);
const safeNow = (clock: () => number): number | null => {
  try { const n=clock(); return Number.isFinite(n) && n>=0 ? n : null; } catch { return null; }
};
export function createSyncMonitor(clock: () => number = Date.now, monotonic: () => number = () => performance.now()) {
  let generation=0;
  let online: boolean | null=null;
  let losses=0, recoveries=0;
  let connectionChangedAt: number | null=null;
  let realtime: RealtimeState="unknown";
  let realtimeChangedAt: number | null=null;
  let realtimeFailures=0;
  let pending: boolean | null=null;
  let pendingSince: number | null=null;
  let receiptPending: boolean | null=null;
  let saving=0, syncing=0;
  let counters: Record<SyncKind,SyncCounters>={inventory:emptyCounters(),save:emptyCounters(),receipt:emptyCounters()};
  const connection=(value: boolean) => {
    if (online===value) return;
    if (online===true && !value) losses=increment(losses);
    if (online===false && value) recoveries=increment(recoveries);
    online=value; connectionChangedAt=safeNow(clock);
  };
  const channel=(value: RealtimeState) => {
    if (realtime===value) return;
    if(value==="degraded") realtimeFailures=increment(realtimeFailures);
    realtime=value; realtimeChangedAt=safeNow(clock);
  };
  const setPending=(value: boolean) => {
    if(pending===value) return;
    pending=value; pendingSince=value?safeNow(clock):null;
  };
  const setReceipt=(value: boolean | null) => { receiptPending=value; };
  const begin=(kind: SyncKind) => {
    const g=generation, started=safeNow(monotonic);
    if(kind==="inventory") syncing++;
    if(kind==="save") saving++;
    let done=false;
    return (result:SyncResult):boolean=>{
      if(done || g!==generation) return false;
      done=true;
      if(kind==="inventory") syncing=Math.max(0,syncing-1);
      if(kind==="save") saving=Math.max(0,saving-1);
      const c=counters[kind], ended=safeNow(monotonic);
      c.lastDurationMs=started!==null && ended!==null && ended>=started ? Math.round(ended-started) : null;
      if(result==="success"){c.successes=increment(c.successes);c.lastSuccessAt=safeNow(clock);}
      else if(result==="error") c.errors=increment(c.errors);
      else if(result==="cancelled") c.cancellations=increment(c.cancellations);
      else if(result==="offline") c.offline=increment(c.offline);
      else c.deferred=increment(c.deferred);
      return true;
    };
  };
  const reset=()=>{
    generation++; online=null; losses=0; recoveries=0; connectionChangedAt=null;
    realtime="unknown"; realtimeChangedAt=null; realtimeFailures=0;
    pending=null; pendingSince=null; receiptPending=null; saving=0; syncing=0;
    counters={inventory:emptyCounters(),save:emptyCounters(),receipt:emptyCounters()};
  };
  const summary=()=>({online,losses,recoveries,connectionChangedAt,realtime,realtimeChangedAt,realtimeFailures,pending,pendingSince,receiptPending,saving,syncing,
    inventory:{...counters.inventory},save:{...counters.save},receipt:{...counters.receipt}});
  return {connection,channel,setPending,setReceipt,begin,reset,summary};
}
