import { build } from "vite";
import { relative, resolve, sep } from "node:path";

const root = resolve(process.cwd());
const local = (id) => {
  if (!id || id.startsWith("\0")) return null;
  const path = relative(root, id.split("?")[0]).split(sep).join("/");
  return path === "index.html" || path.startsWith("src/") ? path : null;
};

// Use Rollup's emitted chunk graph, not the optional manifest facade keys.
// This metadata is generated only in validation builds.
await build({
  plugins: [{
    name: "nexora-validation-module-graph",
    apply: "build",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter(chunk => chunk.type === "chunk").map(chunk => ({
        file: chunk.fileName,
        entry: chunk.isEntry,
        facade: local(chunk.facadeModuleId),
        modules: [...new Set(chunk.moduleIds.map(local).filter(Boolean))].sort(),
        imports: chunk.imports,
        dynamicImports: chunk.dynamicImports,
      }));
      this.emitFile({ type: "asset", fileName: ".vite/nexora-module-graph.json", source: JSON.stringify(chunks) });
    },
  }],
  build: { manifest: true, reportCompressedSize: false },
});
