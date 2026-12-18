import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

const routes = [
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

const openBuild = (directory) => {
  const manifest = JSON.parse(readFileSync(resolve(directory, ".vite/manifest.json"), "utf8"));
  const sizes = new Map();
  const getSize = (file) => {
    if (!sizes.has(file)) {
      const data = readFileSync(resolve(directory, file));
      sizes.set(file, { raw: data.length, gzip: gzipSync(data).length });
    }
    return sizes.get(file);
  };
  const measure = (roots) => {
    const visited = new Set();
    const files = new Set();
    const visit = (key) => {
      if (visited.has(key)) return;
      visited.add(key);
      const chunk = manifest[key];
      if (!chunk) throw new Error("Falta la entrada en el manifiesto: " + key);
      if (/\.m?js$/.test(chunk.file)) files.add(chunk.file);
      for (const dependency of chunk.imports ?? []) visit(dependency);
    };
    for (const key of ["index.html", ...roots]) visit(key);
    const totals = { raw: 0, gzip: 0, files: files.size };
    for (const file of files) {
      const size = getSize(file);
      totals.raw += size.raw;
      totals.gzip += size.gzip;
    }
    return totals;
  };
  return { measure };
};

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
  console.log("BUNDLE_PHASE_46 " + JSON.stringify({ route: route.name, before, after,
    savedGzip: before.gzip - after.gzip, reductionPct: Math.round(1000 * (before.gzip - after.gzip) / before.gzip) / 10 }));
}
if (totalAfter >= totalBefore) throw new Error("No se redujo la suma de las rutas representativas.");
