// ==UserScript==
// @name         PSN Free Checkout
// @name:de      PSN Gratis-Checkout
// @namespace    https://github.com/Robfreak/psn-free-checkout
// @version      1.3.2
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
      prices.push(chosen);
      const other = visibleText(itemPrice);
      if (finalPrice && itemPrice && other && other !== chosen) prices.push(other);
    }
    return prices;
  }
  function collectCartItemText() {
    return cartTiles().map((tile) => visibleText(tile)).join(" ");
  }
  var PRICE_TOKEN = /(kostenlos|gratis|free|inbegriffen|enthalten|included|-?[€$£]\s?\d[\d.,]*|-?\d[\d.,]*\s?(€|eur|\$|£))/i;
  function ownText(el) {
    let t2 = "";
    el.childNodes.forEach((n) => {
      if (n.nodeType === 3) t2 += n.textContent || "";
    });
    return t2.replace(/\s+/g, " ").trim();
  }
  function allElementsDeep(root = document, out = []) {
    root.querySelectorAll("*").forEach((el) => {
      out.push(el);
      const sr = el.shadowRoot;
      if (sr) allElementsDeep(sr, out);
    });
    return out;
  }
  function collectTotalText() {
    const lines = queryAll(SELECTORS.totalLine);
    for (const line of lines) {
      for (const value of queryAll(SELECTORS.totalValue, line)) {
        const text = visibleText(value);
        if (text) return text;
      }
    }
    for (const line of lines) {
      const label = visibleText(queryFirst(['[data-testid="payment-summary-line-label"]'], line));
      let text = visibleText(line);
      if (label && text.startsWith(label)) text = text.slice(label.length).trim();
      const m = text.match(/(kostenlos|gratis|free|inbegriffen|enthalten|included|-?[^\s\d]{0,4}\s?\d[\d.,\s]*\s?[^\s\d]{0,4})\s*$/i);
      if (m && m[1].trim()) return m[1].trim();
    }
    for (const label of queryAll(['[data-testid="payment-summary-line-label"]'])) {
      const l = visibleText(label).toLowerCase();
      if (!/^(gesamt|total)/.test(l)) continue;
      const parent = label.parentElement;
      const value = parent ? queryFirst(SELECTORS.totalValue, parent) : null;
      const text = visibleText(value);
      if (text) return text;
    }
    for (const el of allElementsDeep()) {
      const own = ownText(el);
      if (!/^(gesamt|total|gesamtbetrag|summe)\b/i.test(own)) continue;
      let node = el;
      for (let depth = 0; depth < 3 && node; depth++) {
        const parent = node.parentElement;
        if (!parent) break;
        const rest = visibleText(parent).replace(visibleText(node), " ").trim();
        const m = rest.match(PRICE_TOKEN);
        if (m) return m[0].trim();
        node = parent;
      }
    }
    return null;
  }
  function describeTotalArea() {
    const lines = queryAll(SELECTORS.totalLine);
    const all = allElementsDeep();
    const shadows = all.filter((e) => e.shadowRoot).length;
    const hits = all.filter((e) => /gesamt|total|summe|€|kostenlos|bestellen/i.test(ownText(e))).slice(0, 15).map((e) => {
      const tid = e.getAttribute("data-testid") || e.getAttribute("data-qa") || "";
      const ptid = e.parentElement?.getAttribute("data-testid") || e.parentElement?.getAttribute("data-qa") || "";
      return `${e.tagName.toLowerCase()}[${tid}|p:${ptid}|${e.className && typeof e.className === "string" ? e.className.slice(0, 40) : ""}]="${ownText(e).slice(0, 40)}"`;
    });
    const testids = Array.from(new Set(all.map((e) => e.getAttribute("data-testid")).filter(Boolean))).slice(0, 60);
    return `totalLines=${lines.length} w=${window.innerWidth} shadows=${shadows} hits=${JSON.stringify(hits)} testids=${JSON.stringify(testids)}`;
  }
  function cartReady() {
    const tiles = cartTiles();
    if (!tiles.length) return false;
    return tiles.every((tile) => {
      const finalPrice = queryFirst(SELECTORS.itemFinalPrice, tile);
      const itemPrice = tile.querySelector('[data-testid="item-price"]');
      return Boolean(visibleText(finalPrice) || visibleText(itemPrice));
    });
  }
  function consentBoxes() {
    const boxes = /* @__PURE__ */ new Set();
    for (const el of queryAll(SELECTORS.consentCheckbox)) {
      if (el instanceof HTMLInputElement) boxes.add(el);
    }
    document.querySelectorAll('label.verification-warning, label[for^="verification-"]').forEach((label) => {
      const id = label.getAttribute("for");
      const input = id ? document.getElementById(id) : label.querySelector("input[type='checkbox']");
      if (input instanceof HTMLInputElement) boxes.add(input);
    });
    return [...boxes].filter((box) => box.type === "checkbox");
  }
  function labelFor(box) {
    if (box.id) {
      const byFor = document.querySelector(`label[for="${CSS.escape(box.id)}"]`);
      if (byFor instanceof HTMLElement) return byFor;
    }
    const closest = box.closest("label");
    return closest instanceof HTMLElement ? closest : null;
  }
  function inspectConsentCheckboxes() {
    const boxes = consentBoxes();
    return {
      found: boxes.length,
      checked: boxes.filter((box) => box.checked).length,
      ids: boxes.map((box) => box.id || box.className || "checkbox")
    };
  }
  function tickConsentCheckboxes() {
    const boxes = consentBoxes();
    const result = {
      found: boxes.length,
      alreadyChecked: 0,
      clicked: 0,
      labelClicked: 0,
      checkedAfter: 0
    };
    for (const box of boxes) {
      if (box.disabled) continue;
      if (box.checked) {
        result.alreadyChecked += 1;
        continue;
      }
      try {
        box.scrollIntoView({ block: "center" });
      } catch {
      }
      const label = labelFor(box);
      if (!isVisible(box) && label) {
        label.click();
        result.labelClicked += 1;
      } else {
        box.click();
        result.clicked += 1;
      }
      if (!box.checked && label) {
        label.click();
        result.labelClicked += 1;
      }
      if (!box.checked) {
        box.click();
        result.clicked += 1;
      }
    }
    result.checkedAfter = consentBoxes().filter((box) => box.checked).length;
    return result;
  }
  function inspectPurchaseButton() {
    const candidates = [];
    const add = (el) => {
      if (el instanceof HTMLButtonElement && !candidates.includes(el)) candidates.push(el);
    };
    const deep = allElementsDeep();
    for (const wrap of deep.filter((el) => el.getAttribute("data-testid") === "confirm-purchase-button")) {
      if (wrap instanceof HTMLButtonElement) add(wrap);
      const inner = [];
      const sr = wrap.shadowRoot;
      if (sr) allElementsDeep(sr, inner);
      allElementsDeep(wrap, inner);
      inner.filter((el) => el.tagName === "BUTTON").forEach(add);
    }
    for (const el of deep) {
      if (el.tagName !== "BUTTON") continue;
      const aria = normalizeLabel(el.getAttribute("aria-label") || "");
      const text = normalizeLabel(visibleText(el));
      if (PURCHASE_ARIA.some((label) => aria.includes(label) || text === label || text.startsWith(label))) add(el);
    }
    for (const button of candidates) {
      const label = `${visibleText(button)} ${button.getAttribute("aria-label") || ""}`.trim();
      if (isDeniedClick(label)) continue;
      const disabled = Boolean(button.disabled) || button.getAttribute("aria-disabled") === "true";
      return {
        found: true,
        disabled,
        visible: isVisible(button),
        label,
        button
      };
    }
    return { found: false, disabled: true, visible: false, label: "", button: null };
  }
  function findPurchaseButton() {
    const state = inspectPurchaseButton();
    if (!state.button || state.disabled) return null;
    return state.button;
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
  function describeButtons() {
    const out = [];
    allElementsDeep().filter((e) => e.matches("button, [role='button'], input[type='submit']")).forEach((b) => {
      const el = b;
      const tid = el.getAttribute("data-testid") || el.closest("[data-testid]")?.getAttribute("data-testid") || "";
      out.push(`"${visibleText(el).slice(0, 40)}"|aria="${(el.getAttribute("aria-label") || "").slice(0, 40)}"|tid=${tid}|dis=${el.disabled || el.getAttribute("aria-disabled") === "true"}|vis=${isVisible(el)}`);
    });
    return `buttons(${out.length}): ${out.slice(0, 30).join(" ; ")}`;
  }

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
        action: "checkout",
        reason: "no total shown; every line item is free",
        pause: false,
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

  // src/core/heartbeat.ts
  var IFRAME_HEARTBEAT_TIMEOUT_MS = 1e4;
  function iframeReportState(cartOpen, cartOpenedAt, heartbeatAt, now, timeoutMs = IFRAME_HEARTBEAT_TIMEOUT_MS) {
    if (!cartOpen || cartOpenedAt == null) return "idle";
    if (heartbeatAt != null && heartbeatAt >= cartOpenedAt) return "ok";
    if (now - cartOpenedAt < timeoutMs) return "waiting";
    return "missing";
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
      cartFrame: "Warenkorb-Fenster",
      log: "Protokoll",
      copyLog: "Log kopieren",
      copied: "Log kopiert",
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
      iframeIdle: "\u2014",
      iframeWaiting: "warte auf Meldung \u2026",
      iframeOk: "gemeldet",
      iframeMissing: "Script l\xE4uft nicht im Warenkorb-Fenster \u2013 in Tampermonkey pr\xFCfen, ob checkout.playstation.com erlaubt ist",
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
      cartFrame: "Cart frame",
      log: "Log",
      copyLog: "Copy log",
      copied: "Log copied",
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
      iframeIdle: "\u2014",
      iframeWaiting: "waiting for report\u2026",
      iframeOk: "reported",
      iframeMissing: "Script is not running in the cart frame \u2013 check in Tampermonkey whether checkout.playstation.com is allowed",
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
  function renderPanel(shadow2, settings2, session2, status, iframeStatus, iframeMissing2) {
    const lang = settings2.lang;
    setText(shadow2, "pfc-title", t(lang, "title"));
    setText(shadow2, "pfc-start", t(lang, "start"));
    setText(shadow2, "pfc-stop", t(lang, "stop"));
    setText(shadow2, "pfc-lang", t(lang, "langToggle"));
    setText(shadow2, "pfc-copy", t(lang, "copyLog"));
    setText(shadow2, "pfc-status-label", t(lang, "status"));
    setText(shadow2, "pfc-interval-label", t(lang, "interval"));
    setText(shadow2, "pfc-max-label", t(lang, "maxPurchases"));
    setText(shadow2, "pfc-count-label", t(lang, "completed"));
    setText(shadow2, "pfc-order-label", t(lang, "lastOrder"));
    setText(shadow2, "pfc-total-label", t(lang, "lastTotal"));
    setText(shadow2, "pfc-frame-label", t(lang, "cartFrame"));
    setText(shadow2, "pfc-log-label", t(lang, "log"));
    setText(shadow2, "pfc-status", status);
    setText(shadow2, "pfc-count", String(session2.purchases));
    setText(shadow2, "pfc-order", session2.lastOrderNumber || t(lang, "none"));
    setText(shadow2, "pfc-total", session2.lastTotal || t(lang, "none"));
    setText(shadow2, "pfc-frame", iframeStatus);
    const frame = shadow2.getElementById("pfc-frame");
    if (frame) frame.classList.toggle("warn", iframeMissing2);
    const interval = shadow2.getElementById("pfc-interval");
    if (interval && document.activeElement !== interval) interval.value = String(settings2.intervalSec);
    const max = shadow2.getElementById("pfc-max");
    if (max && document.activeElement !== max) max.value = String(settings2.maxPurchases);
    const log = shadow2.getElementById("pfc-log");
    if (log) {
      log.textContent = session2.log.length ? session2.log.join("\n") : t(lang, "none");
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
    shadow2.getElementById("pfc-copy")?.addEventListener("click", () => handlers.onCopyLog());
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
        width: 320px;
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
      #pfc-lang, #pfc-copy { background: #31425c; }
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
      #pfc-frame.warn { color: #ffb4b4; font-weight: 600; }
      #pfc-log {
        white-space: pre-wrap;
        max-height: 180px;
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
        <button id="pfc-copy" type="button"></button>
      </div>
      <div class="row"><span class="muted" id="pfc-status-label"></span><span id="pfc-status" class="grow"></span></div>
      <div class="row"><label class="muted grow" id="pfc-interval-label"></label><input id="pfc-interval" type="number" min="15" step="1"></div>
      <div class="row"><label class="muted grow" id="pfc-max-label"></label><input id="pfc-max" type="number" min="1" step="1"></div>
      <div class="row"><span class="muted" id="pfc-count-label"></span><span id="pfc-count"></span></div>
      <div class="row"><span class="muted" id="pfc-order-label"></span><span id="pfc-order"></span></div>
      <div class="row"><span class="muted" id="pfc-total-label"></span><span id="pfc-total"></span></div>
      <div class="row"><span class="muted" id="pfc-frame-label"></span><span id="pfc-frame" class="grow"></span></div>
      <div class="muted" id="pfc-log-label"></div>
      <pre id="pfc-log"></pre>
    </div>
  `;
  }

  // src/storage.ts
  var STORAGE_KEY = "psn-free-checkout-v1";
  var RUNTIME_KEY = "psn-free-checkout-runtime-v1";
  var LOG_KEY = "psn-free-checkout-log-v1";
  var HEARTBEAT_KEY = "psn-free-checkout-iframe-heartbeat-v1";
  var CART_OPENED_KEY = "psn-free-checkout-cart-opened-v1";
  var SESSION_MARK = "psn-free-checkout-session-mark";
  var LOG_LIMIT = 80;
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
      return JSON.parse(raw);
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
      log: loadLog(),
      consecutiveErrors: Number(stored.consecutiveErrors) || 0,
      purchaseClickedAt: stored.purchaseClickedAt ?? null
    };
  }
  function saveSession(session2) {
    const { log: _log, ...rest } = session2;
    writeShared(RUNTIME_KEY, rest);
  }
  function loadLog() {
    const stored = readShared(LOG_KEY, []);
    return Array.isArray(stored) ? stored.filter((line) => typeof line === "string").slice(-LOG_LIMIT) : [];
  }
  function appendLog(message) {
    const stamp = (/* @__PURE__ */ new Date()).toLocaleTimeString();
    const entry = `${stamp} ${message}`;
    for (let attempt = 0; attempt < 4; attempt++) {
      const next = [...loadLog(), entry].slice(-LOG_LIMIT);
      writeShared(LOG_KEY, next);
      const verify = loadLog();
      if (verify.includes(entry)) return verify;
    }
    return loadLog();
  }
  function clearLog() {
    writeShared(LOG_KEY, []);
  }
  function pushLog(session2, message) {
    return { ...session2, log: appendLog(message) };
  }
  function writeIframeHeartbeat(href) {
    writeShared(HEARTBEAT_KEY, { at: Date.now(), href });
  }
  function loadIframeHeartbeat() {
    const stored = readShared(HEARTBEAT_KEY, null);
    if (!stored || typeof stored.at !== "number") return null;
    return { at: stored.at, href: typeof stored.href === "string" ? stored.href : "" };
  }
  function markCartOpened(at = Date.now()) {
    const current = loadCartOpenedAt();
    if (current != null) return current;
    writeShared(CART_OPENED_KEY, at);
    return at;
  }
  function loadCartOpenedAt() {
    const stored = readShared(CART_OPENED_KEY, null);
    return typeof stored === "number" ? stored : null;
  }
  function clearCartOpened() {
    writeShared(CART_OPENED_KEY, null);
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
    clearLog();
    clearCartOpened();
    return fresh;
  }
  function watchSharedState(onChange) {
    try {
      if (typeof GM_addValueChangeListener === "function") {
        for (const key of [RUNTIME_KEY, STORAGE_KEY, LOG_KEY, HEARTBEAT_KEY, CART_OPENED_KEY]) {
          GM_addValueChangeListener(key, () => onChange());
        }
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
  var purchaseClicked = false;
  var heartbeatTimer = null;
  var sharedWatchStarted = false;
  var sawCartIframe = false;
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
  function frameRole() {
    if (isCartIframe()) return "iframe-cart";
    if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) return "top-confirmation";
    if (isTopWindow() && isStoreHost()) return "top-store";
    if (isTopWindow() && isCheckoutHost()) return "top-checkout";
    return isTopWindow() ? "top-other" : "iframe-other";
  }
  function cartWaitMs() {
    return isTestHarness() ? 4e3 : 2e4;
  }
  function buttonWaitMs() {
    return isTestHarness() ? 2e3 : 5e3;
  }
  function confirmWaitMs() {
    return isTestHarness() ? 4e3 : 2e4;
  }
  function heartbeatTimeoutMs() {
    return isTestHarness() ? 3e3 : IFRAME_HEARTBEAT_TIMEOUT_MS;
  }
  function debug(message) {
    console.log(`[PFC] ${message}`);
    session = pushLog(loadSession(), `[PFC] ${message}`);
    refreshPanel();
  }
  function refreshPanel() {
    if (!shadow) return;
    settings = loadSettings();
    session = loadSession();
    session = { ...session, log: loadLog() };
    renderPanel(shadow, settings, session, currentStatus(), iframeStatusText(), iframeMissing());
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
  function currentIframeState() {
    return iframeReportState(
      Boolean(findCartIframe()),
      loadCartOpenedAt(),
      loadIframeHeartbeat()?.at ?? null,
      Date.now(),
      heartbeatTimeoutMs()
    );
  }
  function iframeMissing() {
    return isTopWindow() && isStoreHost() && currentIframeState() === "missing";
  }
  function iframeStatusText() {
    const lang = settings.lang;
    const state = isTopWindow() && isStoreHost() ? currentIframeState() : "idle";
    if (state === "ok") return t(lang, "iframeOk");
    if (state === "waiting") return t(lang, "iframeWaiting");
    if (state === "missing") return t(lang, "iframeMissing");
    return t(lang, "iframeIdle");
  }
  function pauseAuto(reason) {
    settings = { ...loadSettings(), running: false };
    session = { ...loadSession(), pausedReason: reason, consecutiveErrors: 0, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    debug(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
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
      debug(`Fehler: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy = false;
      schedule();
    }
  }
  async function runCycle() {
    settings = loadSettings();
    session = loadSession();
    debug(`cycle on ${frameRole()} ${location.href}`);
    if (!settings.running) {
      debug("auto mode is off");
      return;
    }
    if (session.purchases >= settings.maxPurchases) {
      pauseAuto(t(settings.lang, "limit"));
      return;
    }
    if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) {
      handleConfirmation();
      return;
    }
    if (isCartIframe()) {
      await handleCartFrame();
      return;
    }
    if (isTopWindow() && isStoreHost()) {
      handleStoreTop();
      return;
    }
    debug(`no handler for ${frameRole()}`);
  }
  function handleStoreTop() {
    if (loadSession().purchaseClickedAt) {
      const blocker = detectVisibleBlocker();
      if (blocker) {
        debug(`visible blocker on top page after click: ${blocker}`);
        pauseAuto(t(settings.lang, blocker));
        return;
      }
    }
    const iframe = findCartIframe();
    if (iframe) {
      const openedAt = markCartOpened();
      const state = iframeReportState(
        true,
        openedAt,
        loadIframeHeartbeat()?.at ?? null,
        Date.now(),
        heartbeatTimeoutMs()
      );
      debug(`cart iframe already open, heartbeat=${state}`);
      if (state === "missing") debug(t(settings.lang, "iframeMissing"));
      refreshPanel();
      return;
    }
    clearCartOpened();
    const count = readHeaderCartCount();
    if (count == null) {
      session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
      saveSession(session);
      debug("header cart button not found");
      return;
    }
    debug(`header cart count=${count}`);
    if (count <= 0) {
      debug(t(settings.lang, "empty"));
      return;
    }
    const button = findHeaderCartButton();
    if (button && safeClick(button)) {
      markCartOpened();
      debug(`clicked header cart button (${count})`);
      return;
    }
    session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
    saveSession(session);
    debug("header cart button click failed");
  }
  function describePrices(itemPriceTexts, totalText) {
    debug(`tiles found=${cartTiles().length}`);
    itemPriceTexts.forEach((text, index) => {
      const parsed = parsePrice(text);
      debug(
        parsed.ok ? `item ${index + 1} price "${text}" -> ${parsed.amount}` : `item ${index + 1} price "${text}" unparsed: ${parsed.reason}`
      );
    });
    if (totalText == null) {
      debug("total missing from payment-summary-total-line");
      return;
    }
    const total = parsePrice(totalText);
    debug(total.ok ? `total "${totalText}" -> ${total.amount}` : `total "${totalText}" unparsed: ${total.reason}`);
  }
  async function pollUntil(label, timeoutMs, check) {
    const started = Date.now();
    debug(`wait start: ${label}, timeout ${timeoutMs} ms`);
    while (Date.now() - started < timeoutMs) {
      if (check()) {
        debug(`wait ok: ${label} after ${Date.now() - started} ms`);
        return true;
      }
      await wait(isTestHarness() ? 80 : 200);
    }
    debug(`timeout: ${label} after ${timeoutMs} ms`);
    return false;
  }
  async function handleCartFrame() {
    writeIframeHeartbeat(location.href);
    if (session.purchaseClickedAt && Date.now() - session.purchaseClickedAt < confirmWaitMs()) {
      debug("purchase already clicked this cycle, checking blockers and confirmation");
      await waitForConfirmationOrBlocker();
      return;
    }
    const ready = await pollUntil("cart tiles and total", cartWaitMs(), () => cartReady());
    if (!ready) {
      debug(
        `cart not ready: tiles=${cartTiles().length} prices=${collectItemPriceTexts().length} total=${collectTotalText() ?? "null"}`
      );
      debug(describeTotalArea());
      session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
      saveSession(session);
      return;
    }
    const itemPriceTexts = collectItemPriceTexts();
    const totalText = collectTotalText();
    describePrices(itemPriceTexts, totalText);
    session = { ...loadSession(), lastTotal: totalText };
    saveSession(session);
    const snapshot = {
      empty: false,
      totalText,
      itemPriceTexts,
      cartText: collectCartItemText()
    };
    const decision = decideFreeCart(snapshot);
    debug(`free-cart decision=${decision.action} reason=${decision.reason}`);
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
    debug(`free-cart recheck=${again.action} reason=${again.reason}`);
    if (again.action !== "checkout") {
      pauseAuto(again.reason);
      return;
    }
    debug(`${t(settings.lang, "freeOk")} (${totalText})`);
    const consentBefore = inspectConsentCheckboxes();
    debug(
      `consent found=${consentBefore.found} checked=${consentBefore.checked} ids=${consentBefore.ids.join(",") || "none"}`
    );
    const tickResult = tickConsentCheckboxes();
    debug(
      `consent click: found=${tickResult.found} already=${tickResult.alreadyChecked} clicked=${tickResult.clicked} labelClicked=${tickResult.labelClicked} checkedAfter=${tickResult.checkedAfter}`
    );
    const enabled = await pollUntil("purchase button enabled", buttonWaitMs(), () => findPurchaseButton() != null);
    const buttonState = inspectPurchaseButton();
    debug(
      `purchase button found=${buttonState.found} disabled=${buttonState.disabled} visible=${buttonState.visible} label="${buttonState.label}"`
    );
    if (!enabled) {
      debug("timeout: inner purchase button stayed disabled or missing after consent");
      debug(describeButtons());
      debug(describeTotalArea());
      return;
    }
    const recheck = decideFreeCart({
      empty: false,
      totalText: collectTotalText(),
      itemPriceTexts: collectItemPriceTexts(),
      cartText: collectCartItemText()
    });
    debug(`free-cart final check=${recheck.action} reason=${recheck.reason}`);
    if (recheck.action !== "checkout") {
      pauseAuto(recheck.reason);
      return;
    }
    const button = findPurchaseButton();
    if (!button) {
      debug("purchase button disappeared before click");
      return;
    }
    if (purchaseClicked) {
      debug("purchase already clicked in this frame");
      return;
    }
    purchaseClicked = true;
    session = { ...loadSession(), purchaseClickedAt: Date.now(), consecutiveErrors: 0 };
    saveSession(session);
    if (!safeClick(button)) {
      purchaseClicked = false;
      pauseAuto("Kaufschaltfl\xE4che ist gesperrt");
      return;
    }
    debug("purchase click done");
    await waitForConfirmationOrBlocker();
  }
  async function waitForConfirmationOrBlocker() {
    const started = Date.now();
    const timeoutMs = confirmWaitMs();
    debug(`wait start: confirmation or blocker, timeout ${timeoutMs} ms`);
    while (Date.now() - started < timeoutMs) {
      if (isOrderConfirmationPage()) {
        debug(`confirmation detected in this frame after ${Date.now() - started} ms`);
        return;
      }
      const blocker = detectVisibleBlocker();
      if (blocker) {
        debug(`visible blocker after click: ${blocker}`);
        pauseAuto(t(settings.lang, blocker));
        return;
      }
      await wait(isTestHarness() ? 80 : 250);
    }
    debug(
      `timeout: no confirmation URL /post-purchase/order-confirmation/ and no data-qa=order-confirmation-greeting after ${timeoutMs} ms`
    );
  }
  function handleConfirmation() {
    clearCartOpened();
    const orderNumber = readOrderNumber() || location.pathname.split("/").pop() || "";
    debug(`confirmation page, order=${orderNumber || "missing"}`);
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
      debug(`Gratis-Checkout abgeschlossen (${session.purchases}), Bestellung ${orderNumber}`);
    } else {
      debug(`order ${orderNumber || "missing"} already counted or empty`);
    }
    const target = readRedirectUrl() || `https://store.playstation.com/${storeLocalePath()}${STORE_LATEST_PATH}`;
    const delay = isTestHarness() ? 1600 : 2500;
    debug(`returning to store in ${delay} ms: ${isTestHarness() ? "/de-de/pages/latest" : target}`);
    window.setTimeout(() => {
      if (!loadSettings().running) {
        debug("skip return to store because auto mode is off");
        return;
      }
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
    purchaseClicked = false;
    debug(t(settings.lang, "running"));
    schedule(isTestHarness() ? 150 : 400);
  }
  function stop() {
    settings = { ...loadSettings(), running: false };
    session = { ...loadSession(), pausedReason: null, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    if (timer != null) window.clearTimeout(timer);
    timer = null;
    debug(t(settings.lang, "stopped"));
  }
  async function copyLog() {
    const text = loadLog().join("\n");
    try {
      await navigator.clipboard.writeText(text);
      debug(t(loadSettings().lang, "copied"));
    } catch (error) {
      debug(`copy log failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  function startSharedWatch(onChange) {
    if (sharedWatchStarted) return;
    sharedWatchStarted = true;
    watchSharedState(onChange);
  }
  function startIframeHeartbeat() {
    writeIframeHeartbeat(location.href);
    if (heartbeatTimer != null) return;
    heartbeatTimer = window.setInterval(() => {
      writeIframeHeartbeat(location.href);
    }, 2e3);
  }
  function boot() {
    if (!document.documentElement) {
      document.addEventListener("DOMContentLoaded", () => boot(), { once: true });
      return;
    }
    const frame = isTopWindow() ? "top" : "iframe";
    console.log(`[PFC] loaded in ${frame} ${location.href}`);
    settings = loadSettings();
    if (isTopWindow() && isStoreHost()) {
      session = resetSessionIfNewStoreVisit();
    } else {
      session = loadSession();
    }
    debug(`loaded in ${frame} ${location.href}`);
    debug(`frame role=${frameRole()} auto=${settings.running ? "on" : "off"}`);
    if (isCartIframe() || !isTopWindow() && isCheckoutHost()) {
      startIframeHeartbeat();
      debug(`iframe heartbeat written for ${location.href}`);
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
        onCopyLog: () => {
          void copyLog();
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
      startSharedWatch(() => {
        settings = loadSettings();
        refreshPanel();
      });
      window.setInterval(() => {
        if (isStoreHost()) {
          if (findCartIframe()) {
            sawCartIframe = true;
            markCartOpened();
          } else if (sawCartIframe) {
            sawCartIframe = false;
            clearCartOpened();
          }
        }
        refreshPanel();
      }, 1e3);
    }
    if (isCartIframe()) {
      startSharedWatch(() => {
        settings = loadSettings();
        if (settings.running && timer == null && !busy) {
          debug("iframe saw auto mode on, starting cart checks");
          schedule(isTestHarness() ? 150 : 300);
        }
      });
    }
    if (settings.running) schedule(isTestHarness() ? 200 : 700);
  }

  // src/main.ts
  boot();
})();
