// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { currentDraftScope, createOperationDraft, draftKey, MAX_DRAFT_LENGTH, type DraftScope, type DraftStorage } from "./operation-drafts";
import { NEXT_SESSION_KEY } from "./next-workspaces";

type Capture = { customerId: string; serials: string[] };
const scope: DraftScope = { backend: "https://fixture.supabase.co", userId: "user-a", slot: 1, module: "quick-order", operation: "new" };
const validate = (value: unknown): value is Capture => {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<Capture>;
  return typeof v.customerId === "string" && Array.isArray(v.serials) &&
    v.serials.every(s => typeof s === "string" && /^\d{15}$/.test(s)) &&
    new Set(v.serials).size === v.serials.length;
};
const capture = (n = 1): Capture => ({ customerId: "customer-1", serials: Array.from({ length: n }, (_, i) => String(350000000000000 + i)) });
const memory = () => {
  const entries = new Map<string, string>();
  const storage: DraftStorage = {
    getItem: k => entries.get(k) ?? null,
    setItem: (k, v) => { entries.set(k, v); },
    removeItem: k => { entries.delete(k); },
  };
  return storage;
};
const fixture = (storage = memory(), overrides: Partial<DraftScope> = {}) => {
  let counter = 0;
  let now = 1000;
  const engine = createOperationDraft({ scope: { ...scope, ...overrides }, validate, storage, revision: () => "revision-" + (++counter), now: () => now });
  return { engine, storage, clock: (v: number) => { now = v; } };
};
afterEach(() => { vi.unstubAllEnvs(); sessionStorage.removeItem(NEXT_SESSION_KEY); });

describe("motor común de recuperación local", () => {
  it("restores the complete capture after reopening with a fresh engine", () => {
    const { engine, storage } = fixture();
    const original = capture(76);
    const saved = engine.save(original, null);
    expect(saved.status).toBe("saved");
    const reopened = createOperationDraft({ scope, validate, storage });
    expect(reopened.read()).toEqual({ status: "restored", snapshot: { version: 1, revision: "revision-1", createdAt: 1000, updatedAt: 1000, payload: original } });
    original.serials.pop();
    expect(reopened.read()).toMatchObject({ snapshot: { payload: capture(76) } });
  });

  it("preserves creation time, advances revision and tolerates a backward device clock", () => {
    const { engine, clock } = fixture();
    expect(engine.save(capture(), null).status).toBe("saved");
    clock(2000);
    expect(engine.save(capture(2), "revision-1")).toMatchObject({ status: "saved", snapshot: { revision: "revision-2", createdAt: 1000, updatedAt: 2000 } });
    clock(1500);
    expect(engine.save(capture(3), "revision-2")).toMatchObject({ status: "saved", snapshot: { revision: "revision-3", createdAt: 1000, updatedAt: 2000 } });
  });

  it("isolates project, user, workspace, module and operation", () => {
    const { engine, storage } = fixture();
    expect(engine.save(capture(), null).status).toBe("saved");
    for (const changes of [{ backend: "https://other.supabase.co" }, { userId: "user-b" }, { slot: 2 as const }, { module: "warranty" as const }, { operation: "other" }]) {
      expect(fixture(storage, changes).engine.read()).toEqual({ status: "empty" });
    }
    expect(draftKey({ ...scope, userId: "a:b", operation: "c" })).not.toBe(draftKey({ ...scope, userId: "a", operation: "b:c" }));
  });

  it("does not overwrite newer work or clear it after a delayed confirmation", () => {
    const { engine } = fixture();
    engine.save(capture(), null);
    engine.save(capture(2), "revision-1");
    expect(engine.save(capture(3), "revision-1")).toEqual({ status: "conflict" });
    expect(engine.clearConfirmed("revision-1")).toBe("conflict");
    expect(engine.discard("revision-1")).toBe("conflict");
    expect(engine.read()).toMatchObject({ snapshot: { revision: "revision-2", payload: capture(2) } });
    expect(engine.clearConfirmed("revision-2")).toBe("removed");
    expect(engine.read()).toEqual({ status: "empty" });
  });

  it("does not silently overwrite or delete corrupt and future-version data", () => {
    const { engine, storage } = fixture();
    for (const invalid of ["", "{", JSON.stringify({ version: 2, payload: capture() }), JSON.stringify({ version: 1, revision: "x", createdAt: 1000, updatedAt: 999, payload: capture() })]) {
      storage.setItem(engine.key, invalid);
      expect(engine.read()).toEqual({ status: "corrupt" });
      expect(engine.save(capture(), null)).toEqual({ status: "corrupt" });
      expect(engine.discard("x")).toBe("corrupt");
      expect(storage.getItem(engine.key)).toBe(invalid);
    }
  });

  it("rejects invalid payloads and duplicate serials without destroying the previous draft", () => {
    const { engine } = fixture();
    engine.save(capture(), null);
    const invalid = { ...capture(), serials: [capture().serials[0], capture().serials[0]] };
    expect(engine.save(invalid, "revision-1")).toEqual({ status: "invalid" });
    expect(engine.read()).toMatchObject({ snapshot: { payload: capture() } });
  });

  it("supports a large reception-shaped capture without splitting or contacting Supabase", () => {
    const { engine } = fixture(memory(), { module: "reception" });
    const large = capture(8573);
    expect(engine.save(large, null).status).toBe("saved");
    expect(engine.read()).toMatchObject({ snapshot: { payload: large } });
  });

  it("reports excessive size and quota failures without destroying the preceding revision", () => {
    const { engine, storage } = fixture();
    engine.save(capture(), null);
    expect(engine.save({ ...capture(), customerId: "x".repeat(MAX_DRAFT_LENGTH) }, "revision-1")).toEqual({ status: "too-large" });
    const write = storage.setItem;
    storage.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); };
    expect(engine.save(capture(2), "revision-1")).toEqual({ status: "unavailable" });
    storage.setItem = write;
    expect(engine.read()).toMatchObject({ snapshot: { revision: "revision-1", payload: capture() } });
  });

  it("fails closed when storage is inaccessible", () => {
    const { engine, storage } = fixture();
    storage.getItem = () => { throw new Error("blocked"); };
    expect(engine.read()).toEqual({ status: "unavailable" });
    expect(engine.save(capture(), null)).toEqual({ status: "unavailable" });
    expect(engine.discard("revision-1")).toBe("unavailable");
  });

  it("requires explicit scope and current backend; never falls back to another user's workspace", () => {
    vi.stubEnv("VITE_SUPABASE_URL", scope.backend);
    expect(currentDraftScope("user-a", "order", "new")).toBeNull();
    sessionStorage.setItem(NEXT_SESSION_KEY, "2");
    expect(currentDraftScope(undefined, "order", "new")).toBeNull();
    expect(currentDraftScope("user-a", "order", "new")).toEqual({ ...scope, slot: 2, module: "order" });
    vi.stubEnv("VITE_SUPABASE_URL", "");
    expect(currentDraftScope("user-a", "order", "new")).toBeNull();
  });
});
