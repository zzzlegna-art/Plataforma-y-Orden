import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

export const routes = [
  { name: "Inicio / login", page: [] },
  { name: "Panel utilizable", page: ["src/pages/panel/index.tsx"] },
  { name: "Panel con gráficas", page: ["src/pages/panel/index.tsx"], extra: ["src/pages/panel/analytics-charts.tsx"] },
  { name: "Inventario", page: ["src/pages/inventario/index.tsx"] },
  { name: "Pedidos", page: ["src/pages/pedidos/index.tsx"] },
  { name: "Garantías", page: ["src/pages/garantias/index.tsx"] },
  { name: "Recepciones", page: ["src/pages/recepcion/index.tsx"] },
  { name: "Pedido rápido", page: ["src/pages/pedidos/rapido/index.tsx"] },
  { name: "Seriales (unidades)", page: ["src/pages/trazabilidad/index.tsx"], extra: ["src/pages/unidades/index.tsx"] },
  { name: "Administración (usuarios)", page: ["src/pages/administracion/index.tsx"], extra: ["src/pages/administracion/UsersTab.tsx"] },
  { name: "Administración (proveedores)", page: ["src/pages/administracion/index.tsx"], extra: ["src/pages/proveedores/index.tsx"] },
];

export const createGraph = (chunks) => {
  const byFile = new Map(chunks.map(chunk => [chunk.file, chunk]));
  const entry = chunks.filter(chunk => chunk.entry && chunk.facade === "index.html");
  if (entry.length !== 1) throw new Error("Se esperaba una entrada HTML exacta, se encontraron " + entry.length);
  const rootChunks = (source) => {
    const facades = chunks.filter(chunk => chunk.facade === source);
    const containing = chunks.filter(chunk => chunk.modules.includes(source));
    const roots = facades.length ? facades : containing;
    if (roots.length === 0) throw new Error("No existe el módulo emitido: " + source);
    return roots;
  };
  const staticFiles = (roots) => {
    const files = new Set();
    const visit = (file) => {
      if (files.has(file)) return;
      const chunk = byFile.get(file);
      if (!chunk) throw new Error("Import estático no resuelto: " + file);
      files.add(file);
      for (const imported of chunk.imports) visit(imported);
    };
    for (const chunk of [...entry, ...roots.flatMap(rootChunks)]) visit(chunk.file);
    return files;
  };
  return { staticFiles, rootChunks };
};

const openBuild = (directory) => {
  const graph = createGraph(JSON.parse(readFileSync(resolve(directory, ".vite/nexora-module-graph.json"), "utf8")));
  const sizes = new Map();
  const getSize = (file) => {
    if (!sizes.has(file)) {
      const data = readFileSync(resolve(directory, file));
      sizes.set(file, { raw: data.length, gzip: gzipSync(data).length });
    }
    return sizes.get(file);
  };
  const measure = (roots) => {
    const files = graph.staticFiles(roots);
    const totals = { raw: 0, gzip: 0, files: files.size };
    for (const file of files) {
      const size = getSize(file);
      totals.raw += size.raw;
      totals.gzip += size.gzip;
    }
    return totals;
  };
  const assertDeferred = (roots, module) => {
    const files = graph.staticFiles(roots);
    const eager = graph.rootChunks(module).filter(chunk => files.has(chunk.file));
    if (eager.length) throw new Error("Módulo que debe ser diferido en carga inicial: " + module);
  };
  return { measure, assertDeferred };
};

const main = () => {
  const [baselineDir, candidateDir] = process.argv.slice(2);
  if (!baselineDir || !candidateDir) throw new Error("Uso: node scripts/check-module-bundles.mjs baseline/dist candidate/dist");
  const baseline = openBuild(baselineDir);
  const candidate = openBuild(candidateDir);
  let totalBefore = 0;
  let totalAfter = 0;
  for (const route of routes) {
    const before = baseline.measure(route.page);
    const after = candidate.measure([...route.page, ...(route.extra ?? [])]);
    totalBefore += before.gzip;
    totalAfter += after.gzip;
    console.log("BUNDLE_PHASE_47 " + JSON.stringify({ route: route.name, before, after,
      savedGzip: before.gzip - after.gzip, reductionPct: Math.round(1000 * (before.gzip - after.gzip) / before.gzip) / 10 }));
  }
  // These modules are intentionally not in the required static graph; actual
  // browser request order can differ due to preloading and asynchronous charts.
  candidate.assertDeferred(["src/pages/panel/index.tsx"], "src/pages/panel/analytics-charts.tsx");
  candidate.assertDeferred(["src/pages/inventario/index.tsx"], "src/lib/export.ts");
  candidate.assertDeferred(["src/pages/inventario/index.tsx"], "src/lib/product-csv-import.ts");
  candidate.assertDeferred(["src/pages/pedidos/rapido/index.tsx"], "src/lib/order-excel.ts");
  candidate.assertDeferred(["src/pages/pedidos/rapido/index.tsx"], "src/lib/barcode-decoder.ts");
  candidate.assertDeferred(["src/pages/administracion/index.tsx","src/pages/administracion/UsersTab.tsx"], "src/pages/administracion/MonitoringTab.tsx");
  if (totalAfter >= totalBefore) throw new Error("No se redujo la suma de las rutas representativas.");
};
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
