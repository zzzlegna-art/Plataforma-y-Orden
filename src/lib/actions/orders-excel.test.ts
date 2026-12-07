import {describe,expect,it} from "vitest";
import {emptyDb,cloneDb} from "../db";
import {luhnValido} from "../imei";
import type {Actor} from "../types";
import {createIntelligentExcelOrder,validateNewExcelUnit} from "./orders-excel";
const actor:Actor={id:"tester",email:"tester@example.test",fullName:"Tester",role:"admin"};
const imei=(base:string)=>Array.from({length:10},(_,digit)=>base+digit).find(luhnValido)!;
const first=imei("12345678901234"),second=imei("12345678901235");
const fixture=()=>{const db=emptyDb();db.customers.push({id:"client",name:"Test",isActive:true,categoriaMayorista:"celulares",createdAt:"2026-01-01"});db.products.push({id:"phone",name:"Modelo de prueba",sku:"TEST-PHONE",categoria:"celular",isActive:true,minStock:0,createdAt:"2026-01-01",updatedAt:"2026-01-01",colorVariants:[{color:"Negro"}]});db.units.push({id:"old",serial:first,productId:"phone",condition:"nuevo",color:"Negro",status:"en_bodega",receivedAt:"2026-01-01",createdBy:actor.id});return db;};
const rows=[{row:2,serial:first,reference:"TEST-PHONE",condition:"nuevo" as const,color:"Negro"},{row:3,serial:second,reference:"TEST-PHONE",condition:"seminuevo" as const,color:"Negro"}];
describe("recepción inteligente por Excel",()=>{
 it("crea recepción, movimiento y pedido preparado con ambos IMEI",()=>{const db=fixture();const order=createIntelligentExcelOrder(db,actor,{customerId:"client",rows,newSerials:[second],physicalConfirmed:true});expect(order.status).toBe("preparado");expect(db.receptions[0]).toMatchObject({status:"confirmada",reference:order.code});expect(db.units).toHaveLength(2);expect(db.orderItemUnits).toHaveLength(2);expect(db.movements.filter(m=>m.type==="entrada")).toHaveLength(1);expect(db.movements.filter(m=>m.type==="salida")).toHaveLength(0);});
 it("bloquea IMEI existente y exige condición y confirmación física",()=>{const db=fixture();expect(()=>validateNewExcelUnit(db,"client",rows[0])).toThrow();expect(()=>validateNewExcelUnit(db,"client",{...rows[1],condition:undefined})).toThrow();expect(()=>createIntelligentExcelOrder(db,actor,{customerId:"client",rows,newSerials:[second],physicalConfirmed:false})).toThrow();expect(db.receptions).toHaveLength(0);});
 it("el borrador aislado no modifica la base si falla un pedido",()=>{const original=fixture();original.units[0].status="vendido";const isolated=cloneDb(original);expect(()=>createIntelligentExcelOrder(isolated,actor,{customerId:"client",rows,newSerials:[second],physicalConfirmed:true})).toThrow();expect(original.receptions).toHaveLength(0);expect(original.units).toHaveLength(1);expect(original.orders).toHaveLength(0);});
});
