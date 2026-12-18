import type { Db } from "./types";

export type DataCoverage = "none" | "panel" | "full";
export type DownloadScope = "full" | "panel" | "deferred";
export type DataCollection = Exclude<keyof Db, "version" | "settings">;

// Everything consumed by the dashboard, its selectors, exports and shell remains loaded.
// The operational model is still atomic before any write; none of these are treated as empty.
export const DEFERRED_COLLECTIONS = ["receptionItems", "serialesPrevios", "users", "auditLogs"] as const satisfies readonly DataCollection[];
const deferred = new Set<DataCollection>(DEFERRED_COLLECTIONS);
export function collectionInScope(scope: DownloadScope, collection: DataCollection): boolean {
  return scope === "full" || (scope === "deferred" ? deferred.has(collection) : !deferred.has(collection));
}
export const collectionLoaded = (coverage: DataCoverage, collection: DataCollection | "settings") =>
  coverage === "full" || (coverage === "panel" && (collection === "settings" || !deferred.has(collection)));

/** An operational deep link should not pay for two sequential downloads. */
export function initialDownloadScope(pathname: string): "panel" | "full" {
  return ["/", "/login", "/panel"].includes(pathname.replace(/\/$/, "") || "/") ? "panel" : "full";
}

/** Only verified deferred collections may replace values in the existing panel snapshot. */
export function mergeDeferredCollections(base: Db, loaded: Db): Db {
  return { ...base, receptionItems: loaded.receptionItems, serialesPrevios: loaded.serialesPrevios,
    users: loaded.users, auditLogs: loaded.auditLogs };
}
