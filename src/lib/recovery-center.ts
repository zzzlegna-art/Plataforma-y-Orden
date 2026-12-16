import { createOperationDraft, currentDraftScope, draftKey, listDraftScopes, type DraftScope, type DraftStorage } from "./operation-drafts";
import { isReceptionDraft, receptionHeaderChanged } from "./reception-recovery";
import { isNormalOrderCapture, isRapidExcelCapture, isImageOrderCapture } from "./order-recovery";
import { isWarrantyCapture, type SerialCapture } from "./warranty-recovery";
import { quickOrderDraftKey, readQuickOrderDraft } from "./quick-order-draft";
import { operationJournalKey, readOperationReceipt } from "./operation-receipts";
import { can, type Permission } from "./permissions";
import type { Db, Role } from "./types";

type StorageView = DraftStorage & Pick<Storage,"length"|"key">;
type Context = {userId:string;role:Role|undefined;db:Db};
export type RecoveryEntry = {
  key:string; scope:DraftScope; title:string; detail:string; to:string|null;
  updatedAt:number|null; revision:string|null; locked:boolean; reason?:string;
  state:"draft"|"review"|"unreadable"|"legacy";
};
const allowed=(scope:DraftScope,role:Role|undefined)=>{
  const permission:Permission=scope.module==="reception"?"receptions.manage":scope.module==="warranty"||scope.module==="warranty-batch"?"warranties.manage":"orders.manage";
  return can(role,permission);
};
const envelope=<T>(validate:(v:unknown)=>v is T)=>(v:unknown):v is {orderId:string;data:T}=>{
  if(!v||typeof v!=="object")return false;
  const r=v as {orderId?:unknown;data?:unknown};
  return typeof r.orderId==="string"&&/^[0-9a-f-]{36}$/i.test(r.orderId)&&validate(r.data);
};
const titles:Record<DraftScope["module"],string>={reception:"Recepción",order:"Pedido normal","quick-order":"Pedido rápido","excel-order":"Pedido desde Excel","image-order":"Pedido desde imagen",warranty:"Garantías","warranty-batch":"Garantías por lote"};
const plural=(n:number,s:string,p:string)=>n+" "+(n===1?s:p);
const serialCount=(g:SerialCapture)=>g.lot.length+Number(Boolean(g.unitId||g.noSerial))+Number(Boolean(g.noSerialLot?.referencia||g.noSerialLot?.motivo));
const base=(scope:DraftScope):RecoveryEntry=>({key:draftKey(scope),scope,title:titles[scope.module],detail:"",to:null,updatedAt:null,revision:null,locked:false,state:"draft"});
const unreadable=(scope:DraftScope,reason="No se pudo leer la captura. Conserva los datos locales.") : RecoveryEntry=>({...base(scope),detail:reason,state:"unreadable",locked:true});
const describe=(scope:DraftScope,db:Db,storage:StorageView,session:DraftStorage):RecoveryEntry|null=>{
  const entry=base(scope);
  const customer=(id:string)=>db.customers.find(c=>c.id===id)?.name??(id?"Cliente seleccionado":"Sin cliente");
  const from=<T>(validate:(v:unknown)=>v is T)=>createOperationDraft({scope,validate,storage}).read();
  if(scope.module==="reception"){
    if(scope.operation!=="new"&&!/^id:[0-9a-f-]{36}$/i.test(scope.operation))return unreadable(scope,"Identificador de recepción no reconocido.");
    const r=from(isReceptionDraft);if(r.status==="empty")return null;if(r.status!=="restored")return unreadable(scope);
    const d=r.snapshot.payload;
    if(scope.operation.startsWith("id:")&&d.receptionId!==scope.operation.slice(3))return unreadable(scope,"La identidad de la recepción no coincide.");
    // A new capture always opens /nueva, even if a server ID has since been assigned.
    // An explicit journal selector prevents a matching new journal from shadowing an id: journal.
    const to=scope.operation==="new"?"/recepcion/nueva":"/recepcion/nueva/"+encodeURIComponent(scope.operation.slice(3))+"?recovery=existing";
    const saved=db.receptions.find(x=>x.id===d.receptionId);
    const count=d.jobs.reduce((n,j)=>n+j.itemIds.length,0);
    const storedRows=saved?db.receptionItems.filter(i=>i.receptionId===saved.id).length:0;
    if(!count&&!storedRows&&!d.receptionId&&!d.header.supplierId&&!d.header.reference&&!d.header.notes&&!d.productId&&!receptionHeaderChanged(d))return null;
    return {...entry,revision:r.snapshot.revision,updatedAt:r.snapshot.updatedAt,to,
      detail:[saved?.code??d.header.reference??"",plural(count,"lectura pendiente","lecturas pendientes"),storedRows?plural(storedRows,"equipo registrado","equipos registrados"):""].filter(Boolean).join(" · "),
      state:saved&&saved.status!=="captura"?"review":"draft"};
  }
  if(scope.operation!=="new")return unreadable(scope,"Operación local no reconocida.");
  if(scope.module==="order"||scope.module==="image-order"||scope.module==="quick-order"){
    const describeOrder=<T>(validate:(v:unknown)=>v is T,details:(d:T)=>{meaningful:boolean;detail:string;to:string;title?:string;legacy:boolean}):RecoveryEntry|null=>{
      const r=from(envelope(validate));if(r.status==="empty")return null;if(r.status!=="restored")return unreadable(scope);
      const d=r.snapshot.payload,meta=details(d.data),existing=db.orders.find(o=>o.id===d.orderId);
      if(!meta.meaningful&&!existing&&!meta.legacy)return null;
      return {...entry,title:meta.title??entry.title,detail:existing?meta.detail+" · Pedido "+existing.code:meta.detail,to:meta.to,
        updatedAt:r.snapshot.updatedAt,revision:r.snapshot.revision,state:existing?"review":"draft",locked:meta.legacy,
        reason:meta.legacy?"Continúa la captura para migrar la copia anterior antes de descartarla.":undefined};
    };
    if(scope.module==="order")return describeOrder(isNormalOrderCapture,d=>({meaningful:!!d.customerId||d.lines.length>0,detail:customer(d.customerId)+" · "+plural(d.lines.length,"referencia","referencias")+" · "+plural(d.lines.reduce((n,r)=>n+r.quantity,0),"unidad","unidades"),to:"/pedidos/nuevo",legacy:false}));
    if(scope.module==="image-order")return describeOrder(isImageOrderCapture,d=>({meaningful:!!(d.customerId||d.raw||d.rows.length),detail:customer(d.customerId)+" · "+plural(d.rows.length,"línea","líneas"),to:"/pedidos/imagen",legacy:session.getItem("nx-image-order-v1:"+scope.userId)!==null}));
    return describeOrder(isRapidExcelCapture,d=>({meaningful:!!(d.quick.customerId||d.quick.serials.length||d.quick.pendingSerial||d.excel.name||d.excel.rows.length),title:d.excel.name?"Pedido desde Excel":"Pedido rápido",detail:customer(d.quick.customerId)+" · "+plural(d.quick.serials.length+Number(Boolean(d.quick.pendingSerial)),"serial","seriales")+(d.excel.name?" · "+plural(d.excel.rows.length,"fila Excel","filas Excel"):""),to:d.excel.name?"/pedidos/rapido?excel=1":"/pedidos/rapido",legacy:storage.getItem(quickOrderDraftKey(scope.userId,scope.slot))!==null}));
  }
  if(scope.module==="warranty"){
    const r=from(isWarrantyCapture);if(r.status==="empty")return null;if(r.status!=="restored")return unreadable(scope);
    const d=r.snapshot.payload;
    const count=serialCount(d.imei)+serialCount(d.falla)+d.previa.lot.length+Number(Boolean(d.previa.single.imei||d.previa.single.motivo||d.previa.single.referencia))+Number(Boolean(d.previa.row.imei||d.previa.row.motivo||d.previa.row.referencia));
    const meaningful=count||d.pending||d.imei.reason||d.falla.reason||d.previa.single.cliente||d.previa.row.cliente||d.imei.noSerialLot?.cliente;
    if(!meaningful)return null;
    return {...entry,detail:plural(count,"equipo en captura","equipos en captura")+(d.pending?" · "+plural(d.pending.rows.length,"envío por revisar","envíos por revisar"):""),to:"/garantias",revision:r.snapshot.revision,updatedAt:r.snapshot.updatedAt,state:d.pending?"review":"draft",locked:!!d.pending,reason:d.pending?"Resuelve el envío pendiente desde Garantías.":undefined};
  }
  return unreadable(scope,"Formato aún no compatible. La copia permanece intacta.");
};
export type RecoveryList={entries:RecoveryEntry[];error:boolean;scope:DraftScope|null;receiptBlocked:boolean};
/** No network IO. Only current-user/current-workspace storage plus the already loaded DB. */
export const listRecovery=(ctx:Context,storage?:StorageView,session?:DraftStorage):RecoveryList=>{
  const scope=currentDraftScope(ctx.userId,"order","new");
  if(!scope)return {entries:[],error:true,scope:null,receiptBlocked:true};
  try{
    const local=storage??window.localStorage,tab=session??window.sessionStorage;
    let receiptBlocked=false;
    try{receiptBlocked=Boolean(readOperationReceipt(local,operationJournalKey(scope.userId,scope.backend,String(scope.slot))));}catch{receiptBlocked=true;}
    const scopes=listDraftScopes(scope,local).filter(s=>allowed(s,ctx.role));
    const entries=scopes.map(s=>describe(s,ctx.db,local,tab)).filter((e):e is RecoveryEntry=>e!==null);
    // Older formats are read-only here; migration remains the corresponding editor's job.
    for(const module of ["quick-order","image-order"] as const){
      const legacyScope={...scope,module};
      if(!allowed(legacyScope,ctx.role)||scopes.some(s=>s.module===module&&s.operation==="new"))continue;
      const raw=module==="quick-order"?local.getItem(quickOrderDraftKey(scope.userId,scope.slot)):tab.getItem("nx-image-order-v1:"+scope.userId);
      if(raw===null)continue;
      const valid=module==="quick-order"?readQuickOrderDraft(quickOrderDraftKey(scope.userId,scope.slot),local).status==="restored":(()=>{try{return isImageOrderCapture(JSON.parse(raw));}catch{return false;}})();
      entries.push(valid?{...base(legacyScope),state:"legacy",detail:"Captura anterior al nuevo sistema de recuperación.",to:module==="quick-order"?"/pedidos/rapido":"/pedidos/imagen",locked:true,reason:"Continúa la captura para migrarla."}:unreadable(legacyScope));
    }
    return {entries:entries.sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0)||a.key.localeCompare(b.key)),error:false,scope,receiptBlocked};
  }catch{return {entries:[],error:true,scope,receiptBlocked:true};}
};
/** Re-read, re-authorize and compare revision at the point of explicit discard. */
export const discardRecovery=(ctx:Context,entry:RecoveryEntry,storage?:StorageView,session?:DraftStorage):"removed"|"blocked"|"changed"|"unavailable"=>{
  const list=listRecovery(ctx,storage,session);
  if(list.error||list.receiptBlocked)return "blocked";
  const latest=list.entries.find(e=>e.key===entry.key);
  if(!latest||latest.revision!==entry.revision)return "changed";
  if(latest.locked||!latest.revision||!allowed(latest.scope,ctx.role))return "blocked";
  // The latest listing validated the module payload. The exact revision is checked again by the engine.
  const result=createOperationDraft<unknown>({scope:latest.scope,validate:(_):_ is unknown=>true,storage}).discard(latest.revision);
  return result==="removed"?"removed":result==="conflict"||result==="empty"?"changed":"unavailable";
};
