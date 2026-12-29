import { describe, expect, it } from "vitest";
import {
  ERROR_RELOAD_KEY,
  errorReloadWaitMs,
  isCartErrorIdentifier,
  isCheckoutErrorPath,
  isStoreCartPath,
  matchCartErrorText,
  parseCartErrorSignal,
} from "../src/core/cart-error";
import { ZERO_RELOAD_KEY } from "../src/core/reload";

describe("cart error detection", () => {
  it.each([
    ["de", "Etwas ist schiefgelaufen. Bitte versuche es erneut."],
    ["de", "Es ist ein Fehler aufgetreten."],
    ["en", "Something went wrong"],
    ["en", "An unexpected error occurred."],
    ["fr", "Un problème est survenu"],
    ["fr", "Une erreur s’est produite"],
    ["es", "Algo salió mal"],
    ["es", "Se ha producido un error"],
    ["it", "Si è verificato un errore"],
    ["it", "Qualcosa è andato storto"],
    ["pt", "Algo deu errado"],
    ["pt", "Ocorreu um erro"],
    ["nl", "Er is iets misgegaan"],
    ["pl", "Coś poszło nie tak"],
    ["ru", "Что-то пошло не так"],
    ["ja", "問題が発生しました"],
    ["ja", "エラーが発生しました"],
    ["zh-CN", "出了点问题，请重试"],
    ["zh-CN", "发生错误"],
    ["zh-TW", "發生錯誤，請再試一次"],
    ["zh-TW", "出現問題"],
    ["ko", "문제가 발생했습니다"],
    ["tr", "Bir şeyler ters gitti"],
    ["cs", "Něco se pokazilo"],
    ["hu", "Hiba történt"],
    ["sv", "Något gick fel"],
    ["ar", "حدث خطأ ما"],
    ["el", "Παρουσιάστηκε σφάλμα"],
  ])("detects %s: %s", (_lang, text) => {
    expect(matchCartErrorText(text)).not.toBeNull();
  });

  it("ignores case, line breaks and zero-width characters", () => {
    expect(matchCartErrorText("SOMETHING\n  WENT\u200B WRONG")).toBe("something went wrong");
  });

  it.each([
    "Einkaufswagen (10 Artikel) Kostenlos Zwischensumme 0,00 € Gesamt 0,00 €",
    "Guthaben: 0,00 € Gib einen Wert zwischen 0,01 € und 0,00",
    "Informationen zum Spiel und rechtliche Hinweise Aktionscode einlösen",
    "Durch Aktivieren dieses Kästchens beantragst du sofortigen Zugriff auf deinen Kauf.",
    "Bestellen und bezahlen Schließen",
    "Shopping cart Free Subtotal $0.00 Total $0.00 Order & Pay",
    "You can request a refund if there is a problem. Try again later.",
    "Shopping Cart: your cart is empty",
    "Panier Gratuit Sous-total 0,00 € Commander et payer",
    "Carrito Gratis Total 0,00 €",
    "カーゴ 無料 合計 0円 注文を確定",
    "购物车 免费 总计",
    "장바구니 무료",
    "Terror Avatar Free",
    "",
  ])("does not flag normal cart text: %s", (text) => {
    expect(matchCartErrorText(text)).toBeNull();
  });

  it("recognizes error identifiers without flagging unrelated ones", () => {
    for (const id of ["error", "error-message", "cart-error", "checkoutError", "error_page"]) {
      expect(isCartErrorIdentifier(id)).toBe(true);
    }
    for (const id of ["unified-cart-item-tile", "confirm-purchase-button", "terror-avatar", "coupon-error", "", null]) {
      expect(isCartErrorIdentifier(id)).toBe(false);
    }
  });

  it("recognizes checkout error paths and store cart paths", () => {
    expect(isCheckoutErrorPath("/error")).toBe(true);
    expect(isCheckoutErrorPath("/unified/error")).toBe(true);
    expect(isCheckoutErrorPath("/de-de/error/")).toBe(true);
    expect(isCheckoutErrorPath("/unified/cart")).toBe(false);
    expect(isCheckoutErrorPath("/post-purchase/order-confirmation/123")).toBe(false);
    expect(isStoreCartPath("/de-de/pages/cart/")).toBe(true);
    expect(isStoreCartPath("/en-us/pages/latest")).toBe(false);
  });
});

describe("cart error reload", () => {
  it("allows at most one error reload per 15 seconds", () => {
    expect(errorReloadWaitMs(null, 100_000)).toBe(0);
    expect(errorReloadWaitMs(100_000, 100_000)).toBe(15_000);
    expect(errorReloadWaitMs(100_000, 114_999)).toBe(1);
    expect(errorReloadWaitMs(100_000, 115_000)).toBe(0);
  });

  it("uses a marker separate from the false-zero reload", () => {
    expect(ERROR_RELOAD_KEY).not.toBe(ZERO_RELOAD_KEY);
  });

  it("accepts only valid error signals", () => {
    const signal = {
      id: "1",
      at: 100,
      action: "cart error -> reload",
      text: "Etwas ist schiefgelaufen",
      sessionId: "s",
    };
    expect(parseCartErrorSignal(signal)).toEqual(signal);
    expect(parseCartErrorSignal(null)).toBeNull();
    expect(parseCartErrorSignal({ at: 100, href: "https://checkout.playstation.com" })).toBeNull();
  });
});
