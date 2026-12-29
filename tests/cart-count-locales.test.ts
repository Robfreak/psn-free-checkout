import { describe, expect, it } from "vitest";
import { decideZeroCountReload, isCartButtonLabel, parseHeaderCartCount } from "../src/core/cart-count";
import { isFreshReloadMark } from "../src/core/reload";

describe("header cart count in several languages", () => {
  const filled: [string, string, number][] = [
    ["Du hast 10 Artikel in deinem Einkaufswagen.", "10", 10],
    ["You have 3 items in your cart.", "3", 3],
    ["Vous avez 2 articles dans votre panier.", "2", 2],
    ["Tienes 4 artículos en tu carrito.", "4", 4],
    ["Hai 5 articoli nel carrello.", "5", 5],
    ["Você tem 6 itens no carrinho.", "6", 6],
    ["Masz 7 przedmiotów w koszyku.", "7", 7],
    ["В корзине 8 товаров.", "8", 8],
    ["カートに9個のアイテムがあります。", "9", 9],
    ["購物車中有 11 個項目。", "11", 11],
    ["购物车中有 12 个项目。", "12", 12],
    ["장바구니에 항목이 13개 있습니다.", "13", 13],
    ["Sepetinizde 14 ürün var.", "14", 14],
    ["V košíku máte 15 položek.", "15", 15],
    ["16 termék van a kosarában.", "16", 16],
    ["Je hebt 17 items in je winkelwagen.", "17", 17],
  ];
  for (const [label, text, n] of filled) {
    it(`${label} -> ${n}`, () => {
      expect(isCartButtonLabel(label)).toBe(true);
      expect(parseHeaderCartCount(label, text)).toBe(n);
      // badge text missing: fall back to the number in the aria-label
      expect(parseHeaderCartCount(label, "")).toBe(n);
    });
  }

  const empty = ["Einkaufswagen", "Cart", "Panier", "Carrito", "Carrello", "Carrinho", "Koszyk", "Корзина", "カート", "購物車", "购物车", "장바구니", "Sepet", "Košík", "Kosár", "Winkelwagen"];
  for (const label of empty) {
    it(`empty label ${label} -> 0`, () => {
      expect(isCartButtonLabel(label)).toBe(true);
      expect(parseHeaderCartCount(label, "")).toBe(0);
    });
  }

  it("reads 99+ badges and Arabic digits", () => {
    expect(parseHeaderCartCount("Cart", "99+")).toBe(99);
    expect(parseHeaderCartCount("カート", "٣")).toBe(3);
  });

  it("rejects unrelated labels", () => {
    expect(isCartButtonLabel("Suchen")).toBe(false);
    expect(isCartButtonLabel("Search")).toBe(false);
    expect(isCartButtonLabel("Sign In")).toBe(false);
  });
});

describe("zero count reload decision", () => {
  const base = { justReloaded: false, autoOn: true, cartOrCheckoutInProgress: false, canMark: true };
  it("reloads on a zero count in auto mode", () => {
    expect(decideZeroCountReload(base)).toBe("reload");
  });
  it("trusts zero right after a reload", () => {
    expect(decideZeroCountReload({ ...base, justReloaded: true })).toBe("trust");
  });
  it("does not reload when auto is off, checkout is running, or storage fails", () => {
    expect(decideZeroCountReload({ ...base, autoOn: false })).toBe("skip");
    expect(decideZeroCountReload({ ...base, cartOrCheckoutInProgress: true })).toBe("skip");
    expect(decideZeroCountReload({ ...base, canMark: false })).toBe("skip");
  });
  it("reload marker freshness", () => {
    const now = 1_000_000;
    expect(isFreshReloadMark(String(now - 2000), now)).toBe(true);
    expect(isFreshReloadMark(String(now - 120_000), now)).toBe(false);
    expect(isFreshReloadMark(null, now)).toBe(false);
    expect(isFreshReloadMark("abc", now)).toBe(false);
  });
});
