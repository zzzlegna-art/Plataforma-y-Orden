import { describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { createDocumentExporter } from "./export-on-demand";

vi.mock("sonner", () => ({ toast: {
  loading: vi.fn(() => "notice"), dismiss: vi.fn(), error: vi.fn(),
} }));

describe("Documentos bajo demanda", () => {
  it("no importa el motor hasta solicitar una descarga y conserva sus argumentos", async () => {
    const exportPdf = vi.fn();
    const load = vi.fn(async () => ({ exportPdf }) as unknown as typeof import("./export"));
    const generate = createDocumentExporter(load);
    const options = {} as Parameters<typeof import("./export").exportPdf>[0];
    expect(load).not.toHaveBeenCalled();
    expect(await generate("exportPdf", options)).toBe(true);
    expect(exportPdf).toHaveBeenCalledWith(options);
    expect(toast.dismiss).toHaveBeenCalledWith("notice");
  });

  it("notifica una descarga fallida sin propagar un rechazo al botón", async () => {
    const generate = createDocumentExporter(async () => { throw new Error("offline"); });
    const options = {} as Parameters<typeof import("./export").exportExcel>[0];
    expect(await generate("exportExcel", options)).toBe(false);
    expect(toast.error).toHaveBeenCalled();
  });
});
