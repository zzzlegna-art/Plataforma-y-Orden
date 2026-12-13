import { describe, expect, it, vi } from "vitest";

import {
  getProductImageExtension,
  createCatalogImageLoader,
  PRODUCT_IMAGE_CACHE_CONTROL,
  MAX_PRODUCT_IMAGE_BYTES,
  validateProductImageFile,
} from "./product-image";

describe("validación de fotografías de productos", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])("acepta el formato %s", (type) => {
    expect(validateProductImageFile({ type, size: 1024 })).toBeUndefined();
  });

  it("acepta el tamaño máximo permitido", () => {
    expect(validateProductImageFile({ type: "image/jpeg", size: MAX_PRODUCT_IMAGE_BYTES })).toBeUndefined();
  });

  it("rechaza SVG, GIF y otros formatos no admitidos", () => {
    expect(validateProductImageFile({ type: "image/svg+xml", size: 1024 })).toBe("invalid_type");
    expect(validateProductImageFile({ type: "image/gif", size: 1024 })).toBe("invalid_type");
  });

  it("rechaza fotografías mayores de 5 MB", () => {
    expect(validateProductImageFile({ type: "image/png", size: MAX_PRODUCT_IMAGE_BYTES + 1 })).toBe("too_large");
  });

  it("mantiene extensiones coherentes con el MIME al subir la imagen", () => {
    expect(getProductImageExtension("image/jpeg")).toBe("jpg");
    expect(getProductImageExtension("image/png")).toBe("png");
    expect(getProductImageExtension("image/webp")).toBe("webp");
  });
});

describe("caché de fotografías y exportaciones", () => {
  it("conserva un día de caché para URL de fotos nuevas", () => {
    expect(PRODUCT_IMAGE_CACHE_CONTROL).toBe("86400");
  });
  it("deduplica URL simultáneas y posteriores de una exportación", async () => {
    const download = vi.fn().mockResolvedValue("data:image/jpeg;base64,abc");
    const load = createCatalogImageLoader(download);
    const first = load("https://example.com/a.png");
    expect(load("https://example.com/a.png")).toBe(first);
    expect(await first).toBe("data:image/jpeg;base64,abc");
    expect(await load("https://example.com/a.png")).toBe("data:image/jpeg;base64,abc");
    expect(download).toHaveBeenCalledTimes(1);
  });
  it("permite reintentar errores y no consulta URLs ausentes", async () => {
    const download = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue("ok");
    const load = createCatalogImageLoader(download);
    expect(await load()).toBeNull();
    expect(await load("a")).toBeNull();
    expect(await load("a")).toBe("ok");
    expect(download).toHaveBeenCalledTimes(2);
  });
  it("no reutiliza datos entre exportaciones ni mezcla fotos distintas", async () => {
    const download = vi.fn(async (url: string) => url);
    const first = createCatalogImageLoader(download);
    expect(await first("a")).toBe("a");
    expect(await first("b")).toBe("b");
    expect(await createCatalogImageLoader(download)("a")).toBe("a");
    expect(download).toHaveBeenCalledTimes(3);
  });
});
