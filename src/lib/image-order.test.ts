import { describe, expect, it } from "vitest";
import { parseImageOrder, imageOrderLines, findImageOrderCustomer } from "./image-order";
import type { Product } from "./types";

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
