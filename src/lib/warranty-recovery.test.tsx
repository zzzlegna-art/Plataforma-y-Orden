// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWarrantyCapture } from "@/hooks/use-warranty-capture";
import { NEXT_SESSION_KEY } from "./next-workspaces";
import { applyWarrantySubmission, emptyWarrantyCapture, finishWarrantySubmission, isWarrantyCapture, prepareWarrantySubmission, type WarrantyCapture } from "./warranty-recovery";
import { cloneDb, emptyDb } from "./db";
import { garantiaSinImeiPendiente } from "./warranty-pending-imei";
import type { Actor } from "./types";
const actor:Actor={id:"fixture",email:"fixture@example.test",fullName:"Prueba",role:"admin"};
const now="2026-01-01T09:00:00Z",serial="490154203237518",temporary="000000001234567",previous="356938035643809",fault="350000000000000";
const fixture=()=>{
  const db=emptyDb();
  db.products.push({id:"phone",sku:"PHONE",name:"iPhone 13 128 GB",categoria:"celular",isActive:true,minStock:0,createdAt:now,updatedAt:now});
  db.customers.push({id:"customer",name:"Cliente",isActive:true,createdAt:now});
  db.units.push({id:"sold",productId:"phone",serial,condition:"nuevo",status:"vendido",receivedAt:now,createdBy:actor.id},
    {id:"fault",productId:"phone",serial:fault,condition:"nuevo",status:"en_bodega",receivedAt:now,createdBy:actor.id});
  return db;
};
const filled=():WarrantyCapture=>{
  const d=emptyWarrantyCapture();
  d.mode="imei";
  d.imei.formMode="lote";
  d.imei.lot=[{imei:serial,producto:"iPhone",cliente:"Cliente",folio:"PED-1",obs:"Batería"},
    {imei:temporary,producto:"iPhone 13 128 GB",cliente:"Cliente",folio:"IMEI pendiente",obs:"Apagado",sinImei:true},
    {imei:"NOT-FOUND",producto:"Otro",cliente:"Cliente",folio:"—",obs:"Falla"}];
  d.imei.observations={[serial]:"Pantalla"};
  d.imei.noSerial={codigoTemporal:"000000009999999",cliente:"Otro",referencia:"iPhone 13 128 GB",motivo:"No enciende"};
  d.falla.unitId="fault";d.falla.reason="Falla de inventario";
  d.previa.type="celular";d.previa.lotType="celular";
  d.previa.row={imei:"12345",referencia:"iPhone 13 128 GB",cliente:"Cliente",fecha:"2025-01-01",motivo:"Pendiente"};
  d.previa.lot=[{imei:previous,referencia:"iPhone 13 128 GB",cliente:"Cliente",fecha:"2025-01-01",motivo:"Falla previa"}];
  return d;
};
beforeEach(()=>{vi.stubEnv("VITE_SUPABASE_URL","https://fixture.supabase.co");sessionStorage.setItem(NEXT_SESSION_KEY,"1");localStorage.clear();});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllEnvs();sessionStorage.clear();localStorage.clear();});
describe("recuperación de garantías",()=>{
  it("restaura los tres modos, observaciones y el código temporal exacto sin consultar el servidor",()=>{
    const h=renderHook(()=>useWarrantyCapture(actor.id));
    act(()=>{expect(h.result.current.write(filled())).toBe(true);});
    h.unmount();
    const reopened=renderHook(()=>useWarrantyCapture(actor.id));
    expect(reopened.result.current.status).toBe("restored");
    expect(reopened.result.current.data).toEqual(filled());
    act(()=>{reopened.result.current.patch(d=>({...d,mode:"previa"}));});
    expect(reopened.result.current.data.imei).toEqual(filled().imei);
    sessionStorage.setItem(NEXT_SESSION_KEY,"2");
    const otherNext=renderHook(()=>useWarrantyCapture(actor.id));
    expect(otherNext.result.current.data).toEqual(emptyWarrantyCapture());
    sessionStorage.setItem(NEXT_SESSION_KEY,"1");
    const otherUser=renderHook(()=>useWarrantyCapture("otro"));
    expect(otherUser.result.current.data).toEqual(emptyWarrantyCapture());
  });
  it("conserva el identificador de una recepción incierta y bloquea cambios hasta revisar",()=>{
    const h=renderHook(()=>useWarrantyCapture(actor.id));
    const pending=prepareWarrantySubmission("imei","single",[{imei:serial,reason:"Pantalla"}],true);
    act(()=>{expect(h.result.current.write({...filled(),pending})).toBe(true);});
    act(()=>{expect(h.result.current.patch(d=>({...d,mode:"falla"}))).toBe(false);});
    h.unmount();
    const reopened=renderHook(()=>useWarrantyCapture(actor.id));
    expect(reopened.result.current.data.pending).toEqual(pending);
    expect(reopened.result.current.data.pending).not.toHaveProperty("file");
  });
  it("recibe un lote mixto, recupera los expedientes confirmados y conserva solo la fila fallida",()=>{
    const db=fixture(),d=filled();
    const sub=prepareWarrantySubmission("imei","lot",d.imei.lot.map(r=>({imei:r.imei,reason:d.imei.observations[r.imei]??r.obs,noSerial:r.sinImei,reference:r.producto,customer:r.cliente})));
    d.pending=sub;
    const first=applyWarrantySubmission(db,actor,sub);
    expect(first.results.map(r=>r.ok)).toEqual([true,true,false]);
    expect(db.warranties).toHaveLength(2);
    expect(garantiaSinImeiPendiente(db.warranties.find(w=>w.id===sub.rows[1].id)!)).toBe(true);
    expect(db.movements).toHaveLength(1);
    expect(db.units).toHaveLength(2);
    const saved=cloneDb(db);
    const recovered=applyWarrantySubmission(db,actor,sub);
    expect(recovered.newIds).toEqual([]);
    expect(recovered.recoveredIds).toEqual(sub.rows.slice(0,2).map(r=>r.id));
    expect(db).toEqual(saved);
    const next=finishWarrantySubmission(d,sub,recovered.results);
    expect(next.pending).toBeNull();
    expect(next.imei.lot.map(r=>r.imei)).toEqual(["NOT-FOUND"]);
    expect(next.imei.observations).toEqual({});
    expect(next.imei.noSerial).toEqual(d.imei.noSerial);
    expect(next.previa).toEqual(d.previa);
    expect(next.falla).toEqual(d.falla);
  });
  it("no vuelve a crear un expediente ya cerrado ni cambia su historial",()=>{
    const db=fixture(),sub=prepareWarrantySubmission("previa","single",[{imei:previous,reason:"Falla",reference:"iPhone 13 128 GB",customer:"Cliente",date:"2025-01-01"}]);
    const first=applyWarrantySubmission(db,actor,sub);
    expect(first.newIds).toEqual([sub.rows[0].id]);
    db.warranties[0].status="entregado";
    const saved=cloneDb(db);
    expect(applyWarrantySubmission(db,actor,sub).recoveredIds).toEqual([sub.rows[0].id]);
    expect(db).toEqual(saved);
    expect(()=>applyWarrantySubmission(db,{...actor,id:"otro"},sub)).toThrow();
    expect(db).toEqual(saved);
  });
  it("recupera falla de inventario y convierte garantías previas por IMEI sin duplicados",()=>{
    const db=fixture();
    const f=prepareWarrantySubmission("falla","single",[{imei:fault,reason:"Falla de inventario"}]);
    expect(applyWarrantySubmission(db,actor,f).newIds).toEqual([f.rows[0].id]);
    const d=filled();d.previa.lot=[{imei:serial,referencia:"iPhone 13 128 GB",cliente:"Cliente",fecha:"2025-01-01",motivo:"Falla"}];
    const prev=prepareWarrantySubmission("previa","lot",[{imei:serial,reason:"Falla",customer:"Cliente",reference:"iPhone 13 128 GB",date:"2025-01-01"}]);
    const result=applyWarrantySubmission(db,actor,prev);
    const review=finishWarrantySubmission(d,prev,result.results);
    expect(review.previa.convert).toEqual([serial]);
    const convert=prepareWarrantySubmission("convert","lot",[{imei:serial,reason:"Falla",customer:"Cliente",reference:"iPhone 13 128 GB",date:"2025-01-01"}]);
    expect(applyWarrantySubmission(db,actor,convert).newIds).toEqual([convert.rows[0].id]);
    const saved=cloneDb(db);
    expect(applyWarrantySubmission(db,actor,f).recoveredIds).toEqual([f.rows[0].id]);
    expect(applyWarrantySubmission(db,actor,convert).recoveredIds).toEqual([convert.rows[0].id]);
    expect(db).toEqual(saved);
  });
  it("conserva la revisión anterior ante falta de espacio y no permite iniciar una recepción sin guardarla",()=>{
    const h=renderHook(()=>useWarrantyCapture(actor.id));
    act(()=>{expect(h.result.current.write(filled())).toBe(true);});
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError");});
    act(()=>{expect(h.result.current.write({...filled(),pending:prepareWarrantySubmission("imei","single",[{imei:serial,reason:"Falla"}])})).toBe(false);});
    expect(h.result.current.status).toBe("unavailable");
    expect(h.result.current.data).toEqual(filled());
  });
  it("valida duplicados y conserva una captura grande de 76 equipos",()=>{
    const d=emptyWarrantyCapture();
    d.imei.lot=Array.from({length:76},(_,i)=>({imei:String(350000000000000+i),producto:"iPhone",folio:"—",cliente:"Cliente",obs:"Pantalla"}));
    const h=renderHook(()=>useWarrantyCapture(actor.id));
    act(()=>{expect(h.result.current.write(d)).toBe(true);});
    expect(isWarrantyCapture({...d,imei:{...d.imei,lot:[...d.imei.lot,d.imei.lot[0]]}})).toBe(false);
    h.unmount();
    const reopened=renderHook(()=>useWarrantyCapture(actor.id));
    expect(reopened.result.current.data.imei.lot).toHaveLength(76);
  });
});
