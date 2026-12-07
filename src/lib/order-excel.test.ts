import {describe,expect,it} from "vitest";
import {unzipSync,strFromU8} from "fflate";
import * as XLSX from "xlsx-js-style";
import {parseOrderExcel,matchesOrderReference,buildOrderExcelTemplate} from "./order-excel";
const book=(rows:string[][])=>{const b=XLSX.utils.book_new();XLSX.utils.book_append_sheet(b,XLSX.utils.aoa_to_sheet(rows),"Pedido");return XLSX.write(b,{type:"array",bookType:"xlsx"}) as ArrayBuffer;};
describe("pedido Excel V3",()=>{
 it("preserva 15 dígitos y condición",()=>expect(parseOrderExcel(book([["Referencia","IMEI","Condición","Color"],["A10","000000000000123","Nuevo","Negro"]]))[0]).toMatchObject({serial:"000000000000123",condition:"nuevo",reference:"A10",color:"Negro"}));
 it("rechaza longitud y caracteres",()=>{for(const serial of ["123","1234567890123456","12345678901234A"])expect(()=>parseOrderExcel(book([["IMEI"],[serial]]))).toThrow(/15 dígitos/);});
 it("rechaza duplicados",()=>expect(()=>parseOrderExcel(book([["A10","A20"],["123456789012345","123456789012345"]]))).toThrow(/duplicado/));
 it("rechaza filas parciales",()=>expect(()=>parseOrderExcel(book([["Referencia","Serial"],["A10",""]]))).toThrow(/falta el serial/));
 it("acepta columnas por referencia",()=>expect(parseOrderExcel(book([["A10","A20"],["123456789012345","123456789012346"]])).map(row=>row.reference)).toEqual(["A10","A20"]));
 it("acepta alias seguros y no cambia modelo o condición",()=>{expect(matchesOrderReference("iPhone 16 128 Nuevo","iPhone 16 128 GB","IP16","nuevo")).toBe(true);expect(matchesOrderReference("iPhone 16 128 Nuevo","iPhone 16 128 GB","IP16","seminuevo")).toBe(false);expect(matchesOrderReference("iPhone 16 Pro 128","iPhone 16 128 GB","IP16","nuevo")).toBe(false);});
 it("genera cinco hojas y validaciones reales",()=>{const bytes=buildOrderExcelTemplate([{name:"A10",sku:"A10-1",colors:["Negro","Azul"]}]);const archive=unzipSync(bytes);expect(strFromU8(archive["xl/worksheets/sheet1.xml"])).toContain('dataValidations count="4"');expect(strFromU8(archive["xl/workbook.xml"])).toContain("NXCOLOR_1");const b=XLSX.read(bytes,{type:"array"});expect(b.SheetNames).toHaveLength(5);expect(b.Sheets["Catalogo NEXORA"].A2.v).toBe("A10");expect(b.Sheets["Resumen NEXORA"].B2.f).toContain("SUMPRODUCT");});
});
