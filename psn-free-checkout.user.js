// ==UserScript==
// @name         PSN Free Checkout
// @name:de      PSN Gratis-Checkout
// @namespace    https://github.com/Robfreak/psn-free-checkout
// @version      1.1.0
// @description  Completes PlayStation Store checkout only when the cart total and every line item are free.
// @description:de Schließt den PlayStation-Store-Checkout nur ab, wenn Summe und jeder Artikel kostenlos sind.
// @author       Robfreak
// @match        https://store.playstation.com/*
// @match        https://checkout.playstation.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        GM_addValueChangeListener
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

  // src/core/cart-count.ts
  function parseHeaderCartCount(ariaLabel, visibleText2) {
    const text = visibleText2.replace(/\s+/g, " ").trim();
    if (/^\d+$/.test(text)) return Number(text);
    const label = ariaLabel.replace(/\s+/g, " ").trim();
    const fromLabel = label.match(/(\d+)/);
    if (fromLabel) return Number(fromLabel[1]);
    return 0;
  }
  function isCartButtonLabel(ariaLabel) {
    return /(einkaufswagen|warenkorb|shopping cart|\bcart\b|panier|carrito|carrello|carrinho)/i.test(
      ariaLabel
    );
  }

  // src/selectors.ts
  var SELECTORS = {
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
      "input.verification-oneCommerceSIEEWarnings__checkbox",
      'input[id^="verification-"][type="checkbox"]',
      'input[class*="verification-"][type="checkbox"]'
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
      'input[id*="cardNumber"]'
    ],
    cartIframe: [
      'iframe[src*="checkout.playstation.com"][src*="/cart"]',
      'iframe[src*="checkout.playstation.com/unified/cart"]',
      'iframe[src*="/unified/cart"]'
    ],
    confirmation: [
      '[data-qa="order-confirmation-greeting"]',
      '[data-testid="order-confirmation-screen"]',
      '[data-testid="order-celebrate"]',
      '[data-testid="post-purchase-work-stream"]'
    ],
    orderNumber: ['[data-testid="order-number-value"]']
  };
  var PURCHASE_ARIA = [
    "bestellen und bezahlen",
    "order & pay",
    "order and pay",
    "kauf best\xE4tigen",
    "confirm purchase",
    "place order",
    "bestellung aufgeben"
  ];
  var DENY_CLICK_TEXT = [
    "guthaben hinzuf\xFCgen",
    "add funds",
    "zahlungsmethode hinzuf\xFCgen",
    "add payment method",
    "add new payment method",
    "abonnieren",
    "subscribe",
    "aktionscode",
    "redeem",
    "entfernen",
    "remove",
    "schlie\xDFen",
    "close"
  ];
  var STORE_HOST = "store.playstation.com";
  var CHECKOUT_HOST = "checkout.playstation.com";
  var STORE_LATEST_PATH = "/pages/latest";

  // src/dom.ts
  function visibleText(el) {
    if (!el) return "";
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }
  function isVisible(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.hidden) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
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
  function findHeaderCartButton() {
    const nodes = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const node of nodes) {
      if (!(node instanceof HTMLElement) || !isVisible(node)) continue;
      const label = node.getAttribute("aria-label") || "";
      if (isCartButtonLabel(label)) return node;
    }
    return null;
  }
  function readHeaderCartCount() {
    const button = findHeaderCartButton();
    if (!button) return null;
    return parseHeaderCartCount(button.getAttribute("aria-label") || "", visibleText(button));
  }
  function findCartIframe() {
    for (const el of queryAll(SELECTORS.cartIframe)) {
      if (el instanceof HTMLIFrameElement && isVisible(el)) return el;
    }
    return null;
  }
  function cartTiles() {
    return queryAll(SELECTORS.cartItem);
  }
  function collectItemPriceTexts() {
    const prices = [];
    for (const tile of cartTiles()) {
      const finalPrice = queryFirst(SELECTORS.itemFinalPrice, tile);
      const itemPrice = tile.querySelector('[data-testid="item-price"]');
      const chosen = visibleText(finalPrice) || visibleText(itemPrice);
      if (chosen) prices.push(chosen);
      const other = visibleText(itemPrice);
      if (finalPrice && itemPrice && other && other !== chosen) prices.push(other);
    }
    return prices;
  }
  function collectCartItemText() {
    return cartTiles().map((tile) => visibleText(tile)).join(" ");
  }
  function collectTotalText() {
    const line = queryFirst(SELECTORS.totalLine);
    if (!line) return null;
    const value = queryFirst(SELECTORS.totalValue, line);
    const text = visibleText(value);
    return text || null;
  }
  function cartReady() {
    return cartTiles().length > 0 && collectTotalText() != null && collectItemPriceTexts().length > 0;
  }
  function tickConsentCheckboxes() {
    let ticked = 0;
    const boxes = /* @__PURE__ */ new Set();
    for (const el of queryAll(SELECTORS.consentCheckbox)) {
      if (el instanceof HTMLInputElement) boxes.add(el);
    }
    document.querySelectorAll('label.verification-warning, label[for^="verification-"]').forEach((label) => {
      const id = label.getAttribute("for");
      const input = id ? document.getElementById(id) : label.querySelector("input[type='checkbox']");
      if (input instanceof HTMLInputElement) boxes.add(input);
    });
    for (const box of boxes) {
      if (box.type !== "checkbox" || box.checked || box.disabled) continue;
      if (!isVisible(box) && !isVisible(box.closest("label") || box.parentElement)) continue;
      box.click();
      ticked += 1;
    }
    return ticked;
  }
  function findPurchaseButton() {
    const wrap = queryFirst(SELECTORS.confirmWrap);
    const inner = wrap?.querySelector('button[type="button"], button');
    const candidates = [];
    if (inner instanceof HTMLButtonElement) candidates.push(inner);
    document.querySelectorAll("button[aria-label]").forEach((button) => {
      if (!(button instanceof HTMLButtonElement)) return;
      const aria = normalizeLabel(button.getAttribute("aria-label") || "");
      if (PURCHASE_ARIA.some((label) => aria === label || aria.includes(label))) {
        candidates.push(button);
      }
    });
    for (const button of candidates) {
      const label = `${visibleText(button)} ${button.getAttribute("aria-label") || ""}`;
      if (isDeniedClick(label)) continue;
      if (button.disabled || button.getAttribute("aria-disabled") === "true") continue;
      if (!isVisible(button)) continue;
      return button;
    }
    return null;
  }
  function detectVisibleBlocker() {
    const passwordInputs = Array.from(document.querySelectorAll('input[type="password"]'));
    if (passwordInputs.some((el) => isVisible(el))) return "password";
    const passwordNodes = Array.from(document.querySelectorAll('[data-testid*="password"]'));
    if (passwordNodes.some((el) => isVisible(el))) return "password";
    for (const selector of SELECTORS.paymentForm) {
      try {
        const nodes = Array.from(document.querySelectorAll(selector));
        if (nodes.some((el) => isVisible(el))) return "payment";
      } catch {
      }
    }
    const captcha = document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, #captcha'
    );
    if (captcha && isVisible(captcha)) return "captcha";
    return null;
  }
  function isOrderConfirmationPage() {
    if (/\/post-purchase\/order-confirmation\//i.test(location.pathname)) return true;
    return queryAll(SELECTORS.confirmation).some((el) => isVisible(el) || visibleText(el));
  }
  function readOrderNumber() {
    const el = queryFirst(SELECTORS.orderNumber);
    const text = visibleText(el);
    return text || null;
  }
  function readRedirectUrl() {
    try {
      const url = new URL(location.href);
      const redirect = url.searchParams.get("redirectUrl");
      if (redirect && /^https:\/\/store\.playstation\.com\//i.test(redirect)) return redirect;
    } catch {
    }
    return null;
  }
  function storeLocalePath() {
    const match = location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\b/i);
    return match ? match[1].toLowerCase() : "de-de";
  }
  function safeClick(el) {
    if (!el) return false;
    const label = `${visibleText(el)} ${el.getAttribute("aria-label") || ""}`;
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
      completed: "Bestellungen",
      lastOrder: "Letzte Bestellung",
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
      payment: "Zahlung oder Karteneingabe verlangt \u2014 gestoppt",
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
      completed: "Orders",
      lastOrder: "Last order",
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
      payment: "Payment or card entry required \u2014 stopped",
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
      (document.documentElement || document.body).appendChild(host);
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
    setText(shadow2, "pfc-order-label", t(lang, "lastOrder"));
    setText(shadow2, "pfc-total-label", t(lang, "lastTotal"));
    setText(shadow2, "pfc-log-label", t(lang, "log"));
    setText(shadow2, "pfc-status", status);
    setText(shadow2, "pfc-count", String(session2.purchases));
    setText(shadow2, "pfc-order", session2.lastOrderNumber || t(lang, "none"));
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
      <div class="row"><span class="muted" id="pfc-order-label"></span><span id="pfc-order"></span></div>
      <div class="row"><span class="muted" id="pfc-total-label"></span><span id="pfc-total"></span></div>
      <div class="muted" id="pfc-log-label"></div>
      <pre id="pfc-log"></pre>
    </div>
  `;
  }

  // src/storage.ts
  var STORAGE_KEY = "psn-free-checkout-v1";
  var RUNTIME_KEY = "psn-free-checkout-runtime-v1";
  var SESSION_MARK = "psn-free-checkout-session-mark";
  function emptySession(sessionId = "") {
    return {
      sessionId,
      purchases: 0,
      pausedReason: null,
      lastTotal: null,
      lastOrderNumber: null,
      countedOrders: [],
      log: [],
      consecutiveErrors: 0,
      purchaseClickedAt: null
    };
  }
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
  function readShared(key, fallback) {
    try {
      if (typeof GM_getValue === "function") {
        const value = GM_getValue(key, fallback);
        return value == null ? fallback : value;
      }
    } catch {
    }
    return readLocal(key, fallback);
  }
  function writeShared(key, value) {
    try {
      if (typeof GM_setValue === "function") GM_setValue(key, value);
    } catch {
    }
    writeLocal(key, value);
  }
  function loadSettings() {
    return normalizeSettings(readShared(STORAGE_KEY, {}));
  }
  function saveSettings(settings2) {
    writeShared(STORAGE_KEY, normalizeSettings(settings2));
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
    const stored = readShared(RUNTIME_KEY, emptySession());
    return {
      ...emptySession(stored.sessionId || ""),
      ...stored,
      purchases: Number(stored.purchases) || 0,
      countedOrders: Array.isArray(stored.countedOrders) ? stored.countedOrders : [],
      log: Array.isArray(stored.log) ? stored.log.slice(-20) : [],
      consecutiveErrors: Number(stored.consecutiveErrors) || 0,
      purchaseClickedAt: stored.purchaseClickedAt ?? null
    };
  }
  function saveSession(session2) {
    writeShared(RUNTIME_KEY, { ...session2, log: session2.log.slice(-20) });
  }
  function pushLog(session2, message) {
    const stamp = (/* @__PURE__ */ new Date()).toLocaleTimeString();
    const log2 = [...session2.log, `${stamp} ${message}`].slice(-20);
    return { ...session2, log: log2 };
  }
  function resetSessionIfNewStoreVisit() {
    let mark = "";
    try {
      mark = sessionStorage.getItem(SESSION_MARK) || "";
    } catch {
      mark = "";
    }
    const current = loadSession();
    if (mark && current.sessionId === mark) return current;
    const sessionId = mark || `${Date.now()}`;
    try {
      sessionStorage.setItem(SESSION_MARK, sessionId);
    } catch {
    }
    const fresh = emptySession(sessionId);
    saveSession(fresh);
    return fresh;
  }
  function watchSharedState(onChange) {
    try {
      if (typeof GM_addValueChangeListener === "function") {
        GM_addValueChangeListener(RUNTIME_KEY, () => onChange());
        GM_addValueChangeListener(STORAGE_KEY, () => onChange());
      }
    } catch {
    }
    window.setInterval(onChange, 1e3);
  }

  // src/runtime.ts
  var settings = loadSettings();
  var session = loadSession();
  var timer = null;
  var busy = false;
  var shadow = null;
  var iframeClicked = false;
  function isTopWindow() {
    try {
      return window.top === window;
    } catch {
      return true;
    }
  }
  function isTestHarness() {
    try {
      return window.__PSN_FREE_CHECKOUT_TEST__ === true;
    } catch {
      return false;
    }
  }
  function isStoreHost() {
    return location.hostname === STORE_HOST || isTestHarness();
  }
  function isCheckoutHost() {
    return location.hostname === CHECKOUT_HOST || isTestHarness();
  }
  function isCartIframe() {
    if (isTopWindow()) return false;
    if (!isCheckoutHost()) return false;
    return /\/cart\b/i.test(location.pathname) || /\/unified\/cart\b/i.test(location.pathname);
  }
  function log(message) {
    session = pushLog(loadSession(), message);
    saveSession(session);
    refreshPanel();
  }
  function refreshPanel() {
    if (!shadow) return;
    settings = loadSettings();
    session = loadSession();
    renderPanel(shadow, settings, session, currentStatus());
  }
  function localizeReason(reason, lang) {
    if (lang === "en") return reason;
    return reason.replace(/^cart is empty$/, "Warenkorb ist leer").replace(/^cart mentions a subscription$/, "Warenkorb erw\xE4hnt ein Abonnement").replace(/^no line-item prices found$/, "Keine Artikelpreise gefunden").replace(/^order total could not be found$/, "Bestellsumme nicht gefunden").replace(/^order total could not be parsed: /, "Bestellsumme nicht lesbar: ").replace(/^order total is negative /, "Bestellsumme ist negativ ").replace(/^order total is not zero /, "Bestellsumme ist nicht null ").replace(/^line item (\d+) price could not be parsed: /, "Artikel $1: Preis nicht lesbar: ").replace(/^line item (\d+) is negative /, "Artikel $1 ist negativ ").replace(/^line item (\d+) is not free /, "Artikel $1 ist nicht kostenlos ");
  }
  function currentStatus() {
    const lang = settings.lang;
    if (session.pausedReason) return `${t(lang, "paused")}: ${localizeReason(session.pausedReason, lang)}`;
    if (!settings.running) return t(lang, "idle");
    return t(lang, "running");
  }
  function pauseAuto(reason) {
    settings = { ...loadSettings(), running: false };
    session = { ...loadSession(), pausedReason: reason, consecutiveErrors: 0, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    log(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
    notifyUser(t(settings.lang, "title"), localizeReason(reason, settings.lang), settings.notifications);
    refreshPanel();
  }
  function schedule(delayMs) {
    if (timer != null) window.clearTimeout(timer);
    settings = loadSettings();
    if (!settings.running) return;
    const wait2 = delayMs ?? (isTestHarness() ? 350 : nextWaitMs(settings.intervalSec, loadSession().consecutiveErrors));
    timer = window.setTimeout(() => {
      void tick();
    }, wait2);
  }
  async function tick() {
    settings = loadSettings();
    session = loadSession();
    if (!settings.running || busy) {
      schedule();
      return;
    }
    busy = true;
    try {
      await runCycle();
    } catch (error) {
      session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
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
    if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) {
      handleConfirmation();
      return;
    }
    if (isCartIframe()) {
      await handleCartIframe();
      return;
    }
    if (isTopWindow() && isStoreHost()) {
      handleStoreTop();
    }
  }
  function handleStoreTop() {
    if (loadSession().purchaseClickedAt) {
      const blocker = detectVisibleBlocker();
      if (blocker) {
        pauseAuto(t(settings.lang, blocker));
        return;
      }
    }
    if (findCartIframe()) return;
    const count = readHeaderCartCount();
    if (count == null) {
      session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
      saveSession(session);
      log("Warenkorb-Schaltfl\xE4che nicht gefunden");
      return;
    }
    if (count <= 0) {
      log(t(settings.lang, "empty"));
      return;
    }
    const button = findHeaderCartButton();
    if (button && safeClick(button)) {
      log(`Warenkorb ge\xF6ffnet (${count})`);
      return;
    }
    session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
    saveSession(session);
    log("Warenkorb konnte nicht ge\xF6ffnet werden");
  }
  async function handleCartIframe() {
    if (session.purchaseClickedAt && Date.now() - session.purchaseClickedAt < 2e4) {
      const blocker2 = detectVisibleBlocker();
      if (blocker2) {
        pauseAuto(t(settings.lang, blocker2));
      }
      return;
    }
    if (!cartReady()) {
      log("Warenkorb im iframe noch nicht lesbar");
      return;
    }
    const itemPriceTexts = collectItemPriceTexts();
    const totalText = collectTotalText();
    session = { ...loadSession(), lastTotal: totalText };
    saveSession(session);
    const snapshot = {
      empty: false,
      totalText,
      itemPriceTexts,
      cartText: collectCartItemText()
    };
    const decision = decideFreeCart(snapshot);
    if (decision.action !== "checkout") {
      pauseAuto(decision.reason);
      return;
    }
    const again = decideFreeCart({
      empty: false,
      totalText: collectTotalText(),
      itemPriceTexts: collectItemPriceTexts(),
      cartText: collectCartItemText()
    });
    if (again.action !== "checkout") {
      pauseAuto(again.reason);
      return;
    }
    log(`${t(settings.lang, "freeOk")} (${totalText})`);
    tickConsentCheckboxes();
    await wait(isTestHarness() ? 50 : 250);
    const recheck = decideFreeCart({
      empty: false,
      totalText: collectTotalText(),
      itemPriceTexts: collectItemPriceTexts(),
      cartText: collectCartItemText()
    });
    if (recheck.action !== "checkout") {
      pauseAuto(recheck.reason);
      return;
    }
    const button = findPurchaseButton();
    if (!button) {
      log("Kaufschaltfl\xE4che noch nicht bereit");
      return;
    }
    if (iframeClicked) return;
    iframeClicked = true;
    session = { ...loadSession(), purchaseClickedAt: Date.now(), consecutiveErrors: 0 };
    saveSession(session);
    if (!safeClick(button)) {
      iframeClicked = false;
      pauseAuto("Kaufschaltfl\xE4che ist gesperrt");
      return;
    }
    log("Bestellen und bezahlen geklickt");
    await wait(isTestHarness() ? 200 : 1500);
    const blocker = detectVisibleBlocker();
    if (blocker) pauseAuto(t(settings.lang, blocker));
  }
  function handleConfirmation() {
    const orderNumber = readOrderNumber() || location.pathname.split("/").pop() || "";
    session = loadSession();
    if (orderNumber && !session.countedOrders.includes(orderNumber)) {
      session = {
        ...session,
        purchases: session.purchases + 1,
        lastOrderNumber: orderNumber,
        countedOrders: [...session.countedOrders, orderNumber].slice(-50),
        purchaseClickedAt: null,
        consecutiveErrors: 0
      };
      saveSession(session);
      log(`Gratis-Checkout abgeschlossen (${session.purchases}), Bestellung ${orderNumber}`);
    }
    const target = readRedirectUrl() || `https://store.playstation.com/${storeLocalePath()}${STORE_LATEST_PATH}`;
    const delay = isTestHarness() ? 1600 : 2500;
    window.setTimeout(() => {
      if (!loadSettings().running) return;
      if (isTestHarness()) {
        location.assign("/de-de/pages/latest");
        return;
      }
      location.assign(target);
    }, delay);
  }
  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }
  function start() {
    settings = { ...loadSettings(), running: true };
    session = { ...loadSession(), pausedReason: null, consecutiveErrors: 0, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    iframeClicked = false;
    log(t(settings.lang, "running"));
    schedule(isTestHarness() ? 150 : 400);
  }
  function stop() {
    settings = { ...loadSettings(), running: false };
    session = { ...loadSession(), pausedReason: null, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    if (timer != null) window.clearTimeout(timer);
    timer = null;
    log(t(settings.lang, "stopped"));
  }
  function boot() {
    if (!document.documentElement) {
      document.addEventListener("DOMContentLoaded", () => boot(), { once: true });
      return;
    }
    settings = loadSettings();
    if (isTopWindow() && isStoreHost()) {
      session = resetSessionIfNewStoreVisit();
    } else {
      session = loadSession();
    }
    if (isTopWindow() && (isStoreHost() || isCheckoutHost())) {
      shadow = ensurePanel({
        onStart: start,
        onStop: stop,
        onLang: () => {
          settings = { ...loadSettings(), lang: loadSettings().lang === "de" ? "en" : "de" };
          saveSettings(settings);
          refreshPanel();
        },
        onInterval: (value) => {
          settings = { ...loadSettings(), intervalSec: clampIntervalSec(value) };
          saveSettings(settings);
          refreshPanel();
        },
        onMaxPurchases: (value) => {
          settings = { ...loadSettings(), maxPurchases: clampMaxPurchases(value) };
          saveSettings(settings);
          refreshPanel();
        }
      });
      refreshPanel();
      watchSharedState(() => refreshPanel());
    }
    if (settings.running) schedule(isTestHarness() ? 200 : 700);
  }

  // src/main.ts
  boot();
})();
