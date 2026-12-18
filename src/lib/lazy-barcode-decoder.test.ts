import { describe, expect, it, vi } from "vitest";
import { createLazyBarcodeDecoder } from "./lazy-barcode-decoder";

const canvas = {} as HTMLCanvasElement;
describe("Lector de cámara bajo demanda", () => {
  it("no carga el motor hasta el primer fotograma y reutiliza el lector", async () => {
    const decode = vi.fn(() => "123");
    const createBarcodeDecoder = vi.fn(() => decode);
    const load = vi.fn(async () => ({ createBarcodeDecoder }));
    const read = createLazyBarcodeDecoder(() => true, vi.fn(), load);
    expect(load).not.toHaveBeenCalled();
    expect(await read(canvas)).toBe("123");
    expect(await read(canvas)).toBe("123");
    expect(load).toHaveBeenCalledTimes(1);
    expect(createBarcodeDecoder).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it("ignora la descarga cuando se cierra la cámara", async () => {
    let active = true;
    const createBarcodeDecoder = vi.fn(() => vi.fn(() => "123"));
    const load = vi.fn(async () => { active = false; return { createBarcodeDecoder }; });
    const read = createLazyBarcodeDecoder(() => active, vi.fn(), load);
    expect(await read(canvas)).toBeNull();
    expect(createBarcodeDecoder).not.toHaveBeenCalled();
  });

  it("notifica un fallo una sola vez y deja continuar la captura manual", async () => {
    const notify = vi.fn();
    const load = vi.fn(async () => { throw new Error("offline"); });
    const read = createLazyBarcodeDecoder(() => true, notify, load);
    expect(await read(canvas)).toBeNull();
    expect(await read(canvas)).toBeNull();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
