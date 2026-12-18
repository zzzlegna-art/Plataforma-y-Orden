import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from "@zxing/library";

const HINTS = new Map<DecodeHintType, unknown>();
HINTS.set(DecodeHintType.POSSIBLE_FORMATS, [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
]);
// Busca más a fondo en cada fotograma (mejora la lectura en bodega/local).
HINTS.set(DecodeHintType.TRY_HARDER, true);

/** Lee un código de barras desde un canvas con ZXing; null si no hay ninguno legible. */
const decodeCanvas = (reader: MultiFormatReader, canvas: HTMLCanvasElement): string | null => {
  try {
    const bitmap = new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)));
    return reader.decode(bitmap, HINTS).getText();
  } catch {
    return null;
  } finally {
    reader.reset();
  }
};

export const createBarcodeDecoder = () => {
  const reader = new MultiFormatReader();
  return (canvas: HTMLCanvasElement) => decodeCanvas(reader, canvas);
};
