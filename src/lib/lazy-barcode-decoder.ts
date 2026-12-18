type Decoder = (canvas: HTMLCanvasElement) => string | null;
type Loader = () => Promise<{ createBarcodeDecoder: () => Decoder }>;

/** Una sola descarga por sesión de cámara; no se inicia al renderizar el campo de IMEI. */
export const createLazyBarcodeDecoder = (
  isActive: () => boolean,
  onUnavailable: () => void,
  load: Loader = () => import("./barcode-decoder"),
) => {
  let pending: Promise<Decoder | null> | undefined;
  return async (canvas: HTMLCanvasElement): Promise<string | null> => {
    if (!isActive()) return null;
    pending ??= Promise.resolve().then(load).then(
      (module) => isActive() ? module.createBarcodeDecoder() : null,
    ).catch(() => {
      if (isActive()) onUnavailable();
      return null;
    });
    const decoder = await pending;
    return isActive() && decoder ? decoder(canvas) : null;
  };
};
