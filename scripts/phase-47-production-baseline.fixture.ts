// Copied into src/lib of the exact production baseline only by the comparison workflow.
import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
import { pullDb } from "./backend";
import { buildFixture, profiles } from "./phase-47-benchmark-fixture";
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("4.7 · línea base de producción 3.7 en entorno aislado", () => {
  for (const network of profiles) {
    for (const receptionRows of [0,1350]) {
      it("mide la versión 3.7 en " + network.name + " con recepción " + receptionRows, async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
        const trace = buildFixture(mocks, network, receptionRows, true);
        const session = new AbortController();
        const start = Date.now();
        const promise = pullDb(() => undefined, session.signal);
        await vi.runAllTimersAsync();
        const db = await promise;
        const collections = new Set(trace.filter(request => request.name.startsWith("bodega_") && request.name !== "bodega_settings").map(request => request.name)).size;
        expect(collections).toBe(17);
        expect(db.units).toHaveLength(16200);
        expect(db.serialesPrevios).toHaveLength(8300);
        expect(db.receptionItems).toHaveLength(receptionRows);
        console.log("PRODUCTION_BASELINE_PHASE_47 " + JSON.stringify({
          profile: network.name, receptionRows, durationMs: Date.now() - start, requests: trace.length,
          jsonBytes: trace.reduce((n,r) => n+r.bytes,0), rows: trace.reduce((n,r) => n+r.rows,0), collections,
        }));
        session.abort();
      }, 30000);
    }
  }
});
