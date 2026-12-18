import { test } from "node:test";
import assert from "node:assert/strict";
import { createGraph } from "./check-module-bundles.mjs";

const graph = createGraph([
  {file:"shell.js",entry:true,facade:"index.html",modules:[],imports:["shared.js"],dynamicImports:["page.js"]},
  {file:"shared.js",entry:false,facade:null,modules:[],imports:[],dynamicImports:[]},
  {file:"page.js",entry:false,facade:null,modules:["src/pages/panel/index.tsx"],imports:["shared.js"],dynamicImports:["graph.js"]},
  {file:"graph.js",entry:false,facade:"src/pages/panel/analytics-charts.tsx",modules:["src/pages/panel/analytics-charts.tsx"],imports:["shared.js"],dynamicImports:[]},
]);
test("resuelve un módulo sin fachada, suma imports estáticos una vez y excluye imports dinámicos", () => {
  assert.deepEqual([...graph.staticFiles(["src/pages/panel/index.tsx"])].sort(),["page.js","shared.js","shell.js"]);
  assert.deepEqual([...graph.staticFiles(["src/pages/panel/index.tsx","src/pages/panel/analytics-charts.tsx"])].sort(),["graph.js","page.js","shared.js","shell.js"]);
});
test("no atribuye cero bytes a fuentes ausentes", () => {
  assert.throws(() => graph.staticFiles(["src/pages/ausente.tsx"]), /No existe el módulo emitido/);
});
