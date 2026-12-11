import * as XLSX from "xlsx-js-style";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

export const MAX_ORDER_EXCEL_ROWS = 500;
export const MAX_ORDER_EXCEL_BYTES = 2 * 1024 * 1024;
export type OrderExcelRow = { row: number; serial: string; reference: string; color?: string; condition?: "nuevo" | "seminuevo" };
export const normalizeOrderReference = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

/** Match only equivalent names/SKUs; condition suffix must agree with the physical unit. */
export const matchesOrderReference = (reference: string, name: string, sku: string, condition: string): boolean => {
  const raw = normalizeOrderReference(reference);
  if (!raw) return true;
  const suffix = raw.match(/\s+(semi\s*nuevo|nuevo)$/);
  if (suffix && suffix[1].replace(/\s/g, "") !== condition) return false;
  const canonical = (value: string) => normalizeOrderReference(value).replace(/(\d)\s*gb\b/g, "$1").replace(/(\d)\s*tb\b/g, "$1tb").replace(/\s+/g, " ").trim();
  const base = suffix ? raw.slice(0, suffix.index).trim() : raw;
  return [name, sku].some(value => normalizeOrderReference(value) === raw || canonical(value) === canonical(base));
};

export const conditionFromReference = (value: string): OrderExcelRow["condition"] => {
  const suffix = normalizeOrderReference(value).match(/\s+(semi\s*nuevo|nuevo)$/);
  return suffix ? (suffix[1].replace(/\s/g,"") as OrderExcelRow["condition"]) : undefined;
};
const serialHeaders = new Set(["serial", "seriales", "imei", "numero de serie", "sn"]);
const referenceHeaders = new Set(["referencia", "modelo", "producto", "sku"]);
const cellText = (sheet: XLSX.WorkSheet, row: number, col: number, serial = false): string => {
  const address = XLSX.utils.encode_cell({ r: row, c: col });
  const cell = sheet[address];
  if (!cell) return "";
  if (cell.f || cell.t === "e" || cell.t === "b" || cell.t === "d") throw new Error("Celda " + address + ": usa valores de texto, no fórmulas ni errores.");
  if (cell.v === undefined || cell.v === null) return "";
  if (typeof cell.v === "number") {
    if (serial && (!Number.isSafeInteger(cell.v) || cell.v < 0 || cell.v >= 1e15)) throw new Error("Celda " + address + ": serial numérico sin precisión. Usa formato Texto.");
    if (serial && typeof cell.w === "string" && /^\d+$/.test(cell.w) && Number(cell.w) === cell.v) return cell.w;
    return String(cell.v);
  }
  return String(cell.v).trim();
};

