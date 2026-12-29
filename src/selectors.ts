/**
 * Central selector and label config.
 *
 * Best-effort values taken from public checkout.playstation.com JavaScript and
 * the public German/English translation catalog (Dec 2026). They were NOT
 * verified against a logged-in cart. Adjust here if Sony changes the page.
 */
export const SELECTORS = {
  cartItem: [
    '[data-testid="unified-cart-item-tile"]',
    '[data-testid="cart-item"]',
    ".cart-item",
    ".unified-cart-item-tile",
  ],
  cartItemList: [
    '[data-testid="unified-cart-items-list"]',
    ".cart-skus-list",
    ".cart-screen",
  ],
  itemPrice: [
    '[data-testid="item-price"]',
    '[data-testid="item-tile-price__final"]',
    '[data-testid="item-tile-price"]',
    ".item-price",
    ".item-tile-price",
  ],
  itemName: [
    '[data-testid="item-tile-name-text"]',
    ".item-tile-name-text",
  ],
  total: [
    '[data-testid="order-total"]',
    '[data-testid="cart-total"]',
    ".total-price",
    '[class*="total-price"]',
    ".confirm-purchase__button-wrapper .psw-t-bold span:last-child",
  ],
  emptyCart: [
    '[data-testid="cart-empty"]',
    ".cart-empty",
    ".checkout-container-empty",
  ],
  confirmButton: [
    "button.confirm-purchase__button",
    ".confirm-purchase__button",
    'button[data-testid="confirm-purchase"]',
    'button[data-qa*="confirm-purchase"]',
  ],
  continueCheckout: [
    'button[data-testid="continue-checkout"]',
    'a[href*="checkout.playstation.com"]',
  ],
  passwordForm: [
    '[data-testid="password-form"]',
    '[data-testid="password-form__input"]',
    'input[type="password"]',
    ".unified-cart__password-form",
  ],
  cartOpen: [
    'a[href*="checkout.playstation.com/cart"]',
    'button[aria-label*="art" i]',
    'a[aria-label*="art" i]',
    'button[aria-label*="inkauf" i]',
    'a[href*="/cart"]',
  ],
  legalCheckbox: [
    'input[type="checkbox"]',
  ],
} as const;

/** Visible button text, German and English. Includes older labels as fallbacks. */
export const BUTTON_TEXT = {
  confirm: [
    "kauf bestätigen",
    "bestellen und bezahlen",
    "bestellung aufgeben",
    "kaufen bestätigen",
    "confirm purchase",
    "order & pay",
    "order and pay",
    "place order",
    "confirm pre-order",
    "vorbestellung bestätigen",
  ],
  continueCheckout: [
    "weiter zur kasse",
    "zur kasse",
    "zur kasse gehen",
    "continue to checkout",
    "proceed to checkout",
    "checkout",
  ],
  viewCart: [
    "einkaufswagen anzeigen",
    "view cart",
    "dein einkaufswagen",
    "your cart",
  ],
} as const;

/** Never click controls whose text matches these. */
export const DENY_CLICK_TEXT = [
  "guthaben hinzufügen",
  "add funds",
  "zahlungsmethode hinzufügen",
  "add payment method",
  "add new payment method",
  "abonnieren",
  "subscribe",
  "playstation plus",
  "ps plus",
  "wallet",
  "guthaben aufladen",
  "top up",
  "sign in",
  "anmelden",
  "einloggen",
];

export const EMPTY_CART_TEXT = [
  "dein einkaufswagen ist leer",
  "your cart is empty",
  "warenkorb ist leer",
];

export const THANK_YOU_TEXT = [
  "vielen dank",
  "bestellung erhalten",
  "thank you",
  "order received",
  "thank you for your purchase",
];

export const TOTAL_LABELS = [
  "gesamtbetrag heute",
  "gesamtbetrag",
  "gesamtpreis der bestellung",
  "zwischensumme",
  "total today",
  "order total",
  "estimated total",
  "voraussichtlicher gesamtbetrag",
  "total",
  "gesamt",
];

export const BLOCKER_TEXT = {
  password: [
    "gib dein passwort ein",
    "passwort eingeben",
    "enter your password",
    "password required",
    "passwort an kasse",
  ],
  payment: [
    "bitte füge eine zahlungsmethode hinzu",
    "please add a payment method",
    "add a payment method to continue",
    "guthaben reicht nicht aus",
    "insufficient funds",
    "you need to have a payment method",
  ],
  captcha: [
    "captcha",
    "recaptcha",
    "hcaptcha",
    "ich bin kein roboter",
    "i'm not a robot",
  ],
};

export const CHECKOUT_CART_URL = "https://checkout.playstation.com/cart";
export const STORE_HOST = "store.playstation.com";
export const CHECKOUT_HOST = "checkout.playstation.com";
