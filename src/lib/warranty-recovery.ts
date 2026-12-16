import { createId, DomainError } from "./db";
import { createWarrantiesByImeisYSinSerial, createWarrantyFallaInventario, createWarrantiesPrevias, createWarrantiesPorImeiDesdePrevias, type WarrantyItemResult } from "./actions/warranties";
import { requirePermission } from "./actions/guards";
import { TIPOS_EQUIPOS_GARANTIA_PREVIA, type TipoEquipoGarantiaPrevia } from "./warranty-previa-catalog";
import type { Actor, Db } from "./types";

export type WarrantyMode = "imei" | "previa" | "falla";
export type FormMode = "uno" | "lote";
export type NoSerialForm = { cliente: string; referencia: string; motivo: string };
export type WarrantyLotRow = { imei: string; producto: string; folio: string; cliente: string; obs: string; sinImei?: boolean };
export type PreviousRow = { imei: string; referencia: string; cliente: string; fecha: string; motivo: string };
export type SerialCapture = {
  formMode: FormMode; unitId: string|null; reason: string;
  noSerial: (NoSerialForm & { codigoTemporal:string })|null;
  noSerialLot: NoSerialForm|null; lot: WarrantyLotRow[]; observations: Record<string,string>;
};
export type PreviousCapture = {
  formMode: FormMode; type: TipoEquipoGarantiaPrevia|""; lotType: TipoEquipoGarantiaPrevia|"";
  single: PreviousRow; row: PreviousRow; lot: PreviousRow[]; convert: string[];
};
export type IntakeKind = "imei"|"falla"|"previa"|"convert";
export type IntakeSource = "single"|"lot";
export type IntakeRow = { id:string; imei:string; reason:string; customer?:string; reference?:string; date?:string; noSerial?:boolean };
export type IntakeSubmission = { kind:IntakeKind; source:IntakeSource; rows:IntakeRow[]; hadAttachment:boolean };
export type WarrantyCapture = { mode:WarrantyMode; imei:SerialCapture; falla:SerialCapture; previa:PreviousCapture; pending:IntakeSubmission|null };
export const emptyPreviousRow = ():PreviousRow => ({imei:"",referencia:"",cliente:"",fecha:"",motivo:""});
export const emptySerialCapture = ():SerialCapture => ({formMode:"uno",unitId:null,reason:"",noSerial:null,noSerialLot:null,lot:[],observations:{}});
export const emptyWarrantyCapture = ():WarrantyCapture => ({mode:"imei",imei:emptySerialCapture(),falla:emptySerialCapture(),previa:{formMode:"uno",type:"",lotType:"",single:emptyPreviousRow(),row:emptyPreviousRow(),lot:[],convert:[]},pending:null});

const rec = (v:unknown):v is Record<string,unknown> => !!v&&typeof v==="object"&&!Array.isArray(v);
const str = (v:unknown):v is string => typeof v==="string";
const optional = (v:unknown) => v===undefined||str(v);
const fields = (v:unknown, keys:string[]):v is Record<string,string> => rec(v)&&keys.every(k=>str(v[k]));
const form = (v:unknown)=>v==="uno"||v==="lote";
const mode = (v:unknown)=>v==="imei"||v==="previa"||v==="falla";
const type = (v:unknown)=>v===""||TIPOS_EQUIPOS_GARANTIA_PREVIA.some(t=>t===v);
const noSerial = (v:unknown)=>fields(v,["cliente","referencia","motivo"]);
const previousRow = (v:unknown)=>fields(v,["imei","referencia","cliente","fecha","motivo"]);
const unique = (list:unknown[])=>new Set(list).size===list.length;
const validSerialCapture=(v:unknown):boolean=>rec(v)&&form(v.formMode)&&(v.unitId===null||str(v.unitId))&&str(v.reason)&&
  (v.noSerial===null||(noSerial(v.noSerial)&&rec(v.noSerial)&&str(v.noSerial.codigoTemporal)))&&
  (v.noSerialLot===null||noSerial(v.noSerialLot))&&Array.isArray(v.lot)&&
  v.lot.every(r=>rec(r)&&fields(r,["imei","producto","folio","cliente","obs"])&&(r.sinImei===undefined||typeof r.sinImei==="boolean"))&&
  unique(v.lot.map(r=>r.imei.trim().toLowerCase()))&&rec(v.observations)&&Object.values(v.observations).every(str);
const validPreviousCapture=(v:unknown):boolean=>rec(v)&&form(v.formMode)&&type(v.type)&&type(v.lotType)&&previousRow(v.single)&&previousRow(v.row)&&
  Array.isArray(v.lot)&&v.lot.every(previousRow)&&unique(v.lot.map(r=>r.imei.trim().toLowerCase()))&&
  Array.isArray(v.convert)&&v.convert.every(str);
