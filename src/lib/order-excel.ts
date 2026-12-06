import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import type { Actor, Db, Order, Product, Unit, UnitCondition } from "./types";
import { DomainError, createId } from "./db";
import { esCodigoInterno } from "./imei";
import { esProductoRepuesto, mayoristaGroupDeProducto } from "./products";
import { variantePorColor, normalizarColor } from "./color-variants";
import { crearPedidoRapidoPorSeriales, type QuickOrderSerialInput } from "./actions/orders-quick";
import { requirePermission } from "./actions/guards";

export const EXCEL_LIMIT = 1000;
export const EXCEL_COLUMNS = 40;
export const EXCEL_BYTES = 2 * 1024 * 1024;
export type ExcelRow = { id: string; column: string; header: string; serial: string; error?: string };
export type ExcelDraft = {
  version: 1; file: string; customerId: string; rows: ExcelRow[]; orderId?: string;
  excluded: string[]; colors: Record<string,string>; reviewed: string[];
};
export const emptyExcelDraft = (): ExcelDraft => ({version:1,file:"",customerId:"",rows:[],excluded:[],colors:{},reviewed:[],orderId:createId()});
export type TemplateColumn = { sku: string; name: string; condition: UnitCondition; color?: string };
const key = (s: string) => s.trim().toLowerCase();
const words = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const colName = (n: number): string => { let s=""; for(let x=n+1;x>0;x=Math.floor((x-1)/26)) s=String.fromCharCode(65+(x-1)%26)+s; return s; };
const xml = (s: string) => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const ct = "http://schemas.openxmlformats.org/package/2006/content-types";
const xmlStart = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** XLSX only: bounded archive, no macro execution, no formula evaluation, no external references. */
export function parseOrderExcel(buffer: ArrayBuffer | Uint8Array): ExcelRow[] {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (data.length > EXCEL_BYTES || data.length < 4 || data[0]!==80 || data[1]!==75) throw Error("Selecciona un Excel .xlsx de máximo 2 MB.");
  let total=0, count=0;
  const files = unzipSync(data,{filter:file=>{
    if (++count>250 || file.originalSize>8*1024*1024 || (total+=file.originalSize)>16*1024*1024) throw Error("El Excel excede los límites de seguridad.");
    if (/vbaProject|externalLinks|embeddings|activeX/i.test(file.name)) throw Error("No se admiten macros, objetos incrustados ni vínculos externos.");
    return /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(file.name);
  }});
  const parse=(path:string): Document=>{
    const bytes=files[path];
    if(!bytes) throw Error("El Excel no contiene la estructura esperada.");
    const raw=strFromU8(bytes);
    if(/<!DOCTYPE|<!ENTITY/i.test(raw)) throw Error("Contenido XML no permitido.");
    const doc=new DOMParser().parseFromString(raw,"application/xml");
    if(doc.getElementsByTagName("parsererror").length) throw Error("El Excel está dañado.");
    return doc;
  };
  const nodes=(node:Document|Element,tag:string)=>Array.from(node.getElementsByTagNameNS("*",tag));
  const workbook=parse("xl/workbook.xml");
  const relationships=parse("xl/_rels/workbook.xml.rels");
  const targets=new Map(nodes(relationships,"Relationship").map(n=>[n.getAttribute("Id"),n.getAttribute("Target")]));
  const sheets=nodes(workbook,"sheet");
  if(!sheets.length||sheets.length>10) throw Error("El archivo debe tener entre 1 y 10 hojas.");
  const strings=files["xl/sharedStrings.xml"]?nodes(parse("xl/sharedStrings.xml"),"si").map(n=>nodes(n,"t").map(t=>t.textContent??"").join("")):[];
  const rows: ExcelRow[]=[];
  for(const [si,sheet] of sheets.entries()){
    if(sheet.getAttribute("state") && sheet.getAttribute("state")!=="visible") throw Error("Elimina las hojas ocultas antes de importar.");
    const target=targets.get(sheet.getAttributeNS(rel,"id")||sheet.getAttribute("r:id"));
    const path=target?.startsWith("/")?target.slice(1):"xl/"+target;
    if(!path||!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) throw Error("Hoja de Excel no admitida.");
    const cells=nodes(parse(path),"c");
    if(cells.length>50000) throw Error("La hoja tiene demasiadas celdas.");
    const cellValue=(c:Element):string=>{
      const type=c.getAttribute("t");
      const v=nodes(c,"v")[0]?.textContent??"";
      if(type==="inlineStr")return nodes(c,"t").map(t=>t.textContent??"").join("").trim();
      if(type==="s"){
        if(!/^\d+$/.test(v)||strings[Number(v)]===undefined) throw Error("Texto compartido inválido.");
        return strings[Number(v)].trim();
      }
      if(!v)return "";
      if(type==="str")return v.trim();
      if(type && type!=="n")throw Error("Celda con formato no admitido.");
      const n=Number(v);
      if(!Number.isSafeInteger(n)||n<0||String(n).length>15)throw Error("Número sin precisión. Guarda el serial como texto.");
      return String(n);
    };
    const headers=new Map<string,string>();
    const pending:{address:string;column:string;row:number;serial:string;error?:string}[]=[];
    const seenCells=new Set<string>();
    for(const c of cells){
      const address=c.getAttribute("r")??"";
      const m=/^([A-Z]{1,3})([1-9]\d*)$/.exec(address);
      if(!m)throw Error("Dirección de celda inválida.");
      if(seenCells.has(address))throw Error("Hay celdas duplicadas en el archivo.");
      seenCells.add(address);
      const column=m[1], row=Number(m[2]);
      const hasFormula=nodes(c,"f").length>0;
      let value="", error: string|undefined;
      try { value=cellValue(c); } catch(e){ error=e instanceof Error?e.message:"Celda inválida."; }
      if(hasFormula)error="No se permiten fórmulas. Pega el serial como valor.";
      if(!value&&!error)continue;
      let col=0;for(const ch of column)col=col*26+ch.charCodeAt(0)-64;
      if(col>EXCEL_COLUMNS||row>EXCEL_LIMIT+1)throw Error("Máximo 40 columnas y 1.000 filas de seriales por hoja.");
      if(row===1){
        if(error||!value||value.length>180)throw Error("Encabezado inválido en "+address+".");
        headers.set(column,value);continue;
      }
      if(value.length>100)error="El serial es demasiado largo.";
      pending.push({address,column,row,serial:value.slice(0,100),error});
      if(pending.length+rows.length>EXCEL_LIMIT)throw Error("Máximo 1.000 seriales por pedido.");
    }
    for(const c of pending.sort((a,b)=>a.column.localeCompare(b.column,"en",{numeric:true})||a.row-b.row)){
      rows.push({id:si+":"+c.address,column:si+":"+c.column,header:headers.get(c.column)??"",serial:c.serial,error:c.error??(!headers.has(c.column)?"Falta el encabezado en la primera fila.":undefined)});
    }
  }
  if(!rows.length)throw Error("No se encontraron seriales debajo de los encabezados.");
  return rows;
}

