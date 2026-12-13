import { describe, expect, it } from "vitest";
import { shouldAutoRefresh } from "./automatic-refresh";

describe("automatic full snapshot throttling", () => {
  it("allows initial refresh and handles clock changes", () => {
    expect(shouldAutoRefresh("foreground", 100, null, 0)).toBe(true);
    expect(shouldAutoRefresh("fallback", 100, 200, 0)).toBe(true);
  });
  it("coalesces focus and visibility events", () => {
    expect(shouldAutoRefresh("foreground", 14_999, 0, 0)).toBe(false);
    expect(shouldAutoRefresh("foreground", 15_000, 0, 0)).toBe(true);
  });
  it("coalesces focus-only events while Realtime is healthy", () => {
    expect(shouldAutoRefresh("focus", 15_000, 0, 0, true)).toBe(false);
    expect(shouldAutoRefresh("focus", 119_999, 0, 0, true)).toBe(false);
    expect(shouldAutoRefresh("focus", 120_000, 0, 0, true)).toBe(true);
  });
  it("keeps actual foreground returns and disconnected focus unchanged", () => {
    expect(shouldAutoRefresh("foreground", 15_000, 0, 0, true)).toBe(true);
    expect(shouldAutoRefresh("focus", 14_999, 0, 0, false)).toBe(false);
    expect(shouldAutoRefresh("focus", 15_000, 0, 0, false)).toBe(true);
  });
  it("does not delay failed-download recovery because of Realtime", () => {
    expect(shouldAutoRefresh("focus", 29_999, 0, 1, true)).toBe(false);
    expect(shouldAutoRefresh("focus", 30_000, 0, 1, true)).toBe(true);
    expect(shouldAutoRefresh("focus", 0, null, 0, true)).toBe(true);
  });
  it("limits full fallback downloads to once per two minutes", () => {
    expect(shouldAutoRefresh("fallback", 119_999, 0, 0)).toBe(false);
    expect(shouldAutoRefresh("fallback", 120_000, 0, 0)).toBe(true);
  });
  it("backs off on failed downloads and caps the delay", () => {
    expect(shouldAutoRefresh("foreground", 29_999, 0, 1)).toBe(false);
    expect(shouldAutoRefresh("foreground", 30_000, 0, 1)).toBe(true);
    expect(shouldAutoRefresh("foreground", 59_999, 0, 2)).toBe(false);
    expect(shouldAutoRefresh("foreground", 60_000, 0, 2)).toBe(true);
    expect(shouldAutoRefresh("fallback", 299_999, 0, 8)).toBe(false);
    expect(shouldAutoRefresh("fallback", 300_000, 0, 8)).toBe(true);
  });
});
