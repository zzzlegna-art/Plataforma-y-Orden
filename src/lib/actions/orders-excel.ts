import type { Actor, Db, Order, Product } from "../types";
import { DomainError } from "../db";
import { errorDeImei, esCodigoInterno } from "../imei";
import { normalizarColor, variantePorColor } from "../color-variants";
import { esProductoRepuesto, mayoristaGroupDeProducto } from "../products";
import { matchesOrderReference, conditionFromReference, type OrderExcelRow } from "../order-excel-rules";
import { crearPedidoRapidoPorSeriales, previewQuickOrderUnit, type QuickOrderSerialInput } from "./orders-quick";
import { createReception, addReceptionItem, confirmReception } from "./receptions";
import { requirePermission } from "./guards";

export type NewExcelUnit = { serial: string; product: Product; condition: "nuevo" | "seminuevo"; color?: string };
export const validateNewExcelUnit = (db:Db,customerId:string,row:OrderExcelRow): NewExcelUnit => {
  const serial=row.serial.trim();
  if(!/^\d{15}$/.test(serial) || esCodigoInterno(serial) || errorDeImei(serial)) throw new DomainError("IMEI inválido: verifica los 15 dígitos y el dígito de control.");
  if(db.units.some(unit=>unit.serial.trim()===serial)) throw new DomainError("El IMEI ya existe. Actualiza y revisa su estado.");
  if(db.serialesPrevios.some(unit=>unit.serial.trim()===serial)) throw new DomainError("El IMEI figura en ventas anteriores.");
  if(db.receptionItems.some(unit=>unit.serial.trim()===serial)) throw new DomainError("El IMEI está capturado en otra recepción.");
  const condition=row.condition || conditionFromReference(row.reference);
  if(condition!=="nuevo" && condition!=="seminuevo") throw new DomainError("Selecciona Nuevo o Seminuevo.");
  if(!row.reference.trim()) throw new DomainError("Selecciona la referencia oficial para recibir.");
  const products=db.products.filter(product=>product.isActive && product.categoria==="celular" && !esProductoRepuesto(db,product) && matchesOrderReference(row.reference,product.name,product.sku,condition));
  if(products.length!==1) throw new DomainError("Referencia no encontrada o ambigua. Usa su SKU oficial.");
  const product=products[0];
  const customer=db.customers.find(item=>item.id===customerId && item.isActive);
  if(!customer) throw new DomainError("Selecciona un cliente activo.");
  if(customer.categoriaMayorista && customer.categoriaMayorista!=="ambos" && customer.categoriaMayorista!==mayoristaGroupDeProducto(db,product)) throw new DomainError("La categoría del cliente no permite esta referencia.");
  const colors=product.colorVariants??[];
  const color=variantePorColor(product,row.color || (colors.length===1?colors[0].color:undefined))?.color;
  if(colors.length && !color) throw new DomainError("Selecciona un color válido.");
  if(!colors.length && row.color) throw new DomainError("Esta referencia no tiene variantes de color.");
  return {serial,product,condition,color};
};

export const assertExistingExcelRow=(db:Db,row:OrderExcelRow):QuickOrderSerialInput=>{
  const preview=previewQuickOrderUnit(db,row.serial);
  if(!preview) throw new DomainError("El IMEI no existe en inventario.");
  if(!/^\d{15}$/.test(row.serial) || !matchesOrderReference(row.reference,preview.product.name,preview.product.sku,preview.unit.condition) || (row.condition && row.condition!==preview.unit.condition)) throw new DomainError("IMEI, referencia o condición no coincide con el inventario.");
  const variant=variantePorColor(preview.product,row.color||preview.suggestedColor);
  if(preview.colors.length && (!variant || (preview.unit.color && normalizarColor(preview.unit.color).toLowerCase()!==normalizarColor(variant.color).toLowerCase()))) throw new DomainError("Color no compatible con el inventario.");
  if(!preview.colors.length && row.color) throw new DomainError("La referencia no tiene variantes de color.");
  return {serial:preview.unit.serial,color:variant?.color};
};

/** Called only within AppProvider.run's isolated copy; one atomic server save. */
export const createIntelligentExcelOrder=(db:Db,actor:Actor,input:{customerId:string;rows:OrderExcelRow[];newSerials:string[];physicalConfirmed:boolean;recoveryOrderId?:string}):Order=>{
  requirePermission(actor,"orders.manage");requirePermission(actor,"receptions.manage");
  if(input.recoveryOrderId && db.orders.some(o=>o.id===input.recoveryOrderId)) throw new DomainError("Este borrador ya tiene un pedido. Abre el pedido existente.");
  if(!input.physicalConfirmed || !input.rows.length || input.rows.length>500) throw new DomainError("Confirma la existencia física y revisa el archivo.");
  const requestedNew=new Set(input.newSerials);
  if(!requestedNew.size) throw new DomainError("Usa la importación tradicional para equipos existentes.");
  const seen=new Set<string>();const incoming:NewExcelUnit[]=[];const entries:QuickOrderSerialInput[]=[];
  for(const row of input.rows){
    if(seen.has(row.serial)) throw new DomainError("IMEI repetido.");
    seen.add(row.serial);
    if(requestedNew.has(row.serial)){const item=validateNewExcelUnit(db,input.customerId,row);incoming.push(item);entries.push({serial:item.serial,color:item.color});}
    else entries.push(assertExistingExcelRow(db,row));
  }
  if(incoming.length!==requestedNew.size) throw new DomainError("Cambió la lista de equipos a recibir.");
  const receipt=createReception(db,actor,{reference:"Pedido desde Excel",notes:"Recepción por importación inteligente. Existencia física confirmada por el operador."});
  for(const item of incoming)addReceptionItem(db,actor,{receptionId:receipt.id,productId:item.product.id,serial:item.serial,condition:item.condition,color:item.color});
  confirmReception(db,actor,{id:receipt.id});
  const order=crearPedidoRapidoPorSeriales(db,actor,{customerId:input.customerId,serials:entries,recoveryOrderId:input.recoveryOrderId});
  receipt.reference=order.code;receipt.notes=(receipt.notes??"")+" · Pedido "+order.code;
  return order;
};