/** Generate a real XLSX without a parser dependency. Excel validation is advisory; the app rechecks every row. */
export function makeOrderTemplate(columns: TemplateColumn[], capacity=250): Uint8Array {
  if(!columns.length||columns.length>EXCEL_COLUMNS||!Number.isSafeInteger(capacity)||capacity<1||capacity>EXCEL_LIMIT)throw Error("Selecciona entre 1 y 40 columnas.");
  const end=colName(columns.length-1), last=capacity+1, range="A2:"+end+last;
  const head=columns.map((c,i)=>'<c r="'+colName(i)+'1" s="1" t="inlineStr"><is><t>'+xml([c.sku,c.name,c.condition==="nuevo"?"Nuevo":"Seminuevo",c.color].filter(Boolean).join(" | "))+'</t></is></c>').join("");
  const formula='OR(A2="",AND(LEN(A2)<=64,COUNTIF($A$2:$'+end+'$'+last+',A2)=1))';
  const sheet='<worksheet xmlns="'+ns+'"><dimension ref="A1:'+end+last+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols><col min="1" max="'+columns.length+'" width="39" customWidth="1" style="2"/></cols><sheetData><row r="1" ht="36" customHeight="1">'+head+'</row></sheetData><conditionalFormatting sqref="'+range+'"><cfRule type="expression" dxfId="0" priority="1"><formula>'+xml('AND(A2&lt;&gt;"",COUNTIF($A$2:$'+end+'$'+last+',A2)>1)'.replace("&lt;&gt;","<>"))+'</formula></cfRule></conditionalFormatting><dataValidations count="1"><dataValidation type="custom" allowBlank="1" showErrorMessage="1" errorStyle="stop" errorTitle="Serial repetido" error="No repitas un serial en ninguna columna." sqref="'+range+'"><formula1>'+xml(formula)+'</formula1></dataValidation></dataValidations></worksheet>';
  const styles='<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF087F8C"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="1"><dxf><fill><patternFill patternType="solid"><fgColor rgb="FFFFD9D9"/><bgColor indexed="64"/></patternFill></fill></dxf></dxfs></styleSheet>';
  const parts:Record<string,string>={
    "[Content_Types].xml":'<Types xmlns="'+ct+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    "_rels/.rels":'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets><sheet name="Pedido" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml":sheet,"xl/styles.xml":styles
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path,value])=>[path,strToU8(xmlStart+value)])));
}

