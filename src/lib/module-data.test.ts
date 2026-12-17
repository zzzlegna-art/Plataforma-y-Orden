import { describe, expect, it } from "vitest";
import { emptyDb } from "./db";
import { getDashboard } from "./selectors";
import { collectionLoaded, collectionInScope, DEFERRED_COLLECTIONS, initialDownloadScope, mergeDeferredCollections } from "./module-data";

describe("alcance de datos por módulo", () => {
  it("difiere solo las colecciones no consumidas por el panel", () => {
    expect(DEFERRED_COLLECTIONS).toEqual(["receptionItems","serialesPrevios","users","auditLogs"]);
    for (const name of DEFERRED_COLLECTIONS) {
      expect(collectionLoaded("panel",name)).toBe(false);
      expect(collectionInScope("deferred",name)).toBe(true);
      expect(collectionLoaded("full",name)).toBe(true);
    }
    for (const name of ["units","movements","warrantyEvents","orders","orderItemUnits","receptions","products"] as const) {
      expect(collectionInScope("panel",name)).toBe(true);
      expect(collectionLoaded("panel",name)).toBe(true);
    }
  });
  it("mantiene las cifras del panel y no pisa datos actuales al unir las colecciones diferidas", () => {
    const base = emptyDb();
    base.units.push({ id:"u", productId:"p", serial:"351000000000001", condition:"nuevo", status:"en_bodega", receivedAt:"2026-12-01", createdBy:"" });
    base.products.push({id:"p",sku:"P",name:"Producto",minStock:0,isActive:true,createdAt:"2026-12-01",updatedAt:"2026-12-01"});
    const missing = emptyDb();
    // Sentinels verify exactly which collection references are replaced without requiring unrelated domain fixtures.
    for (const name of DEFERRED_COLLECTIONS) (missing[name] as unknown[]).push({id:"deferred-"+name});
    const merged = mergeDeferredCollections(base,missing);
    expect(getDashboard(merged)).toEqual(getDashboard(base));
    expect(getDashboard(merged).kpis.available).toBe(1);
    expect(merged.units).toBe(base.units);
    expect(merged.settings).toBe(base.settings);
    for (const name of DEFERRED_COLLECTIONS) expect(merged[name]).toBe(missing[name]);
  });
  it("evita una descarga por etapas en enlaces directos operativos", () => {
    expect(initialDownloadScope("/panel")).toBe("panel");
    expect(initialDownloadScope("/login")).toBe("panel");
    expect(initialDownloadScope("/")).toBe("panel");
    expect(initialDownloadScope("/pedidos/rapido")).toBe("full");
    expect(initialDownloadScope("/seriales")).toBe("full");
  });
});
