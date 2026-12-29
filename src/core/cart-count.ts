/**
 * Read the header cart count from the store button.
 * Filled cart (de-DE): aria-label "Du hast 10 Artikel in deinem Einkaufswagen."
 * Empty cart: aria-label "Einkaufswagen" and no count.
 * Visible text is the count when the cart has items.
 * Other locales use the same pattern: the count is a number in the visible badge
 * or somewhere in the localized aria-label.
 */

/** Words for "cart" in PlayStation Store languages. */
const CART_WORDS =
  /(einkaufswagen|warenkorb|shopping cart|\bcart\b|panier|carrito|cesta|carrello|carrinho|koszyk|корзин|кошик|カート|購物車|购物车|장바구니|sepet|košík|košíku|kosár|kosar|kosarában|winkelwagen|winkelmand|kundvagn|varukorg|handlekurv|indkøbskurv|\bkurv\b|ostoskori|καλάθι|سلة|العربة|ตะกร้า|giỏ hàng|coș|количка|košarica|korpa|סל)/i;

function asciiDigits(text: string): string {
  return text.normalize("NFKC").replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return String(code - (code >= 0x06f0 ? 0x06f0 : 0x0660));
  });
}

export function parseHeaderCartCount(ariaLabel: string, visibleText: string): number {
  const text = asciiDigits(visibleText).replace(/\s+/g, " ").trim();
  if (/^\d+\+?$/.test(text)) return Number(text.replace("+", ""));

  const label = asciiDigits(ariaLabel).replace(/\s+/g, " ").trim();
  const fromLabel = label.match(/(\d+)/);
  if (fromLabel) return Number(fromLabel[1]);

  return 0;
}

export function isCartButtonLabel(ariaLabel: string): boolean {
  return CART_WORDS.test(ariaLabel);
}

/**
 * Decide whether a zero/unreadable header count should trigger a reload.
 * - trustZero: this cycle directly follows our own reload, so 0 is accepted.
 * - reload: reload once to recheck.
 * - skip: do not reload (auto off, cart/checkout in progress, or storage unavailable).
 */
export type ZeroCountAction = "trust" | "reload" | "skip";

export function decideZeroCountReload(input: {
  justReloaded: boolean;
  autoOn: boolean;
  cartOrCheckoutInProgress: boolean;
  canMark: boolean;
}): ZeroCountAction {
  if (input.justReloaded) return "trust";
  if (!input.autoOn || input.cartOrCheckoutInProgress || !input.canMark) return "skip";
  return "reload";
}
