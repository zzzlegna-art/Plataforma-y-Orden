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
