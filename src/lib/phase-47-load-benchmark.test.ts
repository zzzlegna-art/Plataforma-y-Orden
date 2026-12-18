import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc },
}));

import { pullDb } from "./backend";
import { mergeDeferredCollections, type DownloadScope } from "./module-data";
import { createStartupDiagnostics } from "./startup-diagnostics";

import { buildFixture, profiles, type Trace } from "./phase-47-benchmark-fixture";

const measure = async (scope: DownloadScope, trace: Trace[], session: AbortController) => {
  const start = Date.now();
  const first = trace.length;
  const diagnostic = createStartupDiagnostics(() => Date.now());
  const loading = pullDb(() => undefined, session.signal, diagnostic.recorder(), scope);
  await vi.runAllTimersAsync();
  const db = await loading;
  const requests = trace.slice(first);
  return { db, requests, stats: {
    durationMs: Date.now() - start,
    requests: requests.length,
    jsonBytes: requests.reduce((n, item) => n + item.bytes, 0),
    rows: requests.reduce((n, item) => n + item.rows, 0),
    collections: diagnostic.summary().filter(sample => sample.stage.startsWith("collection:")).length,
  } };
};

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe("4.7 · comparación reproducible de descarga inicial y ampliación", () => {
  for (const network of profiles) {
    for (const receptionRows of [0, 1350]) {
      it("mide " + network.name + " con recepción de " + receptionRows + " filas sintéticas", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
        const fullTrace = buildFixture(mocks, network, receptionRows);
        const complete = await measure("full", fullTrace, new AbortController());
        const trace = buildFixture(mocks, network, receptionRows);
        const session = new AbortController();
        const panel = await measure("panel", trace, session);
        const deferred = await measure("deferred", trace, session);

        expect(complete.stats.collections).toBe(17);
        expect(panel.stats.collections).toBe(13);
        expect(deferred.stats.collections).toBe(4);
        expect(panel.stats.requests).toBeLessThan(complete.stats.requests);
        expect(panel.stats.jsonBytes).toBeLessThan(complete.stats.jsonBytes);
        expect(panel.stats.durationMs).toBeLessThan(complete.stats.durationMs);
        const collectionRequests = (requests: Trace[]) => requests.filter(request => request.name.startsWith("bodega_"));
        const stats = (requests: Trace[]) => collectionRequests(requests).map(r => [r.name,r.rows,r.bytes].join(":")).sort();
        expect(stats([...panel.requests,...deferred.requests])).toEqual(stats(complete.requests));
        expect(mergeDeferredCollections(panel.db, deferred.db)).toEqual(complete.db);
        console.log("DATA_PHASE_47 " + JSON.stringify({
          profile: network.name, receptionRows, simulatedRttMs: network.rttMs,
          simulatedDownstreamMbps: network.bytesPerMs * 8 / 1000,
          full: complete.stats, panel: panel.stats, deferred: deferred.stats,
          savedInitialBytes: complete.stats.jsonBytes - panel.stats.jsonBytes,
          savedInitialRequests: complete.stats.requests - panel.stats.requests,
          simulatedInitialMsSaved: complete.stats.durationMs - panel.stats.durationMs,
          extraRequestsIfAllOpened: panel.stats.requests + deferred.stats.requests - complete.stats.requests,
        }));
        session.abort();
      }, 30000);
    }
  }
});
