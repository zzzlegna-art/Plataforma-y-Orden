import { describe, expect, it } from "vitest";
import { parseImageOrder, imageOrderLines, findImageOrderCustomer } from "./image-order";
import type { Actor, Product } from "./types";
import { createOrder, serializarImeiPedido } from "./actions/orders";
import { emptyDb } from "./db";

const product = (id:string,name:string,colors:string[]=[]):Product => ({
  id,name,sku:id,isActive:true,categoria:"celular",
  colorVariants:colors.map(color=>({color})),
} as Product);

describe("pedido desde imagen",()=>{
  it("lee encabezados, cantidades, condiciones, colores y total sin consultar stock",()=>{
    const products=[product("a","Apple iPhone 12 128 GB"),product("b","Apple iPhone 17 Pro Max 256 GB",["Azul","Negro"])];
    const text="REFERENCIA_USADOS CLIENTE EJEMPLO\nApple iPhone 12 128 GB 95\nREFERENCIA_NUEVOS\nApple iPhone 17 Pro Max 256 GB BLUE 30\nApple iPhone 17 Pro Max 256 GB BLACK 25\n150";
    const parsed=parseImageOrder(text,products);
    expect(parsed.customer).toBe("CLIENTE EJEMPLO");
    expect(parsed.expected).toBe(150);
    expect(parsed.warnings).toEqual([]);
    expect(imageOrderLines(parsed.rows,products)).toEqual([
      {productId:"a",quantity:95,condition:"seminuevo",color:undefined},
      {productId:"b",quantity:30,condition:"nuevo",color:"Azul"},
      {productId:"b",quantity:25,condition:"nuevo",color:"Negro"},
    ]);
  });
  it("no confunde Pro y Pro Max y deja coincidencias dudosas sin resolver",()=>{
    const products=[product("a","Apple iPhone 13 Pro Max 128 GB")];
    const result=parseImageOrder("USADOS\nApple iPhone 13 Pro 128GB 10",products);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].productId).toBe("");
    expect(()=>imageOrderLines(result.rows,products)).toThrow();
  });
  it("reconoce cantidades en líneas separadas y exige resolver colores no registrados",()=>{
    const products=[product("a","Apple iPhone 17 Pro 256 GB",["Azul"])];
    const result=parseImageOrder("NUEVOS\nApple iPhone 17 Pro 256 GB RED\n15\n15",products);
    expect(result.expected).toBe(15);
    expect(result.rows[0].colorHint).toBe("RED");
    expect(()=>imageOrderLines(result.rows,products)).toThrow();
  });
  it("no elige automáticamente clientes ambiguos o inactivos",()=>{
    expect(findImageOrderCustomer("cliente",[{id:"1",name:"Cliente",isActive:true},{id:"2",name:"Cliente",isActive:true}])).toBe("");
    expect(findImageOrderCustomer("cliente",[{id:"1",name:"Cliente",isActive:false}])).toBe("");
  });
});

describe("pedido de 150 unidades basado en una tabla de captura",()=>{
  const used = [
    ["12 128 GB",5],["13 128 GB",10],["13 Pro 256 GB",10],
    ["13 Pro Max 128 GB",10],["13 Pro Max 256 GB",10],["14 128 GB",10],
    ["14 Pro Max 256 GB",5],["15 Pro 128 GB",5],["15 Pro 256 GB",5],
    ["15 Pro Max 256 GB",20],["17 Pro 256 GB",5],
  ] as const;
  const newer = [
    ["16 128 GB",10],["17 Pro 256 GB",15],["17 Pro Max 256 GB AZUL",10],
    ["18 Pro Max 256 GB BURGUNDY",10],["18 Pro Max 256 GB GLACIER",5],
    ["18 Pro Max 256 GB BLACK",5],
  ] as const;
  const catalog = Array.from(new Set([...used,...newer].map(([name])=>name.replace(/ (AZUL|BURGUNDY|GLACIER|BLACK)$/,""))))
    .map((name,i)=>product(String(i+1),"Apple iPhone "+name,name.startsWith("18 Pro Max")?["Borgoña","Glacier","Negro"]:name.startsWith("17 Pro Max")?["Azul"]:[]));
  const raw = [
    "po. REFERENCIA _USADOS     CLIENTE EJEMPLO",
    ...used.map(([name,quantity])=>"Apple iPhone "+name+"    |    "+quantity),
    "REFERENCIA_NUEVOS",
    ...newer.map(([name,quantity])=>"Apple iPhone "+name+"    |    "+quantity),
    "150",
  ].join("\n");

  it("reconoce las 17 líneas, separa los 95 seminuevos de los 55 nuevos y conserva los colores",()=>{
    const parsed=parseImageOrder(raw,catalog);
    expect(parsed.customer).toBe("CLIENTE EJEMPLO");
    expect(parsed.expected).toBe(150);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.rows).toHaveLength(17);
    expect(parsed.rows.filter(r=>r.condition==="seminuevo").reduce((n,r)=>n+r.quantity,0)).toBe(95);
    expect(parsed.rows.filter(r=>r.condition==="nuevo").reduce((n,r)=>n+r.quantity,0)).toBe(55);
    const lines=imageOrderLines(parsed.rows,catalog);
    expect(lines).toHaveLength(17);
    expect(lines.map(l=>l.color).filter(Boolean)).toEqual(["Azul","Borgoña","Glacier","Negro"]);
  });

  it("crea el pedido completo sin unidades disponibles, pero conserva el control de IMEI",()=>{
    const db=emptyDb();
    const actor:Actor={id:"admin-test",email:"admin@example.test",fullName:"Prueba",role:"admin"};
    db.products.push(...catalog);
    db.customers.push({id:"customer-test",name:"CLIENTE EJEMPLO",isActive:true,createdAt:"2026-01-01T00:00:00Z"});
    const lines=imageOrderLines(parseImageOrder(raw,db.products).rows,db.products);
    const order=createOrder(db,actor,{customerId:"customer-test",lineas:lines});
    expect(order.status).toBe("en_preparacion");
    expect(db.orderItems).toHaveLength(17);
    expect(db.orderItems.reduce((n,l)=>n+l.quantity,0)).toBe(150);
    expect(db.units).toHaveLength(0);
    expect(db.orderItemUnits).toHaveLength(0);
    expect(db.movements).toHaveLength(0);
    expect(()=>serializarImeiPedido(db,actor,{orderId:order.id,imei:"000000000000000"})).toThrow();
    expect(db.orderItemUnits).toHaveLength(0);
  });
});
