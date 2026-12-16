// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDb } from "./db";
import { createOperationDraft, currentDraftScope, draftKey, listDraftScopes, type DraftScope } from "./operation-drafts";
import { listRecovery, discardRecovery } from "./recovery-center";
import { emptyReceptionDraft, receptionJob, isReceptionDraft } from "./reception-recovery";
import { emptyWarrantyCapture, isWarrantyCapture, prepareWarrantySubmission } from "./warranty-recovery";
import { isNormalOrderCapture, isRapidExcelCapture, isImageOrderCapture } from "./order-recovery";
import { emptyQuickOrderDraft, quickOrderDraftKey, writeQuickOrderDraft } from "./quick-order-draft";
import { operationJournalKey } from "./operation-receipts";
import { NEXT_SESSION_KEY } from "./next-workspaces";
const backend="https://fixture.supabase.co", userId="user-a", id="11111111-1111-4111-8111-111111111111";
const ctx=()=>({userId,role:"admin" as const,db:emptyDb()});
const scope=(module:DraftScope["module"],operation="new"):DraftScope=>({backend,userId,slot:1,module,operation});
const normal={orderId:id,data:{customerId:"c1",lines:[{productId:"p1",quantity:3,condition:"nuevo" as const}]}};
const envelope=<T>(check:(v:unknown)=>v is T)=>(v:unknown):v is {orderId:string;data:T}=>!!v&&typeof v==="object"&&typeof (v as {orderId?:unknown}).orderId==="string"&&check((v as {data?:unknown}).data);
const save=<T>(s:DraftScope,validate:(v:unknown)=>v is T,data:T)=>{
  const engine=createOperationDraft({scope:s,validate});
  const result=engine.save(data,null);
  if(result.status!=="saved")throw Error("Fixture failed: "+result.status);
  return {engine,revision:result.snapshot.revision};
};
beforeEach(()=>{vi.stubEnv("VITE_SUPABASE_URL",backend);sessionStorage.setItem(NEXT_SESSION_KEY,"1");localStorage.clear();});
afterEach(()=>{vi.unstubAllEnvs();sessionStorage.clear();localStorage.clear();vi.restoreAllMocks();});
describe("Centro de recuperación local",()=>{
  it("enumera solo el usuario, proyecto y Next actuales sin leer datos ajenos",()=>{
    save(scope("order"),envelope(isNormalOrderCapture),normal);
    for(const changes of [{userId:"user-b"},{slot:2 as const},{backend:"https://other.supabase.co"}]){
      save({...scope("order"),...changes},envelope(isNormalOrderCapture),normal);
    }
    localStorage.setItem("nexora:recovery:v1:invalid:key","{}");
    const read=vi.spyOn(Storage.prototype,"getItem");
    const result=listRecovery(ctx());
    expect(result.error).toBe(false);
    expect(result.entries.map(e=>e.key)).toEqual([draftKey(scope("order"))]);
    expect(listDraftScopes(scope("order"))).toEqual([scope("order")]);
    expect(read.mock.calls.some(([key])=>key.includes("user-b")||key.includes("other.supabase")||key.includes(":2:"))).toBe(false);
    expect(listRecovery({...ctx(),role:undefined}).entries).toEqual([]);
  });
  it("lista las cinco modalidades y usa el enlace exacto de recepción",()=>{
    const r={...emptyReceptionDraft(undefined,"2026-12-16"),receptionId:id,jobs:[receptionJob({serial:"350000000000000",productId:"p1",condition:"nuevo"})]};
    save(scope("reception"),isReceptionDraft,r);
    save(scope("reception","id:"+id),isReceptionDraft,{...r,created:true});
    save(scope("order"),envelope(isNormalOrderCapture),normal);
    save(scope("quick-order"),envelope(isRapidExcelCapture),{orderId:id,data:{quick:{...emptyQuickOrderDraft(),customerId:"c1"},excel:{customerId:"c1",name:"pedido.xlsx",rows:[{row:2,reference:"P1",serial:"350000000000000"}]}}});
    save(scope("image-order"),envelope(isImageOrderCapture),{orderId:id,data:{customerId:"c1",rows:[],hint:"",expected:null,warnings:[],raw:"3 P1",hash:""}});
    const w=emptyWarrantyCapture();w.previa.single.imei="350000000000000";save(scope("warranty"),isWarrantyCapture,w);
    const list=listRecovery(ctx());
    expect(list.entries.map(e=>e.to)).toEqual(expect.arrayContaining(["/recepcion/nueva","/recepcion/nueva/"+id+"?recovery=existing","/pedidos/nuevo","/pedidos/rapido?excel=1","/pedidos/imagen","/garantias"]));
    expect(list.entries.find(e=>e.scope.module==="quick-order")?.title).toBe("Pedido desde Excel");
    expect(list.entries).toHaveLength(6);
  });
  it("descarta solo la revisión seleccionada sin alterar la base cargada",()=>{
    const {engine}=save(scope("order"),envelope(isNormalOrderCapture),normal);
    const state=ctx(),before=structuredClone(state.db),entry=listRecovery(state).entries[0];
    expect(discardRecovery(state,entry)).toBe("removed");
    expect(engine.read()).toEqual({status:"empty"});
    expect(state.db).toEqual(before);
  });
  it("no descarta cambios posteriores ni permite que un Next elimine capturas de otro",()=>{
    const {engine,revision}=save(scope("order"),envelope(isNormalOrderCapture),normal);
    const entry=listRecovery(ctx()).entries[0];
    expect(engine.save({...normal,data:{...normal.data,customerId:"c2"}},revision).status).toBe("saved");
    expect(discardRecovery(ctx(),entry)).toBe("changed");
    const updated=listRecovery(ctx()).entries[0];
    sessionStorage.setItem(NEXT_SESSION_KEY,"2");
    expect(discardRecovery(ctx(),updated)).toBe("changed");
    expect(engine.read().status).toBe("restored");
  });
  it("bloquea descartar si aparece un comprobante pendiente o ilegible",()=>{
    save(scope("order"),envelope(isNormalOrderCapture),normal);
    const entry=listRecovery(ctx()).entries[0];
    const key=operationJournalKey(userId,backend,"1");
    localStorage.setItem(key,JSON.stringify({version:1,operationId:id,createdAt:1,status:"confirmed"}));
    expect(listRecovery(ctx()).receiptBlocked).toBe(true);
    expect(discardRecovery(ctx(),entry)).toBe("blocked");
    localStorage.setItem(key,"{");
    expect(discardRecovery(ctx(),entry)).toBe("blocked");
  });
  it("conserva garantías inciertas, datos corruptos y formatos anteriores",()=>{
    const w=emptyWarrantyCapture();w.pending=prepareWarrantySubmission("imei","single",[{imei:"350000000000000",reason:"Falla"}]);
    save(scope("warranty"),isWarrantyCapture,w);
    localStorage.setItem(draftKey(scope("order")),"{");
    writeQuickOrderDraft(quickOrderDraftKey(userId,1),{...emptyQuickOrderDraft(),customerId:"c1"});
    const list=listRecovery(ctx());
    expect(list.entries.map(e=>e.state)).toEqual(expect.arrayContaining(["review","unreadable","legacy"]));
    for(const entry of list.entries)expect(discardRecovery(ctx(),entry)).toBe("blocked");
    expect(localStorage.getItem(draftKey(scope("order")))).toBe("{");
  });
  it("no muestra un formulario vacío y falla cerrado sin espacio Next",()=>{
    save(scope("warranty"),isWarrantyCapture,emptyWarrantyCapture());
    expect(listRecovery(ctx()).entries).toEqual([]);
    sessionStorage.removeItem(NEXT_SESSION_KEY);
    expect(currentDraftScope(userId,"order","new")).toBeNull();
    expect(listRecovery(ctx())).toMatchObject({entries:[],error:true,receiptBlocked:true});
  });
});

