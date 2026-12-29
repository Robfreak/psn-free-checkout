/**
 * Read the header cart count from the store button.
 * Filled cart (de-DE): aria-label "Du hast 10 Artikel in deinem Einkaufswagen."
 * Empty cart: aria-label "Einkaufswagen" and no count.
 * Visible text is the count when the cart has items.
 */
export function parseHeaderCartCount(ariaLabel: string, visibleText: string): number {
  const text = visibleText.replace(/\s+/g, " ").trim();
  if (/^\d+$/.test(text)) return Number(text);

  const label = ariaLabel.replace(/\s+/g, " ").trim();
  const fromLabel = label.match(/(\d+)/);
  if (fromLabel) return Number(fromLabel[1]);

  return 0;
}

export function isCartButtonLabel(ariaLabel: string): boolean {
  return /(einkaufswagen|warenkorb|shopping cart|\bcart\b|panier|carrito|carrello|carrinho)/i.test(
    ariaLabel,
  );
}
