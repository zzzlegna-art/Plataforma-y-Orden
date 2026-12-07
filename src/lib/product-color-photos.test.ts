import { describe, expect, it } from "vitest";
import { coverPhotoVariant, imageForVariant, inventoryProductPhoto, moveCoverToFront, swatchForVariant, verifyVariantPhotoUrls } from "./product-color-photos";
import { createProduct, updateProduct } from "./actions/catalogs";
import { emptyDb } from "./db";
import type { Actor } from "./types";

const admin: Actor = { id: "admin", email: "admin@example.test", fullName: "Admin", role: "admin" };
const blanco = { color: "Blanco", cost: 3840000, price: 4400000, imageUrl: "https://example.org/blanco.webp", swatchHex: "#fefefe" };
const azul = { color: "Azul", cost: 3700000, price: 4200000, imageUrl: "https://example.org/azul.webp", swatchHex: "#2769ba" };

describe("fotografías opcionales por color", () => {
  it("conserva una sola referencia y la fotografía principal con sus dos imágenes", () => {
    const db = emptyDb();
    const product = createProduct(db, admin, {
      sku: "IP17PM-256", name: "iPhone 17 Pro Max 256 GB", categoria: "celular",
      price: 0, cost: 0, minStock: 0,
      imageUrl: "https://example.org/principal.webp",
      colorVariants: [blanco, azul],
    });
    expect(db.products).toHaveLength(1);
    expect(product.imageUrl).toBe("https://example.org/principal.webp");
    expect(product.colorVariants?.map((variant) => variant.imageUrl)).toEqual([
      "https://example.org/blanco.webp", "https://example.org/azul.webp",
    ]);
    expect(imageForVariant(product.imageUrl, product.colorVariants?.[0])).toBe(blanco.imageUrl);
    expect(imageForVariant(product.imageUrl, product.colorVariants?.[1])).toBe(azul.imageUrl);
    expect(imageForVariant(product.imageUrl)).toBe(product.imageUrl);
  });

  it("prioriza una foto real de variante aunque exista foto general", () => {
    expect(inventoryProductPhoto(undefined, [blanco, azul])).toBe(blanco.imageUrl);
    expect(inventoryProductPhoto("https://example.org/principal.webp", [blanco, azul]))
      .toBe(blanco.imageUrl);
    expect(inventoryProductPhoto("https://example.org/principal.webp", [])).toBe("https://example.org/principal.webp");
    expect(inventoryProductPhoto("https://example.org/principal.webp", [{ imageUrl: undefined }])).toBe("https://example.org/principal.webp");
    expect(inventoryProductPhoto(undefined, [{ imageUrl: undefined }]))
      .toBeUndefined();
  });

  it("muestra la imagen principal cuando un color no tiene foto", () => {
    const base = "https://example.org/principal.webp";
    expect(imageForVariant(base, { color: "Borgoña", cost: 0, price: 0 })).toBe(base);
  });

  it("conserva imágenes y tarifas existentes al editar el mismo modelo", () => {
    const db = emptyDb();
    const product = createProduct(db, admin, {
      sku: "IP17PM-256", name: "iPhone", categoria: "celular",
      price: 0, cost: 0, minStock: 0,
      imageUrl: "https://example.org/principal.webp",
      colorVariants: [blanco, azul],
    });
    const result = updateProduct(db, admin, {
      id: product.id, sku: product.sku, name: product.name,
      categoria: product.categoria, price: 0, cost: 0, minStock: 0,
      colorVariants: [{ ...blanco, price: 4500000 }, azul],
    });
    expect(result.colorVariants?.[0]).toMatchObject({ imageUrl: blanco.imageUrl });
    expect(result.colorVariants?.[0]).not.toHaveProperty("price");
    expect(result.colorVariants?.[0]).not.toHaveProperty("cost");
    expect(result.imageUrl).toBe("https://example.org/principal.webp");
  });

  it("verifica URLs y muestras recibidas de Supabase antes de cerrar el formulario", () => {
    expect(verifyVariantPhotoUrls([blanco, azul], [azul, blanco])).toBe(true);
    expect(verifyVariantPhotoUrls([blanco, azul], [
      { ...blanco, imageUrl: undefined }, azul,
    ])).toBe(false);
    expect(verifyVariantPhotoUrls([blanco, azul], [{ ...blanco, swatchHex: "#000000" }, azul])).toBe(false);
  });

  it("interpreta tonos comerciales y permite escoger una muestra exacta", () => {
    expect(swatchForVariant({ color: "Blanco" })).toBe("#ffffff");
    expect(swatchForVariant({ color: "Borgoña" })).toBe("#752b4a");
    expect(swatchForVariant({ color: "Azul", swatchHex: "#448aff" })).toBe("#448aff");
  });
});

describe("portada automática y elección de color",()=>{
  it("permite elegir una portada sin duplicar archivos ni cambiar las variantes",()=>{
    const source=[blanco,azul];
    const selected=moveCoverToFront(source,1);
    expect(coverPhotoVariant(selected)?.color).toBe("Azul");
    expect(inventoryProductPhoto("https://example.org/general.webp",selected)).toBe(azul.imageUrl);
    expect(source[0]).toBe(blanco);
    expect(selected).toEqual([azul,blanco]);
  });
  it("omite fotos vacías o fallidas y conserva el respaldo general",()=>{
    const base="https://example.org/general.webp";
    expect(inventoryProductPhoto(base,[{imageUrl:" "},blanco,azul],[blanco.imageUrl])).toBe(azul.imageUrl);
    expect(inventoryProductPhoto(base,[blanco,azul],[blanco.imageUrl,azul.imageUrl])).toBe(base);
    expect(inventoryProductPhoto(base,[],[base])).toBeUndefined();
  });
});