/** A single explicit table, or columns named by reference. No guessing or silently skipping data. */
export const parseOrderExcel = (data: ArrayBuffer): OrderExcelRow[] => {
  if (data.byteLength > MAX_ORDER_EXCEL_BYTES) throw new Error("El Excel supera 2 MB.");
  const book = XLSX.read(data, { type: "array", cellDates: false });
  const dataSheets = book.SheetNames.filter(name => !["guía nexora", "catalogo nexora", "resumen nexora", "configuracion nexora"].includes(name.toLowerCase()));
  if (dataSheets.length !== 1) throw new Error("Usa una sola hoja de datos; se permiten las pestañas Guía NEXORA y Catalogo NEXORA.");
  const sheet = book.Sheets[dataSheets[0]];
  if (!sheet?.["!ref"]) throw new Error("El Excel está vacío.");
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  if (range.e.r - range.s.r > MAX_ORDER_EXCEL_ROWS || range.e.c - range.s.c >= 50) throw new Error("Máximo 500 filas de datos y 50 columnas.");
  const columns = Array.from({length: range.e.c - range.s.c + 1}, (_, i) => range.s.c + i);
  const headers = columns.map(col => cellText(sheet, range.s.r, col));
  const normalized = headers.map(normalizeOrderReference);
  const serialCols = columns.filter((_, i) => serialHeaders.has(normalized[i]));
  const refCols = columns.filter((_, i) => referenceHeaders.has(normalized[i]));
  const colorCols = columns.filter((_, i) => normalized[i] === "color");
  const conditionCols = columns.filter((_, i) => normalized[i] === "condicion" || normalized[i] === "estado");
  if (serialCols.length > 1 || refCols.length > 1 || colorCols.length > 1 || conditionCols.length > 1) throw new Error("Hay encabezados repetidos. Usa una columna Serial, Referencia y Color.");
  if (!serialCols.length && (!headers.every(Boolean) || refCols.length || colorCols.length || conditionCols.length)) throw new Error("Encabezados inválidos. Usa la plantilla o una columna por referencia.");
  const rows: OrderExcelRow[] = [];
  const seen = new Set<string>();
  const add = (row: number, serial: string, reference: string, color?: string, conditionText?: string) => {
    const key = serial.toLocaleLowerCase("es");
    if (seen.has(key)) throw new Error("Fila " + row + ": serial duplicado " + serial + ".");
    if (!/^\d{15}$/.test(serial)) throw new Error("Fila " + row + ": el IMEI debe tener exactamente 15 dígitos numéricos.");
    const value = normalizeOrderReference(conditionText || "").replace(/\s/g,"");
    if (value && value !== "nuevo" && value !== "seminuevo") throw new Error("Fila " + row + ": condición inválida (Nuevo o Seminuevo).");
    const condition = (value || conditionFromReference(reference)) as OrderExcelRow["condition"];
    if (value && conditionFromReference(reference) && value !== conditionFromReference(reference)) throw new Error("Fila " + row + ": la condición contradice la referencia.");
    seen.add(key);
    rows.push({ row, serial, reference, color: color || undefined, ...(condition ? { condition } : {}) });
    if (rows.length > MAX_ORDER_EXCEL_ROWS) throw new Error("Máximo 500 seriales por pedido.");
  };
  for (let row = range.s.r + 1; row <= range.e.r; row++) {
    if (serialCols.length) {
      const serial = cellText(sheet, row, serialCols[0], true);
      const reference = refCols.length ? cellText(sheet, row, refCols[0]) : "";
      const color = colorCols.length ? cellText(sheet, row, colorCols[0]) : "";
      const condition = conditionCols.length ? cellText(sheet, row, conditionCols[0]) : "";
      const extra = columns.filter(col => ![...serialCols, ...refCols, ...colorCols, ...conditionCols].includes(col));
      if (extra.some(col => cellText(sheet, row, col))) throw new Error("Fila " + (row + 1) + ": hay datos en columnas no reconocidas. Usa la plantilla.");
      if (!serial && (reference || color || condition)) throw new Error("Fila " + (row + 1) + ": falta el serial.");
      if (serial) add(row + 1, serial, reference, color, condition);
    } else {
      columns.forEach((col, i) => {
        const serial = cellText(sheet, row, col, true);
        if (serial) add(row + 1, serial, headers[i]);
      });
    }
  }
  if (!rows.length) throw new Error("No hay seriales para importar.");
  return rows;
};

export type OrderTemplateReference = { name: string; sku: string; colors: string[]; swatches?: { color: string; hex?: string }[] };

