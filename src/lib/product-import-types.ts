export const MAX_PRODUCT_CSV_IMPORT_ROWS = 1_000;
export const MAX_PRODUCT_CSV_IMPORT_BYTES = 5 * 1024 * 1024;

export type ProductCsvRow = {
  rowNumber: number;
  name: string;
  sku: string;
  brand: string;
  productType: string;
  description: string;
  imageUrl: string;
  features: string;
  minStock: number;
  error?: string;
};

export type ProductCsvImportErrorCode = "empty" | "missing_name_column" | "too_many" | "malformed";

export class ProductCsvImportError extends Error {
  constructor(readonly code: ProductCsvImportErrorCode, message: string) {
    super(message);
    this.name = "ProductCsvImportError";
  }
}

