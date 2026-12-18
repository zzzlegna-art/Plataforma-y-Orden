import { toast } from "sonner";
export { exportSubtitle, exportCompanyName, exportSubtitleEquipos, exportSubtitlePedidos } from "./export-meta";
export type { CatalogExportProgress, WarrantyCard } from "./export";

type Engine = typeof import("./export");
type Command = "exportPdf" | "exportExcel" | "exportOrderSerialRelationPdf" | "exportPedidosHistorialPdf" | "exportPedidosHistorialExcel" | "exportWarrantyPdf";
type Loader = () => Promise<Engine>;

/**
 * Los informes de descarga inmediata se disparan desde botones. Mostramos
 * progreso durante la primera carga y convertimos un fallo de importación o
 * generación en un error recuperable, nunca en una descarga silenciosa.
 */
export const createDocumentExporter = (load: Loader = () => import("./export")) =>
  async <K extends Command>(name: K, options: Parameters<Engine[K]>[0]): Promise<boolean> => {
    const notice = toast.loading("Preparando documento…");
    try {
      const engine = await load();
      // La clave y los argumentos se validan juntos al llamar esta función.
      const generate = engine[name] as (value: Parameters<Engine[K]>[0]) => unknown;
      await generate(options);
      toast.dismiss(notice);
      return true;
    } catch {
      toast.error("No se pudo generar el documento. Inténtalo nuevamente.", { id: notice });
      return false;
    }
  };

const generate = createDocumentExporter();
export const exportPdf = (options: Parameters<Engine["exportPdf"]>[0]) => generate("exportPdf", options);
export const exportExcel = (options: Parameters<Engine["exportExcel"]>[0]) => generate("exportExcel", options);
export const exportOrderSerialRelationPdf = (options: Parameters<Engine["exportOrderSerialRelationPdf"]>[0]) => generate("exportOrderSerialRelationPdf", options);
export const exportPedidosHistorialPdf = (options: Parameters<Engine["exportPedidosHistorialPdf"]>[0]) => generate("exportPedidosHistorialPdf", options);
export const exportPedidosHistorialExcel = (options: Parameters<Engine["exportPedidosHistorialExcel"]>[0]) => generate("exportPedidosHistorialExcel", options);
export const exportWarrantyPdf = (options: Parameters<Engine["exportWarrantyPdf"]>[0]) => generate("exportWarrantyPdf", options);
export const exportProductCatalogPdf = async (options: Parameters<Engine["exportProductCatalogPdf"]>[0]) => (await import("./export")).exportProductCatalogPdf(options);
export const exportProductCatalogExcel = async (options: Parameters<Engine["exportProductCatalogExcel"]>[0]) => (await import("./export")).exportProductCatalogExcel(options);
