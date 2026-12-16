// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOrderCapture } from "@/hooks/use-order-capture";
import { NEXT_SESSION_KEY } from "@/lib/next-workspaces";
import { isNormalOrderCapture, isImageOrderCapture, isRapidExcelCapture, type NormalOrderCapture, type ImageOrderCapture, type RapidExcelCapture } from "@/lib/order-recovery";
import { emptyQuickOrderDraft } from "@/lib/quick-order-draft";
import { createId, emptyDb, cloneDb } from "@/lib/db";
import { createOrder } from "@/lib/actions/orders";
import { crearPedidoRapidoPorSeriales } from "@/lib/actions/orders-quick";
import { createIntelligentExcelOrder } from "@/lib/actions/orders-excel";
import { luhnValido } from "@/lib/imei";
import type { Actor } from "@/lib/types";
const normal = ():NormalOrderCapture => ({customerId:"buyer",lines:[{productId:"phone",quantity:4,condition:"nuevo",color:"Negro"}]});
const empty = ():NormalOrderCapture => ({customerId:"",lines:[]});
const image = ():ImageOrderCapture => ({customerId:"buyer",rows:[{source:"test",reference:"PHONE",productId:"phone",quantity:4,condition:"nuevo",color:"Negro",colorHint:""}],hint:"",raw:"4 PHONE",hash:"fixture",expected:4,warnings:[]});
const imei=(base:string)=>Array.from({length:10},(_,d)=>base+d).find(luhnValido)!;
const first=imei("12345678901234"),second=imei("12345678901235");
const rows=[{row:2,serial:first,reference:"PHONE",condition:"nuevo" as const,color:"Negro"},{row:3,serial:second,reference:"PHONE",condition:"nuevo" as const,color:"Negro"}];
const rapid = ():RapidExcelCapture => ({quick:{version:1,customerId:"buyer",serials:[]},excel:{customerId:"buyer",name:"pedido.xlsx",rows}});
const actor:Actor={id:"user",email:"fixture@example.test",fullName:"Fixture",role:"admin"};
const fixture=()=>{const db=emptyDb();db.customers.push({id:"buyer",name:"Test",isActive:true,categoriaMayorista:"celulares",createdAt:"2026-01-01"});db.products.push({id:"phone",name:"PHONE",sku:"PHONE",categoria:"celular",isActive:true,minStock:0,createdAt:"2026-01-01",updatedAt:"2026-01-01",colorVariants:[{color:"Negro"}]});db.units.push({id:"unit",serial:first,productId:"phone",condition:"nuevo",color:"Negro",status:"en_bodega",receivedAt:"2026-01-01",createdBy:actor.id});return db;};
beforeEach(()=>{vi.stubEnv("VITE_SUPABASE_URL","https://fixture.supabase.co");sessionStorage.setItem(NEXT_SESSION_KEY,"1");localStorage.clear();});
afterEach(()=>{cleanup();vi.unstubAllEnvs();sessionStorage.clear();localStorage.clear();vi.restoreAllMocks();});
describe("pedidos recuperables",()=>{
  it("restaura cliente, referencia, cantidad, color e identidad después de cerrar",()=>{
    const open=()=>renderHook(()=>useOrderCapture(actor.id,"order",empty,isNormalOrderCapture));
    const first=open();
    act(()=>{expect(first.result.current.write(normal())).toBe(true);});
    const id=first.result.current.orderId;
    first.unmount();
    const second=open();
    expect(second.result.current.status).toBe("restored");
    expect(second.result.current.orderId).toBe(id);
    expect(second.result.current.data).toEqual(normal());
    act(()=>{const submitted=second.result.current.prepare(normal());expect(submitted?.orderId).toBe(id);});
  });
  it("mantiene una captura más reciente ante una confirmación tardía",()=>{
    const h=renderHook(()=>useOrderCapture(actor.id,"order",empty,isNormalOrderCapture));
    let old="";
    act(()=>{old=h.result.current.prepare(normal())!.revision;});
    act(()=>{h.result.current.write({...normal(),lines:[{...normal().lines[0],quantity:5}]});});
    act(()=>{expect(h.result.current.clear(old,true)).toBe(false);});
    expect(h.result.current.data.lines[0].quantity).toBe(5);
  });
  it("no mezcla el pedido normal, imagen y Excel ni reabre la confirmación física",()=>{
    const a=renderHook(()=>useOrderCapture(actor.id,"order",empty,isNormalOrderCapture));
    const b=renderHook(()=>useOrderCapture(actor.id,"image-order",image,isImageOrderCapture));
    const c=renderHook(()=>useOrderCapture(actor.id,"quick-order",rapid,isRapidExcelCapture));
    act(()=>{a.result.current.write(normal());b.result.current.write(image());c.result.current.write(rapid());});
    expect(new Set([a.result.current.orderId,b.result.current.orderId,c.result.current.orderId]).size).toBe(3);
    c.unmount();
    const reopened=renderHook(()=>useOrderCapture(actor.id,"quick-order",()=>({quick:emptyQuickOrderDraft(),excel:{customerId:"",name:"",rows:[]}}),isRapidExcelCapture));
    expect(reopened.result.current.data.excel.rows).toEqual(rows);
    expect(reopened.result.current.data.excel).not.toHaveProperty("physicalConfirmed");
  });
  it("bloquea duplicados del mismo ID en pedido normal, incluso sin existencias",()=>{
    const db=fixture(),id=createId(),input={customerId:"buyer",lineas:normal().lines,recoveryOrderId:id};
    db.units=[];
    expect(createOrder(db,actor,input).id).toBe(id);
    const saved=cloneDb(db);
    expect(()=>createOrder(db,actor,input)).toThrow();
    expect(db).toEqual(saved);
  });
  it("bloquea el reenvío del pedido rápido con su ID original",()=>{
    const db=fixture(),id=createId(),input={customerId:"buyer",serials:[{serial:first,color:"Negro"}],recoveryOrderId:id};
    expect(crearPedidoRapidoPorSeriales(db,actor,input).id).toBe(id);
    const saved=cloneDb(db);
    expect(()=>crearPedidoRapidoPorSeriales(db,actor,input)).toThrow();
    expect(db).toEqual(saved);
  });
  it("bloquea el reenvío Excel antes de crear otra recepción",()=>{
    const db=fixture(),id=createId(),input={customerId:"buyer",rows,newSerials:[second],physicalConfirmed:true,recoveryOrderId:id};
    expect(createIntelligentExcelOrder(db,actor,input).id).toBe(id);
    const saved=cloneDb(db);
    expect(()=>createIntelligentExcelOrder(db,actor,input)).toThrow();
    expect(db).toEqual(saved);
  });
  it("no confirma cuando el almacenamiento falla",()=>{
    const h=renderHook(()=>useOrderCapture(actor.id,"order",empty,isNormalOrderCapture));
    act(()=>{h.result.current.write(normal());});
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new DOMException("quota","QuotaExceededError");});
    act(()=>{expect(h.result.current.prepare(normal())).toBeNull();});
    expect(h.result.current.status).toBe("unavailable");
    expect(h.result.current.data).toEqual(normal());
  });
});