const iphoneModel=(s:string)=>{
  const m=/^(?:apple )?(?:iphone )?(\d{1,2})(?:\s+(pro max|promax|pm|pro|plus|mini|air|e))?(?=\s|$)/.exec(words(s));
  return m?m[1]+" "+({pm:"pro max",promax:"pro max"}[m[2] as "pm"|"promax"]??m[2]??""):"";
};
const capacity=(s:string)=>{const m=words(s.replace(/([a-z])(\d)/gi,"$1 $2")).match(/\b(64|128|256|512|1024|1\s*tb|2\s*tb)\b/);return m?m[1].replace(/\s/g,"").replace(/^1tb$/,"1024"):"";};
function headerCheck(header:string,p:Product,u:Unit):{error?:string;review?:boolean;color?:string}{
  const text=words(header), sku=key(header.split("|")[0]??"");
  const exact=sku===key(p.sku);
  const model=iphoneModel(header), actual=iphoneModel(p.name);
  const condition=/\b(seminuevo|semi nuevo|usado)\b/.test(text)?"seminuevo":/\b(nuevo|new)\b/.test(text)?"nuevo":undefined;
  if(condition&&condition!==u.condition)return {error:"La condición del Excel no coincide con inventario."};
  if(header.includes("|")&&!exact)return {error:"El SKU del encabezado no coincide con inventario."};
  if(model&&actual&&model!==actual)return {error:"La referencia del Excel no coincide con inventario."};
  if(model&&actual&&capacity(header)&&capacity(p.name)&&capacity(header)!==capacity(p.name))return {error:"La capacidad del Excel no coincide con inventario."};
  const declared=header.includes("|")?header.split("|")[3]?.trim():undefined;
  const separated=words(header.replace(/([a-z])(\d)/gi,"$1 $2"));
  const variants=p.colorVariants??[];
  const found=variants.filter(v=>(" "+separated+" ").includes(" "+words(v.color)+" "));
  const known=/\b(rojo|azul|blanco|negro|verde|rosa|morado|amarillo|gris|plateado|dorado|naranja|red|blue|white|black|midnight|starlight|titanio)\b/.exec(separated)?.[0];
  const color=declared?variantePorColor(p,declared)?.color:found.length===1?found[0].color:undefined;
  if((declared&&!color)||found.length>1||(known&&!color&&variants.length))return {error:"El color del encabezado no coincide con una variante del catálogo."};
  if(color&&u.color&&key(normalizarColor(u.color))!==key(normalizarColor(color)))return {error:"El color registrado del equipo es diferente."};
  return {color,review:!exact&&!(model&&actual&&model===actual&&capacity(header)&&capacity(header)===capacity(p.name)&&condition)};
}
export type ExcelCheck={row:ExcelRow;unit?:Unit;product?:Product;input?:QuickOrderSerialInput;issue?:string;review?:boolean;options?:string[]};
export function inspectExcelOrder(db:Db,draft:ExcelDraft):ExcelCheck[]{
  const active=draft.rows.filter(r=>!draft.excluded.includes(r.id));
  const seen=new Map<string,number>(), units=new Map<string,Unit[]>(), products=new Map(db.products.map(p=>[p.id,p]));
  for(const r of active)seen.set(key(r.serial),(seen.get(key(r.serial))??0)+1);
  for(const u of db.units){const k=key(u.serial);const list=units.get(k);if(list)list.push(u);else units.set(k,[u]);}
  const activeOrders=new Set(db.orders.filter(o=>o.status==="en_preparacion"||o.status==="preparado").map(o=>o.id));
  const activeLines=new Set(db.orderItems.filter(i=>activeOrders.has(i.orderId)).map(i=>i.id));
  const reserved=new Set(db.orderItemUnits.filter(i=>activeLines.has(i.orderItemId)).map(i=>i.unitId));
  const warrantyUnits=new Set(db.warranties.filter(w=>w.status==="recibido"||w.status==="en_servicio_tecnico"||w.status==="reenvio_pendiente").flatMap(w=>[w.unitId,w.replacementUnitId].filter(Boolean)));
  const warrantySerials=new Set(db.warranties.filter(w=>w.status==="recibido"||w.status==="en_servicio_tecnico"||w.status==="reenvio_pendiente").map(w=>key(w.imeiManual??"")).filter(Boolean));
  const customer=db.customers.find(c=>c.id===draft.customerId&&c.isActive);
  return active.map(row=>{
    const base:ExcelCheck={row};
    const fail=(issue:string):ExcelCheck=>({...base,issue});
    if(row.error)return fail(row.error);
    if(!row.serial||! /^[a-z0-9-]{4,64}$/i.test(row.serial))return fail("Serial inválido. Usa texto sin espacios.");
    if((seen.get(key(row.serial))??0)>1)return fail("Serial repetido en el archivo.");
    if(esCodigoInterno(row.serial))return fail("IMEI provisional: registra el original primero.");
    const matches=units.get(key(row.serial))??[];
    if(matches.length!==1)return fail(matches.length?"Serial ambiguo en inventario.":"Serial inexistente en inventario.");
    const unit=matches[0],product=products.get(unit.productId);base.unit=unit;base.product=product;
    if(!product?.isActive)return fail("Referencia inexistente o inactiva.");
    if(unit.status!=="en_bodega")return fail("No disponible: "+unit.status.replaceAll("_"," ")+".");
    if(reserved.has(unit.id))return fail("Reservado en otro pedido.");
    if(warrantyUnits.has(unit.id)||warrantySerials.has(key(unit.serial)))return fail("Garantía activa vinculada.");
    if(esProductoRepuesto(db,product))return fail("Los repuestos se gestionan por cantidad en Pedido normal.");
    if(customer?.categoriaMayorista&&customer.categoriaMayorista!=="ambos"&&mayoristaGroupDeProducto(db,product)!==customer.categoriaMayorista)return fail("Categoría no habilitada para el cliente.");
    const check=headerCheck(row.header,product,unit);
    if(check.error)return fail(check.error);
    if(check.review&&!draft.reviewed.includes(row.id))return {...base,review:true,issue:"Encabezado no reconocido. Verifica la referencia real."};
    const options=(product.colorVariants??[]).map(v=>v.color);
    const fixed=variantePorColor(product,unit.color)?.color;
    const selected=check.color??fixed??(options.length===1&&!unit.color?options[0]:variantePorColor(product,draft.colors[row.id])?.color);
    if(options.length&&(!selected||(unit.color&&!fixed)))return {...base,options,issue:"Selecciona un color compatible con el equipo."};
    return {...base,input:{serial:unit.serial,color:selected}};
  });
}
export function createExcelOrder(db:Db,actor:Actor,draft:ExcelDraft):Order{
  requirePermission(actor,"orders.manage");
  if(!draft.rows.length||draft.rows.length>EXCEL_LIMIT)throw new DomainError("El pedido excede el límite de importación.");
  if (!draft.orderId) throw new DomainError("No se pudo identificar la importación. Vuelve a cargar el archivo.");
  const existing = db.orders.find(o => o.id === draft.orderId);
  if (existing) {
    const expected = draft.rows.filter(r => !draft.excluded.includes(r.id)).map(r => key(r.serial)).sort();
    const lines = new Set(db.orderItems.filter(i => i.orderId === existing.id).map(i => i.id));
    const unitById = new Map(db.units.map(u => [u.id, key(u.serial)]));
    const actual = db.orderItemUnits.filter(i => lines.has(i.orderItemId)).map(i => unitById.get(i.unitId) ?? "").sort();
    if (existing.customerId !== draft.customerId || existing.createdBy !== actor.id ||
        existing.status === "cancelado" || existing.notes !== "Pedido desde Excel" ||
        !expected.length || expected.join("|") !== actual.join("|")) {
      throw new DomainError("Ya existe un pedido asociado a esta importación. Consulta su detalle antes de continuar.");
    }
    return existing;
  }
  const checked=inspectExcelOrder(db,draft);
  if(!checked.length||checked.some(x=>!x.input))throw new DomainError("Revisa las inconsistencias antes de confirmar.");
  return crearPedidoRapidoPorSeriales(db,actor,{customerId:draft.customerId,serials:checked.map(x=>x.input!),orderId:draft.orderId,nota:"Pedido desde Excel"});
}
