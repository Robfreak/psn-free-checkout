import { describe, expect, it } from "vitest";
import {
  backoffDelayMs,
  clampIntervalSec,
  clampMaxPurchases,
  jitteredDelayMs,
  nextWaitMs,
} from "../src/core/timing";

describe("clampIntervalSec", () => {
  it("enforces the 15 second minimum", () => {
    expect(clampIntervalSec(5)).toBe(15);
    expect(clampIntervalSec(15)).toBe(15);
  });

  it("falls back to 20 for non-finite values", () => {
    expect(clampIntervalSec(Number.NaN)).toBe(20);
  });

  it("caps very large intervals", () => {
    expect(clampIntervalSec(9999)).toBe(300);
  });
});

describe("jitteredDelayMs", () => {
  it("stays inside 17-25 seconds for the default interval", () => {
    for (const unit of [0, 0.25, 0.5, 0.75, 1]) {
      const ms = jitteredDelayMs(20, () => unit);
      expect(ms).toBeGreaterThanOrEqual(17000);
      expect(ms).toBeLessThanOrEqual(25000);
    }
  });

  it("never schedules below 15 seconds", () => {
    expect(jitteredDelayMs(15, () => 0)).toBeGreaterThanOrEqual(15000);
    expect(jitteredDelayMs(3, () => 0)).toBeGreaterThanOrEqual(15000);
  });
});

describe("backoffDelayMs", () => {
  it("returns the base delay when there are no errors", () => {
    expect(backoffDelayMs(20000, 0)).toBe(20000);
  });

  it("doubles on each consecutive error", () => {
    expect(backoffDelayMs(20000, 1)).toBe(40000);
    expect(backoffDelayMs(20000, 2)).toBe(80000);
    expect(backoffDelayMs(20000, 3)).toBe(160000);
  });

  it("caps the delay", () => {
    expect(backoffDelayMs(20000, 12, 60000)).toBe(60000);
  });
});

describe("nextWaitMs", () => {
  it("uses jitter only when there are no errors", () => {
    expect(nextWaitMs(20, 0, () => 0)).toBe(17000);
  });

  it("applies back-off after errors", () => {
    expect(nextWaitMs(20, 1, () => 0)).toBe(34000);
  });
});

describe("clampMaxPurchases", () => {
  it("defaults invalid values to 1500", () => {
    expect(clampMaxPurchases(Number.NaN)).toBe(1500);
  });

  it("keeps at least one purchase", () => {
    expect(clampMaxPurchases(0)).toBe(1);
  });
});