describe("Fase 2.6 · seguridad de recuperación",()=>{
  it("rechaza el descarte de una captura seleccionada antes de cambiar de usuario, permisos o proyecto",()=>{
    const {engine}=save(scope("order"),envelope(isNormalOrderCapture),normal);
    const entry=listRecovery(ctx()).entries[0];
    expect(discardRecovery({...ctx(),userId:"user-b"},entry)).toBe("changed");
    expect(discardRecovery({...ctx(),role:undefined},entry)).toBe("changed");
    vi.stubEnv("VITE_SUPABASE_URL","https://other.supabase.co");
    expect(discardRecovery(ctx(),entry)).toBe("changed");
    expect(engine.read()).toMatchObject({status:"restored",snapshot:{payload:normal}});
  });
  it("conserva el borrador si se bloquea el almacenamiento justo antes del descarte",()=>{
    const {engine}=save(scope("order"),envelope(isNormalOrderCapture),normal);
    const entry=listRecovery(ctx()).entries[0];
    const local={
      get length(){return localStorage.length;},
      key:(i:number)=>localStorage.key(i),
      getItem:(k:string)=>localStorage.getItem(k),
      setItem:(k:string,v:string)=>localStorage.setItem(k,v),
      removeItem:()=>{throw new DOMException("Blocked","SecurityError");}
    };
    expect(discardRecovery(ctx(),entry,local)).toBe("unavailable");
    expect(engine.read()).toMatchObject({status:"restored",snapshot:{payload:normal}});
  });
  it("no consulta la red al listar, recuperar el enlace o descartar una copia local",()=>{
    const {engine}=save(scope("order"),envelope(isNormalOrderCapture),normal);
    const fetchSpy=vi.fn(()=>Promise.reject(new Error("Unexpected network request")));
    vi.stubGlobal("fetch",fetchSpy);
    try{
      const entry=listRecovery(ctx()).entries[0];
      expect(entry.to).toBe("/pedidos/nuevo");
      expect(discardRecovery(ctx(),entry)).toBe("removed");
      expect(engine.read().status).toBe("empty");
      expect(fetchSpy).not.toHaveBeenCalled();
    }finally{vi.unstubAllGlobals();}
  });
});