const validSubmission=(v:unknown):v is IntakeSubmission=>rec(v)&&(mode(v.kind)||v.kind==="convert")&&(v.source==="single"||v.source==="lot")&&
  (v.kind!=="convert"||v.source==="lot")&&typeof v.hadAttachment==="boolean"&&Array.isArray(v.rows)&&v.rows.length>0&&
  (v.source!=="single"||v.rows.length===1)&&v.rows.every(r=>rec(r)&&str(r.id)&&/^[0-9a-f-]{36}$/i.test(r.id)&&str(r.imei)&&!!r.imei.trim()&&str(r.reason)&&
  optional(r.customer)&&optional(r.reference)&&optional(r.date)&&(r.noSerial===undefined||typeof r.noSerial==="boolean"))&&
  unique(v.rows.map(r=>r.id))&&unique(v.rows.map(r=>r.imei.trim().toLowerCase()));
export const isWarrantyCapture=(v:unknown):v is WarrantyCapture=>rec(v)&&mode(v.mode)&&validSerialCapture(v.imei)&&validSerialCapture(v.falla)&&validPreviousCapture(v.previa)&&(v.pending===null||validSubmission(v.pending));

export const prepareWarrantySubmission=(kind:IntakeKind,source:IntakeSource,rows:Omit<IntakeRow,"id">[],hadAttachment=false):IntakeSubmission=>({
  kind,source,rows:rows.map(r=>({...r,id:createId()})),hadAttachment
});
export type IntakeResult = { results: WarrantyItemResult[]; newIds:string[]; recoveredIds:string[] };
/** Explicit retry, not background replay. Existing IDs never change stock or history.
 * All new rows still use the original permission checks and domain validations. */
export const applyWarrantySubmission=(db:Db,actor:Actor,submission:IntakeSubmission):IntakeResult=>{
  requirePermission(actor,"warranties.manage");
  if(!validSubmission(submission))throw new DomainError("Captura de garantías inválida.");
  const results:WarrantyItemResult[]=[],newIds:string[]=[],recoveredIds:string[]=[];
  for(const row of submission.rows){
    const existing=db.warranties.find(w=>w.id===row.id);
    if(existing){
      if(existing.createdBy!==actor.id)throw new DomainError("No se pudo verificar la identidad de la captura.");
      results.push({imei:row.imei,ok:true,warrantyId:existing.id});recoveredIds.push(existing.id);continue;
    }
    const common={imei:row.imei,observacion:row.reason,recoveryWarrantyId:row.id};
    const manual={imeiManual:row.imei,referenciaManual:row.reference??"",clienteManual:row.customer??"",fechaVentaManual:row.date||undefined,observacion:row.reason,recoveryWarrantyId:row.id};
    const [result]=submission.kind==="falla"?createWarrantyFallaInventario(db,actor,{items:[common]}):
      submission.kind==="previa"?createWarrantiesPrevias(db,actor,{items:[manual]}):
      submission.kind==="convert"?createWarrantiesPorImeiDesdePrevias(db,actor,{items:[manual]}):
      createWarrantiesByImeisYSinSerial(db,actor,{items:[{...common,sinImei:row.noSerial,clienteManual:row.customer,referenciaManual:row.reference}]});
    results.push(result);
    if(result.ok&&result.warrantyId)newIds.push(result.warrantyId);
  }
  return {results,newIds,recoveredIds};
};
/** Remove only rows that the server confirmed; preserve all failures and other modes. */
export const finishWarrantySubmission=(draft:WarrantyCapture,submission:IntakeSubmission,results:WarrantyItemResult[]):WarrantyCapture=>{
  const ok=new Set(results.filter(r=>r.ok).map(r=>r.imei.trim().toLowerCase()));
  const success=(imei:string)=>ok.has(imei.trim().toLowerCase());
  const next={...draft,pending:null};
  if(submission.kind==="previa"||submission.kind==="convert"){
    const p={...draft.previa};
    if(submission.source==="single"){
      if(success(p.single.imei))p.single=emptyPreviousRow();
    }else{
      p.lot=p.lot.filter(r=>!success(r.imei));
      const remaining=new Set(p.lot.map(r=>r.imei.toLowerCase()));
      const convert=new Set(p.convert.filter(s=>remaining.has(s)));
      for(const r of results)if(!r.ok&&(r.motivo_error==="errors.previaSerialInSystem"||submission.kind==="convert"))convert.add(r.imei.toLowerCase());
      p.convert=[...convert].filter(s=>remaining.has(s));
    }
    next.previa=p;
  }else{
    const group={...draft[submission.kind]};
    if(submission.source==="single"&&ok.size){group.unitId=null;group.noSerial=null;group.reason="";}
    if(submission.source==="lot"){
      group.lot=group.lot.filter(r=>!success(r.imei));
      group.observations=Object.fromEntries(Object.entries(group.observations).filter(([s])=>!success(s)));
    }
    next[submission.kind]=group;
  }
  return next;
};
