// ==UserScript==
// @name         PSN Free Checkout
// @name:de      PSN Gratis-Checkout
// @namespace    https://github.com/Robfreak/psn-free-checkout
// @version      1.0.0
// @description  Completes PlayStation Store checkout only when the cart total and every line item are free.
// @description:de Schließt den PlayStation-Store-Checkout nur ab, wenn Summe und jeder Artikel kostenlos sind.
// @author       Robfreak
// @match        https://store.playstation.com/*
// @match        https://checkout.playstation.com/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.notification
// @run-at       document-idle
// @connect      none
// @downloadURL  https://raw.githubusercontent.com/Robfreak/psn-free-checkout/main/psn-free-checkout.user.js
// @updateURL    https://raw.githubusercontent.com/Robfreak/psn-free-checkout/main/psn-free-checkout.user.js
// ==/UserScript==
"use strict";
(() => {
  // src/core/price.ts
  var FREE_LABELS = /* @__PURE__ */ new Set([
    "free",
    "kostenlos",
    "gratis",
    "inbegriffen",
    "enthalten",
    "included",
    "kostenfrei",
    "im paket enthalten"
  ]);
  var CURRENCY_WORDS = /* @__PURE__ */ new Set([
    "eur",
    "usd",
    "gbp",
    "chf",
    "pln",
    "czk",
    "sek",
    "nok",
    "dkk",
    "aud",
    "cad",
    "nzd",
    "jpy",
    "brl",
    "mxn",
    "hkd",
    "sgd",
    "try",
    "zar",
    "inr",
    "krw",
    "twd",
    "thb",
    "aed",
    "sar"
  ]);
  var TAX_SUFFIXES = [
    "inkl. mwst.",
    "inkl. mwst",
    "inkl mwst",
    "incl. vat",
    "incl vat",
    "inc. vat",
    "vat included"
  ];
  function normalizePriceText(input) {
    return input.replace(/[\u00a0\u202f\u2007\u2009\u2008]/g, " ").replace(/[−–—]/g, "-").replace(/\s+/g, " ").trim();
  }
  function stripTaxSuffix(text) {
    let lower = text.toLowerCase();
    for (const suffix of TAX_SUFFIXES) {
      if (lower.endsWith(suffix)) {
        return text.slice(0, text.length - suffix.length).trim();
      }
    }
    return text;
  }
  function freeLabelOf(text) {
    const cleaned = text.toLowerCase().replace(/[€$£¥]/g, " ").replace(/[^a-zäöüß\s]/g, " ").replace(/\s+/g, " ").trim();
    if (FREE_LABELS.has(cleaned)) return cleaned;
    return null;
  }
  function stripCurrencies(text) {
    let out = text.replace(/[€$£¥]/g, " ");
    out = out.replace(
      /\b([A-Za-z]{3})\b/g,
      (word) => CURRENCY_WORDS.has(word.toLowerCase()) ? " " : word
    );
    return out.replace(/\s+/g, " ").trim();
  }
  function parsePrice(input) {
    const raw = input == null ? "" : String(input);
    if (input == null) {
      return { ok: false, reason: "missing price text", raw };
    }
    let text = stripTaxSuffix(normalizePriceText(raw));
    if (!text) {
      return { ok: false, reason: "empty price text", raw };
    }
    if (/^(ab|from|starting at)\b/i.test(text)) {
      return { ok: false, reason: "price is a range or starting price", raw };
    }
    const label = freeLabelOf(text);
    if (label) {
      return { ok: true, amount: 0, kind: "free-label", raw };
    }
    const negative = /^\s*-/.test(text) || /-\s*[€$£¥]/.test(text) || /(^|[\s(])-\s*\d/.test(text) || /\d\s*-$/.test(text) || /^\(.*\d.*\)$/.test(text);
    let numeric = stripCurrencies(text);
    numeric = numeric.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
    numeric = numeric.replace(/^-+\s*/, "").replace(/\s*-+$/, "").trim();
    if (!numeric) {
      return { ok: false, reason: "no numeric amount", raw };
    }
    if (/[A-Za-zÄÖÜäöüß]/.test(numeric)) {
      return { ok: false, reason: "unrecognized price text", raw };
    }
    if (!/^\d[\d\s.,]*$/.test(numeric)) {
      return { ok: false, reason: "unrecognized price text", raw };
    }
    const compact = numeric.replace(/\s/g, "");
    const amount = parseAmountToken(compact);
    if (amount == null || !Number.isFinite(amount)) {
      return { ok: false, reason: "could not parse amount", raw };
    }
    const signed = negative ? -Math.abs(amount) : amount;
    return { ok: true, amount: signed, kind: "amount", raw };
  }
  function parseAmountToken(token) {
    if (!token || !/^[\d.,]+$/.test(token)) return null;
    const lastComma = token.lastIndexOf(",");
    const lastDot = token.lastIndexOf(".");
    let normalized = token;
    if (lastComma >= 0 && lastDot >= 0) {
      const decimalSep = lastComma > lastDot ? "," : ".";
      const thousandSep = decimalSep === "," ? "." : ",";
      normalized = token.split(thousandSep).join("");
      if (decimalSep === ",") normalized = normalized.replace(",", ".");
    } else if (lastComma >= 0) {
      const parts = token.split(",");
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) {
        normalized = `${parts[0]}.${parts[1]}`;
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0) {
        normalized = parts[0] + parts[1];
      } else if (parts.length > 2 && parts[parts.length - 1].length > 0 && parts[parts.length - 1].length <= 2 && parts.slice(1, -1).every((part) => part.length === 3)) {
        const frac = parts.pop();
        normalized = `${parts.join("")}.${frac}`;
      } else if (parts.length > 2 && parts.slice(1).every((part) => part.length === 3)) {
        normalized = parts.join("");
      } else {
        return null;
      }
    } else if (lastDot >= 0) {
      const parts = token.split(".");
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) {
        normalized = token;
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0) {
        normalized = parts[0] + parts[1];
      } else if (parts.length > 2 && parts[parts.length - 1].length > 0 && parts[parts.length - 1].length <= 2 && parts.slice(1, -1).every((part) => part.length === 3)) {
        const frac = parts.pop();
        normalized = `${parts.join("")}.${frac}`;
      } else if (parts.length > 2 && parts.every((p, i) => i === 0 ? p.length > 0 : p.length === 3)) {
        normalized = parts.join("");
      } else {
        return null;
      }
    }
    if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
  }
  function isExactlyFree(parsed) {
    if (!parsed.ok) return false;
    if (parsed.amount < 0) return false;
    return Math.round(parsed.amount * 100) === 0;
  }
  function formatParsedAmount(parsed) {
    if (!parsed.ok) return parsed.raw || "(unparsed)";
    if (parsed.kind === "free-label") return parsed.raw;
    return parsed.amount.toFixed(2);
  }

  // src/core/decision.ts
  var SUBSCRIPTION_RE = /\b(playstation\s*plus|ps\s*plus|abonnement|subscription|subscribe|abonnieren)\b/i;
  function decideFreeCart(snapshot) {
    if (snapshot.empty) {
      return {
        action: "skip",
        reason: "cart is empty",
        pause: false,
        total: null,
        items: []
      };
    }
    if (snapshot.cartText && SUBSCRIPTION_RE.test(snapshot.cartText)) {
      return {
        action: "abort",
        reason: "cart mentions a subscription",
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items: snapshot.itemPriceTexts.map((text) => parsePrice(text))
      };
    }
    if (!snapshot.itemPriceTexts.length) {
      return {
        action: "abort",
        reason: "no line-item prices found",
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items: []
      };
    }
    const items = snapshot.itemPriceTexts.map((text) => parsePrice(text));
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.ok) {
        return {
          action: "abort",
          reason: `line item ${i + 1} price could not be parsed: ${item.reason}`,
          pause: true,
          total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
          items
        };
      }
      if (item.amount < 0) {
        return {
          action: "abort",
          reason: `line item ${i + 1} is negative (${formatParsedAmount(item)})`,
          pause: true,
          total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
          items
        };
      }
      if (!isExactlyFree(item)) {
        return {
          action: "abort",
          reason: `line item ${i + 1} is not free (${formatParsedAmount(item)})`,
          pause: true,
          total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
          items
        };
      }
    }
    if (snapshot.totalText == null || !String(snapshot.totalText).trim()) {
      return {
        action: "abort",
        reason: "order total could not be found",
        pause: true,
        total: null,
        items
      };
    }
    const total = parsePrice(snapshot.totalText);
    if (!total.ok) {
      return {
        action: "abort",
        reason: `order total could not be parsed: ${total.reason}`,
        pause: true,
        total,
        items
      };
    }
    if (total.amount < 0) {
      return {
        action: "abort",
        reason: `order total is negative (${formatParsedAmount(total)})`,
        pause: true,
        total,
        items
      };
    }
    if (!isExactlyFree(total)) {
      return {
        action: "abort",
        reason: `order total is not zero (${formatParsedAmount(total)})`,
        pause: true,
        total,
        items
      };
    }
    return {
      action: "checkout",
      reason: "total is zero and every line item is free",
      pause: false,
      total,
      items
    };
  }

  // src/core/timing.ts
  var MIN_INTERVAL_SEC = 15;
  var DEFAULT_INTERVAL_SEC = 20;
  var MAX_INTERVAL_SEC = 300;
  var DEFAULT_MAX_PURCHASES = 50;
  var BACKOFF_CAP_MS = 5 * 60 * 1e3;
  function clampIntervalSec(value) {
    if (!Number.isFinite(value)) return DEFAULT_INTERVAL_SEC;
    return Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, Math.round(value)));
  }
  function clampMaxPurchases(value) {
    if (!Number.isFinite(value)) return DEFAULT_MAX_PURCHASES;
    return Math.min(500, Math.max(1, Math.round(value)));
  }
  function jitteredDelayMs(intervalSec, rng = Math.random) {
    const base = clampIntervalSec(intervalSec);
    const minSec = Math.max(MIN_INTERVAL_SEC, base - 3);
    const maxSec = base + 5;
    const unit = Math.min(1, Math.max(0, rng()));
    const seconds = minSec + unit * (maxSec - minSec);
    return Math.round(seconds * 1e3);
  }
  function backoffDelayMs(baseMs, consecutiveErrors, capMs = BACKOFF_CAP_MS) {
    const base = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : MIN_INTERVAL_SEC * 1e3;
    const errors = Number.isFinite(consecutiveErrors) ? Math.max(0, Math.floor(consecutiveErrors)) : 0;
    if (errors === 0) return Math.round(base);
    const factor = Math.pow(2, Math.min(errors, 8));
    return Math.min(capMs, Math.round(base * factor));
  }
  function nextWaitMs(intervalSec, consecutiveErrors, rng = Math.random) {
    const jittered = jitteredDelayMs(intervalSec, rng);
    if (consecutiveErrors <= 0) return jittered;
    return backoffDelayMs(jittered, consecutiveErrors);
  }

  // src/selectors.ts
  var SELECTORS = {
    cartItem: [
      '[data-testid="unified-cart-item-tile"]',
      '[data-testid="cart-item"]',
      ".cart-item",
      ".unified-cart-item-tile"
    ],
    cartItemList: [
      '[data-testid="unified-cart-items-list"]',
      ".cart-skus-list",
      ".cart-screen"
    ],
    itemPrice: [
      '[data-testid="item-price"]',
      '[data-testid="item-tile-price__final"]',
      '[data-testid="item-tile-price"]',
      ".item-price",
      ".item-tile-price"
    ],
    itemName: [
      '[data-testid="item-tile-name-text"]',
      ".item-tile-name-text"
    ],
    total: [
      '[data-testid="order-total"]',
      '[data-testid="cart-total"]',
      ".total-price",
      '[class*="total-price"]',
      ".confirm-purchase__button-wrapper .psw-t-bold span:last-child"
    ],
    emptyCart: [
      '[data-testid="cart-empty"]',
      ".cart-empty",
      ".checkout-container-empty"
    ],
    confirmButton: [
      "button.confirm-purchase__button",
      ".confirm-purchase__button",
      'button[data-testid="confirm-purchase"]',
      'button[data-qa*="confirm-purchase"]'
    ],
    continueCheckout: [
      'button[data-testid="continue-checkout"]',
      'a[href*="checkout.playstation.com"]'
    ],
    passwordForm: [
      '[data-testid="password-form"]',
      '[data-testid="password-form__input"]',
      'input[type="password"]',
      ".unified-cart__password-form"
    ],
    cartOpen: [
      'a[href*="checkout.playstation.com/cart"]',
      'button[aria-label*="art" i]',
      'a[aria-label*="art" i]',
      'button[aria-label*="inkauf" i]',
      'a[href*="/cart"]'
    ],
    legalCheckbox: [
      'input[type="checkbox"]'
    ]
  };
  var BUTTON_TEXT = {
    confirm: [
      "kauf best\xE4tigen",
      "bestellen und bezahlen",
      "bestellung aufgeben",
      "kaufen best\xE4tigen",
      "confirm purchase",
      "order & pay",
      "order and pay",
      "place order",
      "confirm pre-order",
      "vorbestellung best\xE4tigen"
    ],
    continueCheckout: [
      "weiter zur kasse",
      "zur kasse",
      "zur kasse gehen",
      "continue to checkout",
      "proceed to checkout",
      "checkout"
    ],
    viewCart: [
      "einkaufswagen anzeigen",
      "view cart",
      "dein einkaufswagen",
      "your cart"
    ]
  };
  var DENY_CLICK_TEXT = [
    "guthaben hinzuf\xFCgen",
    "add funds",
    "zahlungsmethode hinzuf\xFCgen",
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
    "einloggen"
  ];
  var EMPTY_CART_TEXT = [
    "dein einkaufswagen ist leer",
    "your cart is empty",
    "warenkorb ist leer"
  ];
  var THANK_YOU_TEXT = [
    "vielen dank",
    "bestellung erhalten",
    "thank you",
    "order received",
    "thank you for your purchase"
  ];
  var TOTAL_LABELS = [
    "gesamtbetrag heute",
    "gesamtbetrag",
    "gesamtpreis der bestellung",
    "zwischensumme",
    "total today",
    "order total",
    "estimated total",
    "voraussichtlicher gesamtbetrag",
    "total",
    "gesamt"
  ];
  var BLOCKER_TEXT = {
    password: [
      "gib dein passwort ein",
      "passwort eingeben",
      "enter your password",
      "password required",
      "passwort an kasse"
    ],
    payment: [
      "bitte f\xFCge eine zahlungsmethode hinzu",
      "please add a payment method",
      "add a payment method to continue",
      "guthaben reicht nicht aus",
      "insufficient funds",
      "you need to have a payment method"
    ],
    captcha: [
      "captcha",
      "recaptcha",
      "hcaptcha",
      "ich bin kein roboter",
      "i'm not a robot"
    ]
  };
  var CHECKOUT_CART_URL = "https://checkout.playstation.com/cart";
  var STORE_HOST = "store.playstation.com";
  var CHECKOUT_HOST = "checkout.playstation.com";

  // src/dom.ts
  function visibleText(el) {
    if (!el) return "";
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }
  function isVisible(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function queryFirst(selectors, root = document) {
    for (const selector of selectors) {
      try {
        const found = root.querySelector(selector);
        if (found) return found;
      } catch {
      }
    }
    return null;
  }
  function queryAll(selectors, root = document) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const selector of selectors) {
      try {
        root.querySelectorAll(selector).forEach((el) => {
          if (!seen.has(el)) {
            seen.add(el);
            out.push(el);
          }
        });
      } catch {
      }
    }
    return out;
  }
  function normalizeLabel(text) {
    return text.replace(/\s+/g, " ").trim().toLowerCase();
  }
  function isDeniedClick(text) {
    const hay = normalizeLabel(text);
    return DENY_CLICK_TEXT.some((label) => hay.includes(label));
  }
  function pageText() {
    return normalizeLabel(document.body?.innerText || document.body?.textContent || "");
  }
  function detectEmptyCart() {
    if (queryFirst(SELECTORS.emptyCart) && isVisible(queryFirst(SELECTORS.emptyCart))) {
      return true;
    }
    const text = pageText();
    return EMPTY_CART_TEXT.some((label) => text.includes(label));
  }
  function detectThankYou() {
    const path = location.pathname.toLowerCase();
    if (path.includes("thankyou") || path.includes("order-confirmation")) return true;
    const text = pageText();
    return THANK_YOU_TEXT.some((label) => text.includes(label)) && !detectEmptyCart();
  }
  function detectBlocker() {
    const passwordEl = queryFirst(SELECTORS.passwordForm);
    if (passwordEl && (passwordEl instanceof HTMLInputElement || isVisible(passwordEl) || document.querySelector('input[type="password"]'))) {
      const input = document.querySelector('input[type="password"]');
      if (input && isVisible(input) || passwordEl && isVisible(passwordEl)) return "password";
    }
    if (document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, #captcha')) {
      return "captcha";
    }
    const text = pageText();
    if (BLOCKER_TEXT.captcha.some((label) => text.includes(label))) return "captcha";
    if (BLOCKER_TEXT.password.some((label) => text.includes(label))) return "password";
    if (BLOCKER_TEXT.payment.some((label) => text.includes(label))) return "payment";
    return null;
  }
  function collectItemPriceTexts() {
    const items = queryAll(SELECTORS.cartItem).filter((el) => isVisible(el) || el.textContent);
    const prices = [];
    if (items.length) {
      for (const item of items) {
        const priceEl = queryFirst(SELECTORS.itemPrice, item);
        const text = visibleText(priceEl);
        if (text) prices.push(text);
      }
      if (prices.length) return prices;
    }
    for (const el of queryAll(SELECTORS.itemPrice)) {
      if (!isVisible(el) && !el.textContent) continue;
      const text = visibleText(el);
      if (text) prices.push(text);
    }
    return prices;
  }
  function collectTotalText() {
    for (const el of queryAll(SELECTORS.total)) {
      const text = visibleText(el);
      if (text && looksLikePriceOrFree(text)) return text;
    }
    const candidates = Array.from(document.querySelectorAll("div, span, p, strong, td, dd, dt, li"));
    for (const label of TOTAL_LABELS) {
      for (const el of candidates) {
        const text = visibleText(el);
        if (!text || text.length > 80) continue;
        const lower = text.toLowerCase();
        if (!lower.includes(label)) continue;
        const extracted = extractPriceFromLabeledText(text);
        if (extracted) return extracted;
        const sibling = el.nextElementSibling;
        const siblingText = visibleText(sibling);
        if (siblingText && looksLikePriceOrFree(siblingText)) return siblingText;
      }
    }
    return null;
  }
  function looksLikePriceOrFree(text) {
    return /(\d|[€$£]|free|kostenlos|gratis|inbegriffen|enthalten|included)/i.test(text);
  }
  function extractPriceFromLabeledText(text) {
    const free = text.match(/\b(free|kostenlos|gratis|inbegriffen|enthalten|included)\b/i);
    if (free) return free[1];
    const amount = text.match(/-?\s*(?:€|\$|£)?\s*\d[\d\s.,]*\s*(?:€|\$|£|EUR|USD)?/i);
    return amount ? amount[0].trim() : null;
  }
  function buttonLabel(el) {
    const aria = el.getAttribute("aria-label") || "";
    return normalizeLabel(`${visibleText(el)} ${aria}`);
  }
  function findButtonByText(labels) {
    const nodes = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (!isVisible(node) && node.offsetParent === null) continue;
      const label = buttonLabel(node);
      if (!label || isDeniedClick(label)) continue;
      if (labels.some((want) => label === want || label.includes(want))) {
        return node;
      }
    }
    return null;
  }
  function findConfirmButton() {
    for (const el of queryAll(SELECTORS.confirmButton)) {
      if (!(el instanceof HTMLElement)) continue;
      const label = buttonLabel(el);
      if (isDeniedClick(label)) continue;
      if (el instanceof HTMLButtonElement && el.disabled) continue;
      return el;
    }
    return findButtonByText(BUTTON_TEXT.confirm);
  }
  function findContinueCheckoutButton() {
    const bySelector = queryFirst(SELECTORS.continueCheckout);
    if (bySelector instanceof HTMLElement && !isDeniedClick(buttonLabel(bySelector))) {
      return bySelector;
    }
    return findButtonByText(BUTTON_TEXT.continueCheckout);
  }
  function findCartOpener() {
    for (const el of queryAll(SELECTORS.cartOpen)) {
      if (el instanceof HTMLElement && isVisible(el)) return el;
    }
    return findButtonByText(BUTTON_TEXT.viewCart);
  }
  var LEGAL_HINT = /(sofortigen zugriff|immediate access|widerruf|cancellation|zugriff auf|request immediate)/i;
  function tickRequiredLegalCheckbox() {
    const boxes = queryAll(SELECTORS.legalCheckbox);
    let ticked = false;
    for (const box of boxes) {
      if (!(box instanceof HTMLInputElement) || box.type !== "checkbox" || box.checked) continue;
      const wrap = box.closest("label, div, li, p") || box.parentElement;
      const text = visibleText(wrap);
      if (LEGAL_HINT.test(text)) {
        box.click();
        ticked = true;
      }
    }
    return ticked;
  }
  function safeClick(el) {
    if (!el) return false;
    const label = buttonLabel(el);
    if (isDeniedClick(label)) return false;
    el.click();
    return true;
  }

  // src/i18n.ts
  var STRINGS = {
    de: {
      title: "PSN Gratis-Checkout",
      start: "Start",
      stop: "Stopp",
      status: "Status",
      interval: "Intervall (s)",
      maxPurchases: "Max. K\xE4ufe",
      completed: "Gratis-Checkouts",
      lastTotal: "Letzte Summe",
      log: "Protokoll",
      langToggle: "EN",
      idle: "Aus \u2014 Auto-Modus startet erst nach Start",
      running: "L\xE4uft",
      paused: "Pausiert",
      stopped: "Gestoppt",
      empty: "Warenkorb leer \u2014 \xFCbersprungen",
      freeOk: "Warenkorb ist kostenlos",
      blocked: "Abbruch",
      limit: "Limit f\xFCr diese Sitzung erreicht",
      password: "Passwort verlangt \u2014 bitte selbst fortfahren",
      payment: "Zahlung oder Guthaben verlangt \u2014 gestoppt",
      captcha: "CAPTCHA erkannt \u2014 gestoppt",
      none: "\u2014"
    },
    en: {
      title: "PSN Free Checkout",
      start: "Start",
      stop: "Stop",
      status: "Status",
      interval: "Interval (s)",
      maxPurchases: "Max purchases",
      completed: "Free checkouts",
      lastTotal: "Last total",
      log: "Log",
      langToggle: "DE",
      idle: "Off \u2014 auto mode stays off until Start",
      running: "Running",
      paused: "Paused",
      stopped: "Stopped",
      empty: "Cart empty \u2014 skipped",
      freeOk: "Cart is free",
      blocked: "Aborted",
      limit: "Session purchase limit reached",
      password: "Password required \u2014 continue yourself",
      payment: "Payment or wallet top-up required \u2014 stopped",
      captcha: "CAPTCHA detected \u2014 stopped",
      none: "\u2014"
    }
  };
  function t(lang, key) {
    return STRINGS[lang][key];
  }

  // src/notify.ts
  function notifyUser(title, text, enabled) {
    if (!enabled) return;
    try {
      if (typeof GM_notification === "function") {
        GM_notification({ title, text, timeout: 8e3 });
        return;
      }
    } catch {
    }
    try {
      GM?.notification?.({ title, text });
    } catch {
    }
  }

  // src/panel.ts
  var HOST_ID = "psn-free-checkout-host";
  function ensurePanel(handlers) {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement("div");
      host.id = HOST_ID;
      host.style.all = "initial";
      host.style.position = "fixed";
      host.style.zIndex = "2147483646";
      host.style.right = "12px";
      host.style.bottom = "12px";
      document.documentElement.appendChild(host);
    }
    const shadow2 = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    if (!shadow2.getElementById("pfc-panel")) {
      shadow2.innerHTML = panelMarkup();
      bindPanel(shadow2, handlers);
    }
    return shadow2;
  }
  function renderPanel(shadow2, settings2, session2, status) {
    const lang = settings2.lang;
    setText(shadow2, "pfc-title", t(lang, "title"));
    setText(shadow2, "pfc-start", t(lang, "start"));
    setText(shadow2, "pfc-stop", t(lang, "stop"));
    setText(shadow2, "pfc-lang", t(lang, "langToggle"));
    setText(shadow2, "pfc-status-label", t(lang, "status"));
    setText(shadow2, "pfc-interval-label", t(lang, "interval"));
    setText(shadow2, "pfc-max-label", t(lang, "maxPurchases"));
    setText(shadow2, "pfc-count-label", t(lang, "completed"));
    setText(shadow2, "pfc-total-label", t(lang, "lastTotal"));
    setText(shadow2, "pfc-log-label", t(lang, "log"));
    setText(shadow2, "pfc-status", status);
    setText(shadow2, "pfc-count", String(session2.purchases));
    setText(shadow2, "pfc-total", session2.lastTotal || t(lang, "none"));
    const interval = shadow2.getElementById("pfc-interval");
    if (interval && document.activeElement !== interval) interval.value = String(settings2.intervalSec);
    const max = shadow2.getElementById("pfc-max");
    if (max && document.activeElement !== max) max.value = String(settings2.maxPurchases);
    const log2 = shadow2.getElementById("pfc-log");
    if (log2) {
      log2.textContent = session2.log.length ? session2.log.join("\n") : t(lang, "none");
    }
    const start2 = shadow2.getElementById("pfc-start");
    const stop2 = shadow2.getElementById("pfc-stop");
    if (start2) start2.disabled = settings2.running && !session2.pausedReason;
    if (stop2) stop2.disabled = !settings2.running && !session2.pausedReason;
  }
  function setText(shadow2, id, value) {
    const el = shadow2.getElementById(id);
    if (el) el.textContent = value;
  }
  function bindPanel(shadow2, handlers) {
    shadow2.getElementById("pfc-start")?.addEventListener("click", () => handlers.onStart());
    shadow2.getElementById("pfc-stop")?.addEventListener("click", () => handlers.onStop());
    shadow2.getElementById("pfc-lang")?.addEventListener("click", () => handlers.onLang());
    shadow2.getElementById("pfc-interval")?.addEventListener("change", (event) => {
      const value = Number(event.target.value);
      handlers.onInterval(value);
    });
    shadow2.getElementById("pfc-max")?.addEventListener("change", (event) => {
      const value = Number(event.target.value);
      handlers.onMaxPurchases(value);
    });
  }
  function panelMarkup() {
    return `
    <style>
      :host { all: initial; }
      #pfc-panel {
        width: 280px;
        font: 12px/1.4 system-ui, sans-serif;
        color: #f4f7fb;
        background: #0f1724;
        border: 1px solid #2b3b55;
        border-radius: 10px;
        box-shadow: 0 8px 24px rgba(0,0,0,.35);
        padding: 10px;
      }
      h1 { font-size: 13px; margin: 0 0 8px; }
      .row { display: flex; gap: 6px; margin-bottom: 6px; align-items: center; }
      .grow { flex: 1; }
      button {
        border: 0;
        border-radius: 6px;
        padding: 5px 8px;
        cursor: pointer;
        background: #2f6fed;
        color: white;
      }
      button:disabled { opacity: .45; cursor: default; }
      #pfc-stop { background: #8a3140; }
      #pfc-lang { background: #31425c; }
      input {
        width: 64px;
        background: #182334;
        color: #f4f7fb;
        border: 1px solid #31425c;
        border-radius: 4px;
        padding: 3px 4px;
      }
      .muted { color: #9db0c9; }
      #pfc-status { font-weight: 600; }
      #pfc-log {
        white-space: pre-wrap;
        max-height: 140px;
        overflow: auto;
        background: #0b1220;
        border-radius: 6px;
        padding: 6px;
        margin: 0;
        color: #d5deea;
      }
    </style>
    <div id="pfc-panel">
      <div class="row">
        <h1 id="pfc-title" class="grow"></h1>
        <button id="pfc-lang" type="button"></button>
      </div>
      <div class="row">
        <button id="pfc-start" type="button"></button>
        <button id="pfc-stop" type="button"></button>
      </div>
      <div class="row"><span class="muted" id="pfc-status-label"></span><span id="pfc-status" class="grow"></span></div>
      <div class="row"><label class="muted grow" id="pfc-interval-label"></label><input id="pfc-interval" type="number" min="15" step="1"></div>
      <div class="row"><label class="muted grow" id="pfc-max-label"></label><input id="pfc-max" type="number" min="1" step="1"></div>
      <div class="row"><span class="muted" id="pfc-count-label"></span><span id="pfc-count"></span></div>
      <div class="row"><span class="muted" id="pfc-total-label"></span><span id="pfc-total"></span></div>
      <div class="muted" id="pfc-log-label"></div>
      <pre id="pfc-log"></pre>
    </div>
  `;
  }

  // src/storage.ts
  var STORAGE_KEY = "psn-free-checkout-v1";
  var SESSION_KEY = "psn-free-checkout-session-v1";
  var DEFAULT_SESSION = {
    purchases: 0,
    pausedReason: null,
    lastTotal: null,
    log: [],
    consecutiveErrors: 0,
    awaitingThankYou: false
  };
  function readLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return { ...fallback, ...JSON.parse(raw) };
    } catch {
      return fallback;
    }
  }
  function writeLocal(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
    }
  }
  function loadSettings() {
    let stored = {};
    try {
      if (typeof GM_getValue === "function") {
        stored = GM_getValue(STORAGE_KEY, {});
      } else {
        stored = readLocal(STORAGE_KEY, {});
      }
    } catch {
      stored = readLocal(STORAGE_KEY, {});
    }
    return normalizeSettings(stored);
  }
  function saveSettings(settings2) {
    const normalized = normalizeSettings(settings2);
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(STORAGE_KEY, normalized);
      }
    } catch {
    }
    writeLocal(STORAGE_KEY, normalized);
  }
  function normalizeSettings(input) {
    const src = input ?? {};
    return {
      lang: src.lang === "en" ? "en" : "de",
      intervalSec: clampIntervalSec(Number(src.intervalSec ?? DEFAULT_INTERVAL_SEC)),
      maxPurchases: clampMaxPurchases(Number(src.maxPurchases ?? DEFAULT_MAX_PURCHASES)),
      running: src.running === true,
      notifications: src.notifications !== false
    };
  }
  function loadSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return { ...DEFAULT_SESSION, log: [] };
      const parsed = JSON.parse(raw);
      return {
        purchases: Number(parsed.purchases) || 0,
        pausedReason: parsed.pausedReason ?? null,
        lastTotal: parsed.lastTotal ?? null,
        log: Array.isArray(parsed.log) ? parsed.log.slice(-20) : [],
        consecutiveErrors: Number(parsed.consecutiveErrors) || 0,
        awaitingThankYou: parsed.awaitingThankYou === true
      };
    } catch {
      return { ...DEFAULT_SESSION, log: [] };
    }
  }
  function saveSession(session2) {
    try {
      sessionStorage.setItem(
        SESSION_KEY,
        JSON.stringify({ ...session2, log: session2.log.slice(-20) })
      );
    } catch {
    }
  }
  function pushLog(session2, message) {
    const stamp = (/* @__PURE__ */ new Date()).toLocaleTimeString();
    const log2 = [...session2.log, `${stamp} ${message}`].slice(-20);
    return { ...session2, log: log2 };
  }

  // src/runtime.ts
  var PANEL_HOST = "psn-free-checkout-host";
  var settings = loadSettings();
  var session = loadSession();
  var timer = null;
  var busy = false;
  var shadow = null;
  function isTopWindow() {
    try {
      return window.top === window;
    } catch {
      return true;
    }
  }
  function isLocalMock() {
    return location.hostname === "localhost" || location.hostname === "127.0.0.1";
  }
  function isCheckoutHost() {
    return location.hostname === CHECKOUT_HOST || isLocalMock();
  }
  function isStoreHost() {
    return location.hostname === STORE_HOST || isLocalMock();
  }
  function log(message) {
    session = pushLog(session, message);
    saveSession(session);
    refreshPanel();
  }
  function refreshPanel() {
    if (!shadow) return;
    renderPanel(shadow, settings, session, currentStatus());
  }
  function localizeReason(reason, lang) {
    if (lang === "en") return reason;
    return reason.replace(/^cart is empty$/, "Warenkorb ist leer").replace(/^cart mentions a subscription$/, "Warenkorb erw\xE4hnt ein Abonnement").replace(/^no line-item prices found$/, "Keine Artikelpreise gefunden").replace(/^order total could not be found$/, "Bestellsumme nicht gefunden").replace(/^order total could not be parsed: /, "Bestellsumme nicht lesbar: ").replace(/^order total is negative /, "Bestellsumme ist negativ ").replace(/^order total is not zero /, "Bestellsumme ist nicht null ").replace(/^line item (\d+) price could not be parsed: /, "Artikel $1: Preis nicht lesbar: ").replace(/^line item (\d+) is negative /, "Artikel $1 ist negativ ").replace(/^line item (\d+) is not free /, "Artikel $1 ist nicht kostenlos ").replace(/^total is zero and every line item is free$/, "Summe ist null und jeder Artikel ist kostenlos");
  }
  function currentStatus() {
    const lang = settings.lang;
    if (session.pausedReason) return `${t(lang, "paused")}: ${localizeReason(session.pausedReason, lang)}`;
    if (!settings.running) return t(lang, "idle");
    return t(lang, "running");
  }
  function pauseAuto(reason, notify = true) {
    settings = { ...settings, running: false };
    session = { ...session, pausedReason: reason, consecutiveErrors: 0 };
    saveSettings(settings);
    saveSession(session);
    log(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
    if (notify) notifyUser(t(settings.lang, "title"), reason, settings.notifications);
    refreshPanel();
  }
  function schedule(delayMs) {
    if (timer != null) window.clearTimeout(timer);
    if (!settings.running) return;
    const wait = delayMs ?? (isLocalMock() ? 400 : nextWaitMs(settings.intervalSec, session.consecutiveErrors));
    timer = window.setTimeout(() => {
      void tick();
    }, wait);
  }
  async function tick() {
    if (!settings.running || busy) {
      schedule();
      return;
    }
    busy = true;
    try {
      await runCycle();
    } catch (error) {
      session = { ...session, consecutiveErrors: session.consecutiveErrors + 1 };
      saveSession(session);
      log(`Fehler: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy = false;
      schedule();
    }
  }
  async function runCycle() {
    settings = loadSettings();
    session = loadSession();
    if (!settings.running) return;
    if (session.purchases >= settings.maxPurchases) {
      pauseAuto(t(settings.lang, "limit"));
      return;
    }
    if (detectThankYou()) {
      if (session.awaitingThankYou) {
        session = {
          ...session,
          purchases: session.purchases + 1,
          awaitingThankYou: false,
          consecutiveErrors: 0
        };
        saveSession(session);
        log(`Gratis-Checkout abgeschlossen (${session.purchases})`);
      }
      if (isCheckoutHost() && !isLocalMock()) {
        location.assign(CHECKOUT_CART_URL);
      }
      return;
    }
    const blocker = detectBlocker();
    if (blocker === "password") {
      pauseAuto(t(settings.lang, "password"));
      return;
    }
    if (blocker === "captcha") {
      pauseAuto(t(settings.lang, "captcha"));
      return;
    }
    if (blocker === "payment") {
      pauseAuto(t(settings.lang, "payment"));
      return;
    }
    if (isStoreHost() && !isCheckoutCartPage()) {
      if (detectEmptyCart()) {
        log(t(settings.lang, "empty"));
        return;
      }
      const opener = findCartOpener();
      if (opener && safeClick(opener)) {
        log("Warenkorb ge\xF6ffnet");
        return;
      }
      if (!isLocalMock()) {
        log("Navigiere zum Warenkorb");
        location.assign(CHECKOUT_CART_URL);
      }
      return;
    }
    if (!isCheckoutCartPage() && !isLocalMock()) return;
    if (detectEmptyCart()) {
      session = { ...session, consecutiveErrors: 0 };
      saveSession(session);
      log(t(settings.lang, "empty"));
      refreshPanel();
      return;
    }
    const itemPriceTexts = collectItemPriceTexts();
    const totalText = collectTotalText();
    if (totalText) {
      session = { ...session, lastTotal: totalText };
      saveSession(session);
    }
    if (!itemPriceTexts.length && !totalText) {
      session = { ...session, consecutiveErrors: session.consecutiveErrors + 1 };
      saveSession(session);
      log("Warenkorb noch nicht lesbar");
      return;
    }
    const decision = decideFreeCart({
      empty: false,
      totalText,
      itemPriceTexts,
      cartText: pageText()
    });
    if (decision.action === "skip") {
      log(t(settings.lang, "empty"));
      return;
    }
    if (decision.action !== "checkout") {
      pauseAuto(decision.reason);
      return;
    }
    log(`${t(settings.lang, "freeOk")} (${totalText})`);
    const again = decideFreeCart({
      empty: detectEmptyCart(),
      totalText: collectTotalText(),
      itemPriceTexts: collectItemPriceTexts(),
      cartText: pageText()
    });
    if (again.action !== "checkout") {
      pauseAuto(again.reason || "Warenkorb hat sich vor dem Kauf ge\xE4ndert");
      return;
    }
    tickRequiredLegalCheckbox();
    const confirm = findConfirmButton();
    if (confirm) {
      session = { ...session, awaitingThankYou: true, consecutiveErrors: 0 };
      saveSession(session);
      if (!safeClick(confirm)) {
        pauseAuto("Best\xE4tigungsschaltfl\xE4che ist gesperrt");
        return;
      }
      log("Best\xE4tigung geklickt");
      return;
    }
    const cont = findContinueCheckoutButton();
    if (cont && safeClick(cont)) {
      log("Weiter zur Kasse geklickt");
      return;
    }
    session = { ...session, consecutiveErrors: session.consecutiveErrors + 1 };
    saveSession(session);
    log("Keine Checkout-Schaltfl\xE4che gefunden");
  }
  function isCheckoutCartPage() {
    if (isLocalMock()) return true;
    if (location.hostname !== CHECKOUT_HOST) return false;
    const path = location.pathname.toLowerCase();
    return path === "/" || path.includes("/cart") || path.includes("buynow");
  }
  function start() {
    settings = { ...settings, running: true };
    session = { ...session, pausedReason: null, consecutiveErrors: 0 };
    saveSettings(settings);
    saveSession(session);
    log(t(settings.lang, "running"));
    schedule(isLocalMock() ? 200 : 500);
  }
  function stop() {
    settings = { ...settings, running: false };
    session = { ...session, pausedReason: null };
    saveSettings(settings);
    saveSession(session);
    if (timer != null) window.clearTimeout(timer);
    timer = null;
    log(t(settings.lang, "stopped"));
  }
  function boot() {
    if (document.getElementById(PANEL_HOST) && isTopWindow()) {
    }
    settings = loadSettings();
    session = loadSession();
    if (isTopWindow()) {
      shadow = ensurePanel({
        onStart: start,
        onStop: stop,
        onLang: () => {
          settings = { ...settings, lang: settings.lang === "de" ? "en" : "de" };
          saveSettings(settings);
          refreshPanel();
        },
        onInterval: (value) => {
          settings = { ...settings, intervalSec: clampIntervalSec(value) };
          saveSettings(settings);
          refreshPanel();
        },
        onMaxPurchases: (value) => {
          settings = { ...settings, maxPurchases: clampMaxPurchases(value) };
          saveSettings(settings);
          refreshPanel();
        }
      });
      refreshPanel();
    }
    if (settings.running) {
      schedule(isLocalMock() ? 250 : 800);
    }
  }

  // src/main.ts
  boot();
})();
