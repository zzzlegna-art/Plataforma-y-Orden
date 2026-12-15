import type { Product, UnitCondition } from "@/lib/types";

export type ImageOrderRow = {
  source: string; reference: string; quantity: number; condition: UnitCondition | "";
  productId: string; color: string; colorHint: string;
};
export const normalizeImageOrderText = (value: string) => value.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const productKey = (value: string) => normalizeImageOrderText(value)
  .replace(/^apple\s+/, "").replace(/\b(\d+)\s*(gb|tb)\b/g, "$1$2")
  .replace(/\b(\d+)\s*pm\b/g, "$1 pro max").replace(/\b(\d+)\s*pro\s*max\b/g, "$1 pro max");
const colorKey = (value: string) => {
  const k = normalizeImageOrderText(value);
  return ({ black:"negro", blue:"azul", burgundy:"borgona", white:"blanco", silver:"plata", green:"verde", red:"rojo", purple:"morado", pink:"rosado", gold:"dorado", glacier:"glacier" } as Record<string,string>)[k] ?? k;
};

export function matchImageOrderRow(row: ImageOrderRow, products: Product[]): ImageOrderRow {
  const active = products.filter(p => p.isActive);
  const exact = active.filter(p => productKey(p.name) === productKey(row.reference) || productKey(p.sku) === productKey(row.reference));
  if (exact.length === 1) return {...row, productId: exact[0].id, color:"", colorHint:""};
  const capacity = row.reference.match(/^(.+?\b\d+\s*(?:GB|TB))\s+(.+)$/i);
  if (!capacity) return row;
  const candidates = active.filter(p => productKey(p.name) === productKey(capacity[1]) || productKey(p.sku) === productKey(capacity[1]));
  if (candidates.length !== 1) return {...row, colorHint:capacity[2]};
  const colors = candidates[0].colorVariants?.filter(v => colorKey(v.color) === colorKey(capacity[2])) ?? [];
  return {...row, productId:candidates[0].id, color:colors.length === 1 ? colors[0].color : "", colorHint:capacity[2]};
}

export function parseImageOrder(text: string, products: Product[] = []) {
  const rows: ImageOrderRow[] = [];
  const warnings: string[] = [];
  let customer = "", condition: UnitCondition | "" = "", expected: number | null = null, pending = "";
  const add = (reference: string, quantity: number) => {
    rows.push(matchImageOrderRow({ source:reference, reference, quantity, condition, productId:"", color:"", colorHint:"" }, products));
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[|│]/g," ").trim().replace(/\s+/g," ");
    if (!line || /^[\W_]+$/.test(line)) continue;
    const key = normalizeImageOrderText(line);
    const header = line.match(/\breferencias?[\s_-]*(usados?|seminuevos?|nuevos?)\b(.*)$/i) ?? line.match(/^(usados?|seminuevos?|nuevos?)\b(.*)$/i);
    if (header) {
      if (pending) { warnings.push("Sin cantidad: "+pending); pending=""; }
      condition = /^nuevo/i.test(header[1]) ? "nuevo" : "seminuevo";
      const tail=header[2].replace(/^[\s:;_-]+/,"").trim();
      if (tail && !customer) customer=tail;
      continue;
    }
    const total = key.match(/^total(?: unidades)? (\d+)$/);
    if (total) { expected=Number(total[1]); continue; }
    if (/^\d+$/.test(line)) {
      if (pending) { add(pending,Number(line)); pending=""; }
      else if (rows.length) expected=Number(line);
      else warnings.push("Número sin referencia: "+line);
      continue;
    }
    const parsed = line.match(/^(.+?\D)\s+(\d+)\s*$/);
    if (parsed && /\d+\s*(?:gb|tb)\b/i.test(parsed[1])) {
      if (pending) { warnings.push("Sin cantidad: "+pending); pending=""; }
      add(parsed[1].trim(), Number(parsed[2])); continue;
    }
    if (/\d+\s*(?:gb|tb)\b/i.test(line)) {
      if (pending) warnings.push("Sin cantidad: "+pending);
      pending=line; continue;
    }
    if (!rows.length && !pending && !customer && /^[\p{L}\s-]+$/u.test(line)) { customer=line; continue; }
    warnings.push("Texto no interpretado: "+line);
  }
  if (pending) warnings.push("Sin cantidad: "+pending);
  return {rows, customer, expected, warnings};
}

export function findImageOrderCustomer<T extends {id:string;name:string;isActive:boolean}>(hint:string, customers:T[]) {
  const key=normalizeImageOrderText(hint);
  if (!key) return "";
  const matches=customers.filter(c => c.isActive && normalizeImageOrderText(c.name)===key);
  return matches.length===1 ? matches[0].id : "";
}

export function imageOrderLines(rows: ImageOrderRow[], products: Product[]) {
  const merged = new Map<string,{productId:string;quantity:number;condition:UnitCondition;color?:string}>();
  for(const row of rows) {
    const product=products.find(p=>p.id===row.productId && p.isActive);
    if (!product || !row.condition || !Number.isSafeInteger(row.quantity) || row.quantity<=0) throw new Error("Revisa todas las referencias, condiciones y cantidades.");
    if (row.colorHint && !row.color) throw new Error("Confirma los colores detectados.");
    if (row.color && !product.colorVariants?.some(v=>v.color===row.color)) throw new Error("Color no válido.");
    if (product.categoria==="repuesto" && row.condition!=="nuevo") throw new Error("Los repuestos se registran como nuevos.");
    const key=JSON.stringify([row.productId,row.condition,row.color]);
    const prev=merged.get(key);
    if(prev) prev.quantity+=row.quantity;
    else merged.set(key,{productId:row.productId,quantity:row.quantity,condition:row.condition,color:row.color||undefined});
  }
  if (!merged.size || [...merged.values()].some(r=>!Number.isSafeInteger(r.quantity))) throw new Error("No hay líneas válidas.");
  return [...merged.values()];
}
