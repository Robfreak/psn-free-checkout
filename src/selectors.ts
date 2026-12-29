/**
 * Central selector config.
 *
 * Verified on a logged-in de-DE store session on 2026-12-29:
 * header cart button, checkout iframe https://checkout.playstation.com/unified/cart,
 * cart tiles, payment-summary-total-line, consent checkbox, confirm-purchase-button,
 * and the post-purchase confirmation page.
 *
 * Fallbacks remain for other locales and later Sony markup changes.
 */
export const SELECTORS = {
  cartItemList: ['[data-testid="unified-cart-items-list"]'],
  cartItem: ['[data-testid="unified-cart-item-tile"]'],
  itemPrice: ['[data-testid="item-price"]', '[data-testid="item-tile-price__final"]'],
  itemFinalPrice: ['[data-testid="item-tile-price__final"]'],
  totalLine: ['[data-testid="payment-summary-total-line"]'],
  totalValue: ['[data-testid="payment-summary-line-value"]'],
  totalLabel: ['[data-testid="payment-summary-line-label"]'],
  confirmWrap: ['[data-testid="confirm-purchase-button"]'],
  consentCheckbox: [
    "input#verification-oneCommerceSIEEWarnings",
    'input.verification-oneCommerceSIEEWarnings__checkbox',
    'input[id^="verification-"][type="checkbox"]',
    'input[class*="verification-"][type="checkbox"]',
  ],
  passwordInput: ['input[type="password"]'],
  passwordTestId: ['[data-testid*="password"]'],
  paymentForm: [
    'form[data-testid*="payment"]',
    'form[data-testid*="card"]',
    '[data-testid*="add-payment"]',
    '[data-testid*="payment-form"]',
    '[data-testid="password-form"]',
    'input[autocomplete="cc-number"]',
    'input[name*="cardNumber"]',
    'input[id*="cardNumber"]',
  ],
  cartIframe: [
    'iframe[src*="checkout.playstation.com"][src*="/cart"]',
    'iframe[src*="checkout.playstation.com/unified/cart"]',
    'iframe[src*="/unified/cart"]',
  ],
  confirmation: [
    '[data-qa="order-confirmation-greeting"]',
    '[data-testid="order-confirmation-screen"]',
    '[data-testid="order-celebrate"]',
    '[data-testid="post-purchase-work-stream"]',
  ],
  orderNumber: ['[data-testid="order-number-value"]'],
} as const;

export const PURCHASE_ARIA = [
  "bestellen und bezahlen",
  "order & pay",
  "order and pay",
  "kauf bestätigen",
  "confirm purchase",
  "place order",
  "bestellung aufgeben",
];

export const DENY_CLICK_TEXT = [
  "guthaben hinzufügen",
  "add funds",
  "zahlungsmethode hinzufügen",
  "add payment method",
  "add new payment method",
  "abonnieren",
  "subscribe",
  "aktionscode",
  "redeem",
  "entfernen",
  "remove",
  "schließen",
  "close",
];

export const STORE_HOST = "store.playstation.com";
export const CHECKOUT_HOST = "checkout.playstation.com";
export const STORE_LATEST_PATH = "/pages/latest";
