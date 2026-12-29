import { describe, expect, it } from "vitest";
import { isExactlyFree, parsePrice } from "../src/core/price";

const free = (text: string) => isExactlyFree(parsePrice(text));

describe("price parsing across locales and currencies", () => {
  const notFree = [
    "$0.99",
    "0,99 €",
    "¥100",
    "US$0.99",
    "£0.99",
    "R$ 0,99",
    "0,99 zł",
    "9,00 kr",
    "CHF 0.05",
    "₩100",
    "₹1",
    "NT$30",
    "HK$1.00",
    "₺0,99",
    "1 234,56 €",
    "€1,234.56",
    "￥100",
    "100円",
    "1,000円",
    "₩1,000",
    "₹1,00,000.00",
    "1'234.50 CHF",
    "0,001 €",
  ];
  for (const text of notFree) {
    it(`${JSON.stringify(text)} is NOT free`, () => {
      const p = parsePrice(text);
      expect(p.ok, `${text} should parse: ${p.ok ? "" : p.reason}`).toBe(true);
      expect(free(text)).toBe(false);
      if (p.ok) expect(p.amount).toBeGreaterThan(0);
    });
  }

  const zeros = [
    "$0.00",
    "0,00 €",
    "¥0",
    "Free",
    "US$0.00",
    "£0.00",
    "R$ 0,00",
    "R$0,00",
    "0,00 zł",
    "0,00 kr",
    "0 kr",
    "CHF 0.00",
    "0.00 CHF",
    "₩0",
    "₹0.00",
    "₹0",
    "NT$0",
    "HK$0.00",
    "₺0,00",
    "0,00 ₺",
    "0円",
    "￥0",
    "0원",
    "0 Kč",
    "0,00 Ft",
    "0,00 lei",
    "0.00 zł",
    "S$0.00",
    "A$0.00",
    "CA$0.00",
    "0,00 PLN",
    "JPY 0",
    "٠.٠٠",
    "０円",
  ];
  for (const text of zeros) {
    it(`${JSON.stringify(text)} is free`, () => {
      const p = parsePrice(text);
      expect(p.ok, `${text} should parse: ${p.ok ? "" : p.reason}`).toBe(true);
      expect(free(text)).toBe(true);
    });
  }

  const labels = [
    "Kostenlos", "Free", "Gratis", "Gratuit", "Gratuite", "Gratuito", "Gratuita", "Grátis", "GRÁTIS",
    "Darmowe", "Bezpłatne", "Бесплатно", "無料", "免費", "免费", "무료", "Ücretsiz", "Zdarma",
    "Ingyenes", "Kosteloos", "Ilmainen", "Δωρεάν", "مجاني", "ฟรี", "Included", "Inclus",
  ];
  for (const text of labels) {
    it(`free label ${JSON.stringify(text)}`, () => {
      const p = parsePrice(text);
      expect(p.ok).toBe(true);
      if (p.ok) expect(p.kind).toBe("free-label");
      expect(free(text)).toBe(true);
    });
  }

  it("parses amounts correctly", () => {
    const amt = (s: string) => {
      const p = parsePrice(s);
      return p.ok ? p.amount : NaN;
    };
    expect(amt("¥100")).toBe(100);
    expect(amt("1,000円")).toBe(1000);
    expect(amt("R$ 1.234,56")).toBeCloseTo(1234.56);
    expect(amt("₹1,00,000.00")).toBeCloseTo(100000);
    expect(amt("1'234.50 CHF")).toBeCloseTo(1234.5);
    expect(amt("1 234,56 €")).toBeCloseTo(1234.56);
  });

  it("rejects unknown or ambiguous text instead of assuming free", () => {
    for (const text of ["", "Preis auf Anfrage", "Prix indisponible", "購", "Kostenlos abonnieren", "ab ¥0", "from $0.00", "—", "PS Plus"]) {
      expect(parsePrice(text).ok, text).toBe(false);
      expect(free(text), text).toBe(false);
    }
  });

  it("negative zero-currency amounts are not free", () => {
    expect(free("-¥1")).toBe(false);
    expect(free("-₩100")).toBe(false);
  });
});
