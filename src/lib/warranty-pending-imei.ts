import { esCodigoInterno } from "./imei";
import type { Warranty } from "./types";

/** Marcador persistente en notes: sin migraciones ni nuevos campos en Supabase. */
export const MARCA_IMEI_PENDIENTE = "NEXORA:IMEI_PENDIENTE_RECEPCION";

/** Incluye expedientes manuales antiguos que utilizaron el mismo formato de custodia. */
export const garantiaSinImeiPendiente = (
  warranty: Pick<Warranty, "notes" | "imeiManual" | "unitId">,
): boolean =>
  !warranty.unitId &&
  esCodigoInterno(warranty.imeiManual ?? "");
