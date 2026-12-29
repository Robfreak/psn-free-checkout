import { describe, expect, it } from "vitest";
import { decideFreeCart } from "../src/core/decision";

describe("decideFreeCart", () => {
  it("skips an empty cart without pausing", () => {
    const decision = decideFreeCart({
      empty: true,
      totalText: null,
      itemPriceTexts: [],
    });
    expect(decision.action).toBe("skip");
    expect(decision.pause).toBe(false);
  });

  it("allows a cart whose total and every item are free", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,00 €",
      itemPriceTexts: ["Kostenlos", "€0.00", "Gratis"],
    });
    expect(decision.action).toBe("checkout");
    expect(decision.pause).toBe(false);
  });

  it("allows Free / Inbegriffen / Included labels", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "Free",
      itemPriceTexts: ["Inbegriffen", "Included"],
    });
    expect(decision.action).toBe("checkout");
  });

  it("aborts and pauses when one item costs 0,01 €", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,01 €",
      itemPriceTexts: ["Kostenlos", "0,01 €"],
    });
    expect(decision.action).toBe("abort");
    expect(decision.pause).toBe(true);
    expect(decision.reason).toMatch(/not free|not zero/);
  });

  it("aborts a mixed cart even if the total text looks free", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,00 €",
      itemPriceTexts: ["Kostenlos", "€4,99"],
    });
    expect(decision.action).toBe("abort");
    expect(decision.pause).toBe(true);
  });

  it("aborts when the total is paid even if items look free", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "€9.99",
      itemPriceTexts: ["Free", "Free"],
    });
    expect(decision.action).toBe("abort");
    expect(decision.reason).toMatch(/not zero/);
  });

  it("aborts when the total cannot be parsed", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "Preis folgt",
      itemPriceTexts: ["Kostenlos"],
    });
    expect(decision.action).toBe("abort");
    expect(decision.pause).toBe(true);
    expect(decision.reason).toMatch(/could not be parsed/);
  });

  it("checks out when the total is missing but every item is free", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: null,
      itemPriceTexts: ["Kostenlos", "€0.00"],
    });
    expect(decision.action).toBe("checkout");
    expect(decision.reason).toMatch(/no total shown/);
  });

  it("aborts when the total is missing and an item is paid", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: null,
      itemPriceTexts: ["Kostenlos", "0,01 €"],
    });
    expect(decision.action).toBe("abort");
  });

  it("aborts when the total is missing and an item has no price", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: null,
      itemPriceTexts: ["Kostenlos", ""],
    });
    expect(decision.action).toBe("abort");
  });

  it("still aborts when a shown total is not zero", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "4,99 €",
      itemPriceTexts: ["Kostenlos"],
    });
    expect(decision.action).toBe("abort");
  });

  it("aborts when a line item cannot be parsed", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,00 €",
      itemPriceTexts: ["Kostenlos", "???"],
    });
    expect(decision.action).toBe("abort");
    expect(decision.reason).toMatch(/line item 2/);
  });

  it("aborts a negative line item", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,00 €",
      itemPriceTexts: ["-1,00 €"],
    });
    expect(decision.action).toBe("abort");
    expect(decision.reason).toMatch(/negative/);
  });

  it("aborts when no line-item prices are present", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,00 €",
      itemPriceTexts: [],
    });
    expect(decision.action).toBe("abort");
    expect(decision.reason).toMatch(/no line-item/);
  });

  it("aborts when the cart mentions a subscription", () => {
    const decision = decideFreeCart({
      empty: false,
      totalText: "0,00 €",
      itemPriceTexts: ["Kostenlos"],
      cartText: "PlayStation Plus Kostenlos",
    });
    expect(decision.action).toBe("abort");
    expect(decision.reason).toMatch(/subscription/);
  });
});
