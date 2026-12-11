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

describe("plantilla Excel · colores dinámicos sin filas alternadas",()=>{
  it("incluye formato condicional real de colores y prioriza valores no válidos",()=>{
    const bytes=buildOrderExcelTemplate([{name:"Modelo",sku:"M",colors:["Negro","Azul","Borgoña","Blanco","Dorado","Especial"],swatches:[{color:"Especial",hex:"#26A69A"}]}]);
    const archive=unzipSync(bytes);
    const sheet=strFromU8(archive["xl/worksheets/sheet1.xml"]);
    const styles=strFromU8(archive["xl/styles.xml"]);
    expect(sheet).toContain('conditionalFormatting sqref="D2:D501"');
    expect(sheet).toContain("NXCOLOR_");
    expect(sheet).toContain("SUMPRODUCT");
    expect(sheet).toContain("Borgoña");
    expect(sheet).toContain("Azul");
    expect(styles).toContain("FFDCE1E7");
    expect(styles).toContain("FFDEEAFB");
    expect(styles).toContain("FFF2DEE6");
    expect(styles).not.toContain("F0F9FA");
    expect(sheet).toContain('dataValidations count="4"');
    const first=sheet.match(/<c\b[^>]*\br="A2"[^>]*>/)?.[0].match(/\bs="(\d+)"/)?.[1];
    const second=sheet.match(/<c\b[^>]*\br="A3"[^>]*>/)?.[0].match(/\bs="(\d+)"/)?.[1];
    expect(first).toBeDefined();expect(first).toBe(second);
  });
});

describe("NEXORA Emerald · bordes por celda",()=>{
  it("aplica bordes independientes sin desplazar los encabezados ni perder validaciones",()=>{
    const bytes=buildOrderExcelTemplate([{name:"Modelo",sku:"M",colors:["Negro"]}]);
    const archive=unzipSync(bytes);
    const main=strFromU8(archive["xl/worksheets/sheet1.xml"]);
    const styles=strFromU8(archive["xl/styles.xml"]);
    expect(main).toMatch(/<conditionalFormatting sqref="A2:D501">[\s\S]*?<formula>COUNTA\(A2\)&gt;0<\/formula>/);
    expect(main).toContain('dataValidations count="4"');
    expect(main.indexOf('sqref="A2:D501"')).toBeLessThan(main.indexOf("<dataValidations"));
    expect(styles).toContain("115E3A");
    for(const side of ["left","right","top","bottom"]) expect(styles).toContain('<'+side+' style="thin"><color rgb="FFA8BEB0"/>');
    const differential=styles.match(/<dxfs\b[^>]*>([\s\S]*?)<\/dxfs>/)?.[1]??"";
    expect(differential.match(/<dxf>/g)?.length).toBeGreaterThanOrEqual(3);
    for(const match of differential.matchAll(/<dxf>([\s\S]*?)<\/dxf>/g)) expect(match[1]).toContain("<border>");
    const book=XLSX.read(bytes,{type:"array"});
    expect(book.Sheets.Pedido.A1.v).toBe("Referencia");
    expect(book.Sheets.Pedido.B1.v).toBe("IMEI");
    expect(book.Sheets["Resumen NEXORA"].B2.f).toContain("SUMPRODUCT");
  });
});