type ExcelColor = { fill: string; ink: string };
/** Muted, readable colors; registered swatches cover uncommon commercial names. */
export const orderExcelColor = (name: string, hex?: string): ExcelColor => {
  const key = normalizeOrderReference(name);
  const palette: [RegExp, ExcelColor][] = [
    [/\b(negro|black|grafito|graphite|medianoche|midnight|obsidiana)\b/, {fill:"DCE1E7",ink:"263445"}],
    [/\b(borgona|burgundy|vinotinto|vino|granate|maroon)\b/, {fill:"F2DEE6",ink:"702C48"}],
    [/\b(azul|blue|navy|celeste|ultramar|ultramarine|cobalto)\b/, {fill:"DEEAFB",ink:"244F8A"}],
    [/\b(blanco|white|perla|ivory|marfil)\b/, {fill:"F1F3F5",ink:"475569"}],
    [/\b(dorado|gold|champagne|champan|arena|desert|desierto)\b/, {fill:"F5E8D1",ink:"795819"}],
    [/\b(verde|green|menta|mint|jade|teal)\b/, {fill:"DDF0E4",ink:"286344"}],
    [/\b(rojo|red|coral)\b/, {fill:"F8E0DF",ink:"923733"}],
    [/\b(rosa|rosado|pink|rose)\b/, {fill:"F7E1EB",ink:"8A3E65"}],
    [/\b(morado|purpura|violeta|purple|lavanda|lavender|lila)\b/, {fill:"ECE3F8",ink:"65448C"}],
    [/\b(naranja|orange|cobre|copper)\b/, {fill:"FBE8D8",ink:"96501E"}],
    [/\b(amarillo|yellow)\b/, {fill:"FCF2CB",ink:"806516"}],
    [/\b(gris|gray|grey|plata|plateado|silver|titanio|titanium|natural)\b/, {fill:"E8EBEF",ink:"485668"}],
    [/\b(marron|cafe|brown|beige|crema|cream)\b/, {fill:"EFE5DC",ink:"78543B"}],
  ];
  const known=palette.find(([pattern])=>pattern.test(key));
  if(known) return known[1];
  if(hex && /^#?[0-9a-f]{6}$/i.test(hex)){
    const raw=hex.replace(/^#/,"");
    const channels=[0,2,4].map(i=>parseInt(raw.slice(i,i+2),16));
    const blend=(weight:number,base:number)=>channels.map(v=>Math.round(v*weight+base*(1-weight)).toString(16).padStart(2,"0")).join("").toUpperCase();
    return {fill:blend(.22,255),ink:blend(.30,35)};
  }
  return {fill:"EEF2F6",ink:"475569"};
};

const xml = (s: string) => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const insertSheetContent = (source: string, content: string) => {
  const pos = source.search(/<(?:pageMargins|pageSetup|headerFooter|ignoredErrors|drawing|legacyDrawing|extLst)\b|<\/worksheet>/);
  if (pos < 0) throw new Error("No se pudo preparar la validación de Excel.");
  return source.slice(0,pos) + content + source.slice(pos);
};

/** xlsx-js-style writes the workbook; OOXML adds validation lists and a duplicate/format warning.
 * The catalog is a snapshot for convenience only. Import validates against live data. */
export const buildOrderExcelTemplate = (catalog: OrderTemplateReference[] = []): Uint8Array => {
  const book = XLSX.utils.book_new();
  const names = new Map<string,number>();
  for (const item of catalog) names.set(item.name, (names.get(item.name) ?? 0) + 1);
  const refs = catalog.map(item => ({...item, label: (names.get(item.name) ?? 0) > 1 ? item.sku : item.name}));
  // Native Excel styling; no extra rows in the import table.
  const edge = {style:"thin",color:{rgb:"A8BEB0"}} as const;
  const border = {left:edge,right:edge,top:edge,bottom:edge};
  const header = (sheet: XLSX.WorkSheet, columns: number, row = 0) => {
    for(let c=0;c<columns;c++) {
      const cell=sheet[XLSX.utils.encode_cell({r:row,c})];
      if(cell) cell.s={font:{bold:true,color:{rgb:"FFFFFF"},sz:12},fill:{fgColor:{rgb:"115E3A"}},border,alignment:{horizontal:"center",vertical:"center",wrapText:true}};
    }
    const heights=sheet["!rows"] ?? [];
    heights[row]={hpt:31};
    sheet["!rows"]=heights;
  };
  const styleBody = (sheet: XLSX.WorkSheet, first: number, last: number, columns: number, wrap = false) => {
    for(let r=first;r<=last;r++) for(let c=0;c<columns;c++){
      const cell=sheet[XLSX.utils.encode_cell({r,c})];
      if(cell && cell.v!=="" && cell.v!==undefined) cell.s={font:{sz:11,color:{rgb:"203C30"},...(c===0?{bold:true}:{})},border,alignment:{vertical:"center",horizontal:typeof cell.v==="number"?"center":"left",wrapText:wrap}};
    }
  };
  const sheet=XLSX.utils.aoa_to_sheet([["Referencia","IMEI","Condición","Color"]]);
  sheet["!cols"]=[{wch:36},{wch:23},{wch:16},{wch:22}];
  for(let r=1;r<=MAX_ORDER_EXCEL_ROWS;r++) for(let c=0;c<4;c++) sheet[XLSX.utils.encode_cell({r,c})]={t:"s",v:"",z:"@",s:{numFmt:"@",font:{sz:11,color:{rgb:"203C30"}},alignment:{vertical:"center",horizontal:c===1||c===2?"center":"left"}}};
  sheet["!ref"]="A1:D501"; sheet["!autofilter"]={ref:"A1:D501"}; header(sheet,4);
  sheet["!rows"]=[{hpt:31},...Array.from({length:MAX_ORDER_EXCEL_ROWS},()=>({hpt:21}))];
  XLSX.utils.book_append_sheet(book,sheet,"Pedido");

  const summary=XLSX.utils.aoa_to_sheet([["NEXORA | Resumen","Cantidad"],["IMEI registrados",0],["IMEI repetidos (filas)",0],["IMEI con formato incorrecto",0],["Recepción: datos incompletos",0],["",""],["Referencia","Nuevo","Seminuevo","Total"],...refs.map(item=>[item.label,0,0,0])]);
  const setFormula=(address:string,f:string)=>{summary[address]={t:"n",v:0,f};};
  setFormula("B2",'SUMPRODUCT(--(Pedido!B2:B501<>""))');
  setFormula("B3",'SUMPRODUCT(--(Pedido!B2:B501<>""),--(COUNTIF(Pedido!B2:B501,Pedido!B2:B501)>1))');
  setFormula("B4",'SUMPRODUCT(--(Pedido!B2:B501<>""),--(((LEN(Pedido!B2:B501)<>15)+ISERROR(1*Pedido!B2:B501))>0))');
  setFormula("B5",'SUMPRODUCT(--(Pedido!B2:B501<>""),--(((Pedido!A2:A501="")+(Pedido!C2:C501=""))>0))');
  refs.forEach((_,i)=>{const row=i+8;setFormula("B"+row,'COUNTIFS(Pedido!$A$2:$A$501,A'+row+',Pedido!$C$2:$C$501,"Nuevo",Pedido!$B$2:$B$501,"<>")');setFormula("C"+row,'COUNTIFS(Pedido!$A$2:$A$501,A'+row+',Pedido!$C$2:$C$501,"Seminuevo",Pedido!$B$2:$B$501,"<>")');setFormula("D"+row,'COUNTIFS(Pedido!$A$2:$A$501,A'+row+',Pedido!$B$2:$B$501,"<>")');});
  summary["!cols"]=[{wch:40},{wch:16},{wch:16},{wch:16}];header(summary,2);styleBody(summary,1,4,2);header(summary,4,6);styleBody(summary,7,refs.length+6,4);
  XLSX.utils.book_append_sheet(book,summary,"Resumen NEXORA");

  const guide=XLSX.utils.aoa_to_sheet([["NEXORA | Guía de importación","Cómo completar tu pedido"],["01 · Referencia","Elige el modelo en el desplegable o pega una opción del catálogo. Obligatorio si se va a recibir."],["02 · IMEI","Exactamente 15 dígitos; una unidad por fila. Pega solo valores, conserva formato Texto."],["03 · Condición","Nuevo o Seminuevo. Obligatoria para equipos que no existen."],["04 · Color","Elige un color de esa referencia: la celda toma un tono suave automáticamente. Obligatorio si el modelo tiene variantes."],["05 · Copiar y pegar","Pega solo valores para conservar desplegables, colores y bordes automáticos. NEXORA vuelve a validar todo."],["06 · Resumen","Las fórmulas cuentan filas; la disponibilidad y el historial se comprueban en la plataforma."],["07 · Recepción inteligente","Solo se reciben equipos físicamente verificados, sin historial ni conflictos, con permisos."],["08 · Confirmar","Selecciona cliente, revisa el resultado y confirma. No se despachan equipos automáticamente."]]);
  guide["!cols"]=[{wch:28},{wch:65}];header(guide,2);styleBody(guide,1,8,2,true);guide["!rows"]=[{hpt:31},...Array.from({length:8},()=>({hpt:43}))];XLSX.utils.book_append_sheet(book,guide,"Guía NEXORA");
  const references=XLSX.utils.aoa_to_sheet([["Opción de referencia","SKU","Nombre oficial","Colores"],...refs.map(item=>[item.label,item.sku,item.name,item.colors.join(", ")])]);
  references["!cols"]=[{wch:36},{wch:22},{wch:36},{wch:45}];header(references,4);styleBody(references,1,refs.length,4,true);references["!rows"]=[{hpt:31},...refs.map(()=>({hpt:32}))];if(refs.length)references["!autofilter"]={ref:"A1:D"+(refs.length+1)};
  XLSX.utils.book_append_sheet(book,references,"Catalogo NEXORA");
  const config=XLSX.utils.aoa_to_sheet([["Referencia","Color 1"],...refs.map(item=>[item.label,...(item.colors.length?item.colors:[""])])]);
  XLSX.utils.book_append_sheet(book,config,"Configuracion NEXORA");
  const range=(name:string,ref:string)=>'<definedName name="'+name+'">'+xml(ref)+'</definedName>';
  const defined=range("NXREFS","'Catalogo NEXORA'!$A$2:$A$"+Math.max(2,refs.length+1))+range("NXEMPTY","'Configuracion NEXORA'!$B$"+(refs.length+3))+refs.map((item,i)=>range("NXCOLOR_"+(i+1),"'Configuracion NEXORA'!$B$"+(i+2)+":$"+XLSX.utils.encode_col(Math.max(1,item.colors.length))+"$"+(i+2))).join("");
  const raw=XLSX.write(book,{bookType:"xlsx",type:"array",compression:true}) as ArrayBuffer;
  const files=unzipSync(new Uint8Array(raw));
  const workbookPath="xl/workbook.xml", mainPath="xl/worksheets/sheet1.xml", stylePath="xl/styles.xml";
  let workbookXml=strFromU8(files[workbookPath]);
  // definedNames belongs after sheets, before calcPr.
  if(/<definedNames\s*\/>/.test(workbookXml)) workbookXml=workbookXml.replace(/<definedNames\s*\/>/,"<definedNames>"+defined+"</definedNames>");
  else if(/<definedNames\b/.test(workbookXml)) workbookXml=workbookXml.replace("</definedNames>",defined+"</definedNames>");
  else workbookXml=workbookXml.replace("</sheets>","</sheets><definedNames>"+defined+"</definedNames>");
  workbookXml=workbookXml.replace(/<sheet\b[^>]*name="Configuracion NEXORA"[^>]*\/>/, tag=>/\bstate="/.test(tag)?tag.replace(/\bstate="[^"]*"/,'state="hidden"'):tag.replace("/>",' state="hidden"/>'));
  if(!/<calcPr\b/.test(workbookXml)) workbookXml=workbookXml.replace("</workbook>",'<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
  files[workbookPath]=strToU8(workbookXml);
  const val=(type:string,sqref:string,formula:string,message:string)=>'<dataValidation type="'+type+'" sqref="'+sqref+'" allowBlank="1" showErrorMessage="1" errorStyle="stop" errorTitle="NEXORA" error="'+xml(message)+'"><formula1>'+xml(formula)+'</formula1></dataValidation>';
  const serialCheck='AND(LEN(B2)=15,IFERROR(TEXT(VALUE(B2),"000000000000000")=B2&"",FALSE),COUNTIF($B$2:$B$501,B2)=1)';
  const validation='<dataValidations count="4">'+val("list","A2:A501","NXREFS","Elige una referencia del catálogo.")+val("custom","B2:B501",serialCheck,"Escribe un IMEI único de 15 dígitos.")+val("list","C2:C501",'"Nuevo,Seminuevo"',"Elige Nuevo o Seminuevo.")+val("list","D2:D501",'INDIRECT(IFERROR("NXCOLOR_"&MATCH($A2,NXREFS,0),"NXEMPTY"))',"Elige un color de la referencia.")+'</dataValidations>';
  let style=strFromU8(files[stylePath]);
  // Differential formats belong to the workbook stylesheet, not cell styles.
  // Rules remain responsive to the cell value, including values pasted into the grid.
  const borderXml='<border>'+["left","right","top","bottom"].map(side=>'<'+side+' style="thin"><color rgb="FF386A50"/></'+side+'>').join("")+'</border>';
  const dxfXml=(fill:string,ink:string)=>'<dxf><font><color rgb="FF'+ink+'"/></font><fill><patternFill patternType="solid"><fgColor rgb="FF'+fill+'"/><bgColor rgb="FF'+fill+'"/></patternFill></fill>'+borderXml+'</dxf>';
  const dxfs=[dxfXml("FFC7CE","9C0006")];
  const colorGroups=new Map<string,{fill:string;ink:string;names:string[]}>();
  const seenColors=new Set<string>();
  for(const item of catalog) for(const color of item.colors){
    const label=color.trim();
    const key=label.toLowerCase();
    if(!key||seenColors.has(key))continue;
    seenColors.add(key);
    const swatch=item.swatches?.find(v=>normalizeOrderReference(v.color)===normalizeOrderReference(label))?.hex;
    const appearance=orderExcelColor(label,swatch);
    const groupKey=appearance.fill+":"+appearance.ink;
    const group=colorGroups.get(groupKey);
    if(group)group.names.push(label);else colorGroups.set(groupKey,{...appearance,names:[label]});
  }
  const groups=[...colorGroups.values()];
  for(const group of groups)dxfs.push(dxfXml(group.fill,group.ink));
  const borderIndex=dxfs.length;
  dxfs.push('<dxf>'+borderXml+'</dxf>');
  const oldDxf=style.match(/<dxfs count="(\d+)"\s*\/>/);
  let dxfId=0;
  if(oldDxf){dxfId=Number(oldDxf[1]);style=style.replace(oldDxf[0],'<dxfs count="'+(dxfId+dxfs.length)+'">'+dxfs.join("")+'</dxfs>');}
  else if(/<dxfs count="\d+">/.test(style)){style=style.replace(/<dxfs count="(\d+)">/,(_,n)=>{dxfId=Number(n);return '<dxfs count="'+(dxfId+dxfs.length)+'">';}).replace("</dxfs>",dxfs.join("")+"</dxfs>");}
  else {const pos=style.search(/<(?:tableStyles|colors|extLst)\b|<\/styleSheet>/);if(pos<0)throw new Error("No se pudo preparar los estilos.");style=style.slice(0,pos)+'<dxfs count="'+dxfs.length+'">'+dxfs.join("")+'</dxfs>'+style.slice(pos);}
  files[stylePath]=strToU8(style);
  const rule=(id:number,priority:number,formula:string)=>'<cfRule type="expression" dxfId="'+id+'" priority="'+priority+'" stopIfTrue="1"><formula>'+xml(formula)+'</formula></cfRule>';
  const serialHighlight='<conditionalFormatting sqref="B2:B501">'+rule(dxfId,1,'AND(B2<>"",NOT('+serialCheck+'))')+'</conditionalFormatting>';
  // Invalid color takes priority over decorative color. Equality avoids COUNTIF wildcards.
  const badColor='AND($D2<>"",IFERROR(SUMPRODUCT(--(INDIRECT("NXCOLOR_"&MATCH($A2,NXREFS,0))=$D2))=0,TRUE))';
  const colorRules=[rule(dxfId,2,badColor)];
  let priority=3;
  groups.forEach((group,index)=>{
    // Bound the formula length and number of OR arguments for large catalogs.
    for(let i=0;i<group.names.length;i+=30){
      const comparisons=group.names.slice(i,i+30).map(label=>'TRIM($D2)="'+label.replace(/"/g,'""')+'"');
      const expression=comparisons.length===1?comparisons[0]:'OR('+comparisons.join(",")+')';
      colorRules.push(rule(dxfId+1+index,priority++,expression));
    }
  });
  const highlight=serialHighlight+'<conditionalFormatting sqref="D2:D501">'+colorRules.join("")+'</conditionalFormatting>';
  // LEN ignores stored empty strings; COUNTA would count styled empty-string cells.
  // Relative reference: only the cell being edited acquires all four borders.
  // Higher priority error/color rules also carry a border because they stop evaluation.
  const autoBorders='<conditionalFormatting sqref="A2:D501">'+rule(dxfId+borderIndex,priority,'LEN(A2)>0')+'</conditionalFormatting>';
  let main=strFromU8(files[mainPath]);
  // Freeze heading row; retain default sheet view when present.
  main=main.replace(/<sheetView\b([^>]*?)\/>/, '<sheetView$1><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>');
  // Lock headers, keep data cells unlocked. If a writer omits styled blanks,
  // leave the input grid editable rather than accidentally locking every row.
  const dataStyles=new Set<number>();
  const headerStyles=new Set<number>();
  for(const match of main.matchAll(/<c\b[^>]*>/g)){
    const address=match[0].match(/\br="([A-D])(\d+)"/);
    const index=match[0].match(/\bs="(\d+)"/);
    if(address && index)(address[2]==="1"?headerStyles:dataStyles).add(Number(index[1]));
  }
  if(dataStyles.size && [...dataStyles].every(index=>index!==0&&!headerStyles.has(index))){
    let changed=0;
    style=style.replace(/(<cellXfs\b[^>]*>)([\s\S]*?)(<\/cellXfs>)/,(_,open:string,body:string,close:string)=>{
      let index=-1;
      const result=body.replace(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g,xf=>{
        index++;
        if(!dataStyles.has(index))return xf;
        changed++;
        let tag=xf.replace(/\sapplyProtection="[^"]*"/,"");
        if(tag.endsWith("/>")) return tag.slice(0,-2)+' applyProtection="1"><protection locked="0"/></xf>';
        tag=tag.replace(/^(<xf\b[^>]*?)>/,'$1 applyProtection="1">').replace(/<protection\b[^>]*\/>|<protection\b[^>]*>[\s\S]*?<\/protection>/g,"");
        return tag.replace("</xf>",'<protection locked="0"/></xf>');
      });
      return open+result+close;
    });
    if(changed===dataStyles.size){
      files[stylePath]=strToU8(style);
      main=main.replace("</sheetData>",'</sheetData><sheetProtection sheet="1" objects="1" scenarios="1" autoFilter="0" selectLockedCells="0" selectUnlockedCells="0"/>');
    }
  }
  files[mainPath]=strToU8(insertSheetContent(main,highlight+autoBorders+validation));
  // Protect formulas and helper sheets (not the main data entry grid).
  for(const n of [2,3,4,5]){
    const path="xl/worksheets/sheet"+n+".xml";
    const source=strFromU8(files[path]);
    files[path]=strToU8(source.replace("</sheetData>","</sheetData><sheetProtection sheet=\"1\" objects=\"1\" scenarios=\"1\"/>"));
  }
  return zipSync(files,{level:6});
};

export const downloadOrderExcelTemplate = (catalog: OrderTemplateReference[] = []) => {
  const bytes=buildOrderExcelTemplate(catalog);
  const buffer=new ArrayBuffer(bytes.length);new Uint8Array(buffer).set(bytes);
  const url=URL.createObjectURL(new Blob([buffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
  const link=document.createElement("a");link.href=url;link.download="NEXORA-Plantilla-Inteligente.xlsx";
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
