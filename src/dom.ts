import {
  BLOCKER_TEXT,
  BUTTON_TEXT,
  DENY_CLICK_TEXT,
  EMPTY_CART_TEXT,
  SELECTORS,
  THANK_YOU_TEXT,
  TOTAL_LABELS,
} from "./selectors";

export function visibleText(el: Element | null | undefined): string {
  if (!el) return "";
  return (el.textContent || "").replace(/\s+/g, " ").trim();
}

export function isVisible(el: Element | null | undefined): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function queryFirst(selectors: readonly string[], root: ParentNode = document): Element | null {
  for (const selector of selectors) {
    try {
      const found = root.querySelector(selector);
      if (found) return found;
    } catch {
      /* invalid selector in user-edited config */
    }
  }
  return null;
}

export function queryAll(selectors: readonly string[], root: ParentNode = document): Element[] {
  const out: Element[] = [];
  const seen = new Set<Element>();
  for (const selector of selectors) {
    try {
      root.querySelectorAll(selector).forEach((el) => {
        if (!seen.has(el)) {
          seen.add(el);
          out.push(el);
        }
      });
    } catch {
      /* ignore */
    }
  }
  return out;
}

function normalizeLabel(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function textMatches(text: string, labels: readonly string[]): boolean {
  const hay = normalizeLabel(text);
  return labels.some((label) => hay === label || hay.includes(label));
}

export function isDeniedClick(text: string): boolean {
  const hay = normalizeLabel(text);
  return DENY_CLICK_TEXT.some((label) => hay.includes(label));
}

export function pageText(): string {
  return normalizeLabel(document.body?.innerText || document.body?.textContent || "");
}

export function detectEmptyCart(): boolean {
  if (queryFirst(SELECTORS.emptyCart) && isVisible(queryFirst(SELECTORS.emptyCart))) {
    return true;
  }
  const text = pageText();
  return EMPTY_CART_TEXT.some((label) => text.includes(label));
}

export function detectThankYou(): boolean {
  const path = location.pathname.toLowerCase();
  if (path.includes("thankyou") || path.includes("order-confirmation")) return true;
  const text = pageText();
  return THANK_YOU_TEXT.some((label) => text.includes(label)) && !detectEmptyCart();
}

export type Blocker = "password" | "payment" | "captcha" | null;

export function detectBlocker(): Blocker {
  const passwordEl = queryFirst(SELECTORS.passwordForm);
  if (passwordEl && (passwordEl instanceof HTMLInputElement || isVisible(passwordEl) || document.querySelector('input[type="password"]'))) {
    const input = document.querySelector('input[type="password"]');
    if ((input && isVisible(input)) || (passwordEl && isVisible(passwordEl))) return "password";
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

export function collectItemPriceTexts(): string[] {
  const items = queryAll(SELECTORS.cartItem).filter((el) => isVisible(el) || el.textContent);
  const prices: string[] = [];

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

export function collectTotalText(): string | null {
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

function looksLikePriceOrFree(text: string): boolean {
  return /(\d|[€$£]|free|kostenlos|gratis|inbegriffen|enthalten|included)/i.test(text);
}

function extractPriceFromLabeledText(text: string): string | null {
  const free = text.match(/\b(free|kostenlos|gratis|inbegriffen|enthalten|included)\b/i);
  if (free) return free[1];
  const amount = text.match(/-?\s*(?:€|\$|£)?\s*\d[\d\s.,]*\s*(?:€|\$|£|EUR|USD)?/i);
  return amount ? amount[0].trim() : null;
}

function buttonLabel(el: Element): string {
  const aria = el.getAttribute("aria-label") || "";
  return normalizeLabel(`${visibleText(el)} ${aria}`);
}

export function findButtonByText(labels: readonly string[]): HTMLElement | null {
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

export function findConfirmButton(): HTMLElement | null {
  for (const el of queryAll(SELECTORS.confirmButton)) {
    if (!(el instanceof HTMLElement)) continue;
    const label = buttonLabel(el);
    if (isDeniedClick(label)) continue;
    if (el instanceof HTMLButtonElement && el.disabled) continue;
    return el;
  }
  return findButtonByText(BUTTON_TEXT.confirm);
}

export function findContinueCheckoutButton(): HTMLElement | null {
  const bySelector = queryFirst(SELECTORS.continueCheckout);
  if (bySelector instanceof HTMLElement && !isDeniedClick(buttonLabel(bySelector))) {
    return bySelector;
  }
  return findButtonByText(BUTTON_TEXT.continueCheckout);
}

export function findCartOpener(): HTMLElement | null {
  for (const el of queryAll(SELECTORS.cartOpen)) {
    if (el instanceof HTMLElement && isVisible(el)) return el;
  }
  return findButtonByText(BUTTON_TEXT.viewCart);
}

const LEGAL_HINT =
  /(sofortigen zugriff|immediate access|widerruf|cancellation|zugriff auf|request immediate)/i;

export function tickRequiredLegalCheckbox(): boolean {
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

export function safeClick(el: HTMLElement | null): boolean {
  if (!el) return false;
  const label = buttonLabel(el);
  if (isDeniedClick(label)) return false;
  el.click();
  return true;
}
