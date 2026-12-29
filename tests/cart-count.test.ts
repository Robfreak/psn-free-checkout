import { describe, expect, it } from "vitest";
import { isCartButtonLabel, parseHeaderCartCount } from "../src/core/cart-count";

describe("parseHeaderCartCount", () => {
  it("reads the German filled-cart label and visible count", () => {
    expect(parseHeaderCartCount("Du hast 10 Artikel in deinem Einkaufswagen.", "10")).toBe(10);
  });

  it("treats the empty German cart label as zero", () => {
    expect(parseHeaderCartCount("Einkaufswagen", "")).toBe(0);
    expect(parseHeaderCartCount("Einkaufswagen", "Einkaufswagen")).toBe(0);
  });

  it("reads an English filled-cart label", () => {
    expect(parseHeaderCartCount("You have 3 items in your cart.", "3")).toBe(3);
  });

  it("treats a bare Cart label as zero", () => {
    expect(parseHeaderCartCount("Cart", "")).toBe(0);
  });
});

describe("isCartButtonLabel", () => {
  it("accepts German and English cart labels", () => {
    expect(isCartButtonLabel("Du hast 10 Artikel in deinem Einkaufswagen.")).toBe(true);
    expect(isCartButtonLabel("Einkaufswagen")).toBe(true);
    expect(isCartButtonLabel("Cart")).toBe(true);
  });

  it("rejects unrelated labels", () => {
    expect(isCartButtonLabel("Suchen")).toBe(false);
  });
});
