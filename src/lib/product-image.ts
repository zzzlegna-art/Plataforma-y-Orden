export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;

export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type ProductImageValidationError = "invalid_type" | "too_large";

export const validateProductImageFile = (
  file: Pick<File, "type" | "size">,
): ProductImageValidationError | undefined => {
  if (!(PRODUCT_IMAGE_TYPES as readonly string[]).includes(file.type)) return "invalid_type";
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) return "too_large";
  return undefined;
};

export const getProductImageExtension = (type: string): "jpg" | "png" | "webp" => {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return "jpg";
};

// Cada nueva foto usa un UUID y upsert:false: el contenido de una URL no se reemplaza.
// Una edición crea otra URL, sin depender de que expire la caché del navegador.
export const PRODUCT_IMAGE_CACHE_CONTROL = "86400";

/** Deduplica descargas únicamente dentro de una exportación. Los fallos se pueden reintentar. */
export const createCatalogImageLoader = (load: (url: string) => Promise<string | null>) => {
  const pending = new Map<string, Promise<string | null>>();
  return (url?: string): Promise<string | null> => {
    if (!url) return Promise.resolve(null);
    const existing = pending.get(url);
    if (existing) return existing;
    const request = Promise.resolve().then(() => load(url)).catch(() => null).then(result => {
      if (!result) pending.delete(url);
      return result;
    });
    pending.set(url, request);
    return request;
  };
};
