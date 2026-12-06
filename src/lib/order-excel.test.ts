// @vitest-environment jsdom
import { describe,expect,it } from "vitest";
import { zipSync,unzipSync,strToU8,strFromU8 } from "fflate";
import { emptyDb } from "./db";
import { createExcelOrder,emptyExcelDraft,inspectExcelOrder,makeOrderTemplate,parseOrderExcel } from "./order-excel";
import type { Actor,Db } from "./types";
const actor:Actor={id:"admin",email:"admin@example.test",fullName:"Admin",role:"admin"};
const fixture=()=>{
 const db:Db=emptyDb();
 db.customers.push({id:"c",name:"Cliente",isActive:true,categoriaMayorista:"celulares",createdAt:"2026-01-01"});
 db.products.push({id:"p",sku:"IP16-128",name:"iPhone 16 128 GB",categoria:"celular",isActive:true,minStock:0,createdAt:"2026-01-01",updatedAt:"2026-01-01"});
 db.units.push({id:"u",serial:"351601642772297",productId:"p",condition:"nuevo",status:"en_bodega",receivedAt:"2026-01-01",createdBy:actor.id});
 return db;
};
const file=(cells:string)=>{
 const files=unzipSync(makeOrderTemplate([{sku:"IP16-128",name:"iPhone 16 128 GB",condition:"nuevo"}]));
 const path="xl/worksheets/sheet1.xml";
 files[path]=strToU8(strFromU8(files[path]).replace("</sheetData>",cells+"</sheetData>"));
 return zipSync(files);
};
const draft=()=>({...emptyExcelDraft(),customerId:"c",rows:parseOrderExcel(file('<row r="2"><c r="A2"><v>351601642772297</v></c></row>'))});
describe("Pedido desde Excel",()=>{
 it("genera una plantilla con formato texto, validación y resaltado de duplicados",()=>{
  const z=unzipSync(makeOrderTemplate([{sku:"IP16-128",name:"iPhone 16 128 GB",condition:"nuevo"},{sku:"IP17",name:"iPhone 17 256 GB",condition:"seminuevo"}]));
  const sheet=strFromU8(z["xl/worksheets/sheet1.xml"]);
  expect(sheet).toContain("COUNTIF($A$2:$B$251,A2)");
  expect(sheet).toContain('errorStyle="stop"');
  expect(strFromU8(z["xl/styles.xml"])).toContain('numFmtId="49"');
 });
 it("conserva un IMEI numérico de 15 dígitos y prepara sin despachar",()=>{
  const db=fixture();const d=draft();expect(d.rows[0].serial).toBe("351601642772297");
  expect(inspectExcelOrder(db,d)[0].issue).toBeUndefined();
  expect(createExcelOrder(db,actor,d).status).toBe("preparado");
  expect(db.orderItemUnits).toHaveLength(1);expect(db.units[0].status).toBe("en_bodega");
  expect(db.movements.filter(m=>m.type==="salida")).toHaveLength(0);
 });
 it("no crea otro pedido si se reintenta la misma importación confirmada",()=>{
  const db=fixture(), d=draft();
  const order=createExcelOrder(db,actor,d);
  expect(createExcelOrder(db,actor,d).id).toBe(order.id);
  expect(db.orders).toHaveLength(1);
  expect(db.orderItemUnits).toHaveLength(1);
 });
 it("bloquea duplicados y equipos no disponibles sin crear pedidos",()=>{
  const db=fixture();const d=draft();d.rows.push({...d.rows[0],id:"0:B2",column:"0:B"});
  expect(inspectExcelOrder(db,d).every(x=>x.issue?.includes("repetido"))).toBe(true);
  expect(()=>createExcelOrder(db,actor,d)).toThrow();expect(db.orders).toHaveLength(0);
  d.excluded=["0:B2"];db.units[0].status="vendido";
  expect(()=>createExcelOrder(db,actor,d)).toThrow();expect(db.orders).toHaveLength(0);
 });
 it("impide reservar un serial de un pedido preparado",()=>{
  const db=fixture(), d=draft();
  createExcelOrder(db,actor,d);
  const other={...d,orderId:emptyExcelDraft().orderId};
  expect(inspectExcelOrder(db,other)[0].issue).toContain("Reservado");
  expect(()=>createExcelOrder(db,actor,other)).toThrow();
  expect(db.orders).toHaveLength(1);expect(db.orderItemUnits).toHaveLength(1);
 });
 it("bloquea una garantía activa aunque la unidad figure en bodega",()=>{
  const db=fixture(),d=draft();
  db.warranties.push({id:"w",code:"GAR-TEST",unitId:"u",reason:"Prueba",status:"recibido",receivedAt:"2026-01-01",createdBy:actor.id});
  expect(inspectExcelOrder(db,d)[0].issue).toContain("Garantía activa");
  expect(()=>createExcelOrder(db,actor,d)).toThrow();
  expect(db.orders).toHaveLength(0);
 });
 it("valida encabezados abreviados, condición y capacidad",()=>{
  const db=fixture();const d=draft();
  d.rows[0].header="16 DE 128 NUEVO";expect(inspectExcelOrder(db,d)[0].issue).toBeUndefined();
  d.rows[0].header="17 DE 256 USADO";expect(inspectExcelOrder(db,d)[0].issue).toBeTruthy();
 });
 it("rechaza fórmulas y números sin precisión",()=>{
  const rows=parseOrderExcel(file('<row r="2"><c r="A2"><f>1+1</f><v>2</v></c></row><row r="3"><c r="A3"><v>1234567890123456</v></c></row>'));
  expect(rows.every(r=>r.error)).toBe(true);
 });
 it("bloquea seriales provisionales y respeta permisos",()=>{
  const db=fixture();const d=draft();db.units[0].serial="000000000123456";d.rows[0].serial=db.units[0].serial;
  expect(inspectExcelOrder(db,d)[0].issue).toContain("provisional");
  expect(()=>createExcelOrder(db,actor,d)).toThrow();expect(db.orders).toHaveLength(0);
 });
});
