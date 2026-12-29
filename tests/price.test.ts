import { describe, expect, it } from "vitest";
import { isExactlyFree, parsePrice } from "../src/core/price";

function amountOf(text: string): number {
  const parsed = parsePrice(text);
  expect(parsed.ok, `${text} should parse`).toBe(true);
  if (!parsed.ok) throw new Error("unreachable");
  return parsed.amount;
}

describe("parsePrice free labels", () => {
  const labels = [
    "Free",
    "FREE",
    " free ",
    "Kostenlos",
    "KOSTENLOS",
    "Gratis",
    "Inbegriffen",
    "Enthalten",
    "Included",
    "Kostenfrei",
    "Im Paket enthalten",
  ];

  for (const label of labels) {
    it(`treats ${JSON.stringify(label)} as zero`, () => {
      const parsed = parsePrice(label);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.amount).toBe(0);
      expect(parsed.kind).toBe("free-label");
      expect(isExactlyFree(parsed)).toBe(true);
    });
  }
});

describe("parsePrice zero amounts", () => {
  const zeros = [
    "0,00 €",
    "0,00€",
    "€0.00",
    "€0,00",
    "€ 0.00",
    "0.00 €",
    "0,00 EUR",
    "EUR 0.00",
    "0 €",
    "0.00",
    "0,00",
    "0",
    "0,00 € inkl. MwSt.",
  ];

  for (const text of zeros) {
    it(`parses ${JSON.stringify(text)} as zero`, () => {
      expect(amountOf(text)).toBe(0);
      expect(isExactlyFree(parsePrice(text))).toBe(true);
    });
  }

  it("accepts a non-breaking space before the euro sign", () => {
    expect(amountOf("0,00\u00a0€")).toBe(0);
  });
});

describe("parsePrice paid and edge amounts", () => {
  it("parses 0,01 € as one cent and not free", () => {
    const parsed = parsePrice("0,01 €");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.amount).toBeCloseTo(0.01, 5);
    expect(isExactlyFree(parsed)).toBe(false);
  });

  it("parses €0.01 as one cent", () => {
    expect(amountOf("€0.01")).toBeCloseTo(0.01, 5);
    expect(isExactlyFree(parsePrice("€0.01"))).toBe(false);
  });

  it("parses German thousands", () => {
    expect(amountOf("1.234,56 €")).toBeCloseTo(1234.56, 5);
  });

  it("parses English thousands", () => {
    expect(amountOf("€1,234.56")).toBeCloseTo(1234.56, 5);
  });

  it("parses a normal German store price", () => {
    expect(amountOf("€31,99")).toBeCloseTo(31.99, 5);
  });

  it("rejects a negative amount as free", () => {
    const parsed = parsePrice("-0,01 €");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.amount).toBeLessThan(0);
    expect(isExactlyFree(parsed)).toBe(false);
  });

  it("rejects -€1.00 as free", () => {
    const parsed = parsePrice("-€1.00");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.amount).toBeCloseTo(-1, 5);
    expect(isExactlyFree(parsed)).toBe(false);
  });
});

describe("parsePrice rejects unparseable text", () => {
  const bad = [
    "",
    "   ",
    "Preis nicht verfügbar",
    "Price unavailable",
    "ab 0,00 €",
    "from €0.00",
    "Kostenlos abonnieren",
    "siehe Preis",
    "€",
    "--",
    "1,2,3,4,5",
  ];

  for (const text of bad) {
    it(`rejects ${JSON.stringify(text)}`, () => {
      const parsed = parsePrice(text);
      expect(parsed.ok).toBe(false);
      expect(isExactlyFree(parsed)).toBe(false);
    });
  }

  it("rejects null and undefined", () => {
    expect(parsePrice(null).ok).toBe(false);
    expect(parsePrice(undefined).ok).toBe(false);
  });
});
