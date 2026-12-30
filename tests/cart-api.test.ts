import { describe, expect, it } from "vitest";
import { findCartAddMutation } from "../src/cart-api";
import { isProductNotFound } from "../src/queue-dom";
import { Window } from "happy-dom";

describe("store cart mutation discovery", () => {
  it("ignores background purchase / buy now", async () => {
    const text = 'mutation backgroundPurchase($skuItems: [SkuItem]) { webCheckoutCartBuyNow(skuItems: $skuItems) { id } }';
    expect(await findCartAddMutation([text])).toBeNull();
  });

  it("finds an add-to-cart mutation and hashes it", async () => {
    const text = 'prefix mutation addToCart($skuId: String!) { addToCart(skuId: $skuId) { id } } suffix';
    const found = await findCartAddMutation([text]);
    expect(found?.operationName).toBe("addToCart");
    expect(found?.sha256Hash).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("missing store page", () => {
  it("detects the store error page", () => {
    const window = new Window();
    window.document.write('<html><body><div data-qa="error#header">Error</div></body></html>');
    expect(isProductNotFound(window.document as unknown as Document)).toBe(true);
  });
});
