import { isCartButtonLabel, parseHeaderCartCount } from "./core/cart-count";
import { DENY_CLICK_TEXT, PURCHASE_ARIA, SELECTORS } from "./selectors";

export function visibleText(el: Element | null | undefined): string {
  if (!el) return "";
  return (el.textContent || "").replace(/\s+/g, " ").trim();
}

export function isVisible(el: Element | null | undefined): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.hidden) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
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
      /* ignore invalid selector edits */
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

export function isDeniedClick(text: string): boolean {
  const hay = normalizeLabel(text);
  return DENY_CLICK_TEXT.some((label) => hay.includes(label));
}

function cartButtonLabelOf(node: Element): string {
  return [node.getAttribute("aria-label"), node.getAttribute("title"), visibleText(node)]
    .filter(Boolean)
    .join(" ");
}

function looksLikeAddOrRemove(node: Element): boolean {
  const ids = `${node.getAttribute("data-qa") || ""} ${node.getAttribute("data-testid") || ""}`.toLowerCase();
  return /add|remove|delete/.test(ids);
}

export function findHeaderCartButton(): HTMLElement | null {
  const nodes = Array.from(document.querySelectorAll("button, a, [role='button']"));
  for (const node of nodes) {
    if (!(node instanceof HTMLElement) || !isVisible(node)) continue;
    const label = node.getAttribute("aria-label") || node.getAttribute("title") || "";
    if (isCartButtonLabel(label)) return node;
  }
  // Language-independent fallback: a header/toolbar element whose data-qa/data-testid names the cart.
  const fallback = Array.from(
    document.querySelectorAll(
      "[data-qa*='cart' i], [data-testid*='cart' i], [data-qa*='basket' i], [data-testid*='basket' i]",
    ),
  );
  for (const node of fallback) {
    const clickable = (node.matches("button, a, [role='button']") ? node : node.closest("button, a, [role='button']")) as HTMLElement | null;
    if (!clickable || !isVisible(clickable) || looksLikeAddOrRemove(clickable) || looksLikeAddOrRemove(node)) continue;
    const inHeader = Boolean(clickable.closest("header, nav, [role='banner'], [data-qa*='toolbar' i], [data-qa*='header' i]"));
    if (!inHeader) continue;
    if (isDeniedClick(cartButtonLabelOf(clickable))) continue;
    return clickable;
  }
  return null;
}

export function readHeaderCartCount(): number | null {
  const button = findHeaderCartButton();
  if (!button) return null;
  const label = [button.getAttribute("aria-label"), button.getAttribute("title")].filter(Boolean).join(" ");
  return parseHeaderCartCount(label, visibleText(button));
}

export function findCartIframe(): HTMLIFrameElement | null {
  for (const el of queryAll(SELECTORS.cartIframe)) {
    if (el instanceof HTMLIFrameElement && isVisible(el)) return el;
  }
  return null;
}

export function cartTiles(): Element[] {
  return queryAll(SELECTORS.cartItem);
}

/** One current price per tile. Original/strikethrough prices are ignored. */
export function collectItemPriceTexts(): string[] {
  const prices: string[] = [];
  for (const tile of cartTiles()) {
    const finalPrice = queryFirst(SELECTORS.itemFinalPrice, tile);
    const itemPrice = tile.querySelector('[data-testid="item-price"]');
    const chosen = visibleText(finalPrice) || visibleText(itemPrice);
    prices.push(chosen); // empty text -> unparseable -> abort (a tile without a price never passes)
    // If both nodes exist and disagree, keep the second text so a paid amount cannot hide.
    const other = visibleText(itemPrice);
    if (finalPrice && itemPrice && other && other !== chosen) prices.push(other);
  }
  return prices;
}

/**
 * Only the item names are checked for subscriptions. Legal notes and "Informationen zum Spiel"
 * often mention "Abonnement" for ordinary free items, which caused false pauses.
 */
export function collectCartItemText(): string {
  return cartTiles()
    .map((tile) => {
      const name = tile.querySelector('[data-testid="item-tile-name-text"]');
      return name ? visibleText(name) : "";
    })
    .join(" ");
}


/**
 * Summary labels meaning "total" (not subtotal) in the store languages.
 * Only used by the text fallbacks; the primary source is data-testid=payment-summary-total-line.
 */
const TOTAL_LABEL_RE =
  /^(gesamt|gesamtbetrag|summe|total|totale|totalt|totaal|razem|łącznie|итого|всего|разом|合計|總計|總額|总计|总额|합계|총|toplam|celkem|összesen|yhteensä|σύνολο|الإجمالي|المجموع|รวม|tổng)/i;
const SUBTOTAL_RE = /^(zwischen|sub|sous|subtotale|subtotaal|podsuma|сумма|小計|小计|소계)/i;

function isTotalLabel(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (SUBTOTAL_RE.test(t)) return false;
  return TOTAL_LABEL_RE.test(t);
}

const PRICE_TOKEN = /(kostenlos|gratis|gratuit[oa]?|grátis|free|inbegriffen|enthalten|included|darmowe|бесплатно|無料|免費|免费|무료|ücretsiz|zdarma|ingyenes|-?[^\s\d]{0,4}\s?\d[\d.,]*\s?[^\s\d]{0,4})/i;

function ownText(el: Element): string {
  let t = "";
  el.childNodes.forEach((n) => {
    if (n.nodeType === 3) t += n.textContent || "";
  });
  return t.replace(/\s+/g, " ").trim();
}

function allElementsDeep(root: ParentNode = document, out: Element[] = []): Element[] {
  root.querySelectorAll("*").forEach((el) => {
    out.push(el);
    const sr = (el as HTMLElement).shadowRoot;
    if (sr) allElementsDeep(sr, out);
  });
  return out;
}

/** Total comes only from payment-summary-total-line, never from the wallet line. */
export function collectTotalText(): string | null {
  const lines = queryAll(SELECTORS.totalLine);
  // 1) Any total line whose value node has text (there can be several, some empty/hidden).
  for (const line of lines) {
    for (const value of queryAll(SELECTORS.totalValue, line)) {
      const text = visibleText(value);
      if (text) return text;
    }
  }
  // 2) Line text minus its label, e.g. "Gesamt (10 Artikel)€0.00" -> "€0.00".
  for (const line of lines) {
    const label = visibleText(queryFirst(['[data-testid="payment-summary-line-label"]'], line));
    let text = visibleText(line);
    if (label && text.startsWith(label)) text = text.slice(label.length).trim();
    const m = text.match(/(kostenlos|gratis|free|inbegriffen|enthalten|included|-?[^\s\d]{0,4}\s?\d[\d.,\s]*\s?[^\s\d]{0,4})\s*$/i);
    if (m && m[1].trim()) return m[1].trim();
  }
  // 3) Any summary line labelled "Gesamt"/"Total" (not "Zwischensumme"/"Subtotal"/"Guthaben"/"Wallet").
  for (const label of queryAll(['[data-testid="payment-summary-line-label"]'])) {
    const l = visibleText(label).toLowerCase();
    if (!isTotalLabel(l)) continue;
    const parent = label.parentElement;
    const value = parent ? queryFirst(SELECTORS.totalValue, parent) : null;
    const text = visibleText(value);
    if (text) return text;
  }
  // 4) Text-based: an element whose own text starts with "Gesamt"/"Total" (not Zwischensumme/Subtotal),
  //    walking up to 3 ancestors to find a price-looking text next to it. Includes open shadow roots.
  for (const el of allElementsDeep()) {
    const own = ownText(el);
    if (!isTotalLabel(own)) continue;
    let node: Element | null = el;
    for (let depth = 0; depth < 3 && node; depth++) {
      const parent: Element | null = node.parentElement;
      if (!parent) break;
      const rest = visibleText(parent).replace(visibleText(node), " ").trim();
      const m = rest.match(PRICE_TOKEN);
      if (m) return m[0].trim();
      node = parent;
    }
  }
  return null;
}

/** Debug helper: describe what the total area looks like. */
export function describeTotalArea(): string {
  const lines = queryAll(SELECTORS.totalLine);
  const all = allElementsDeep();
  const shadows = all.filter((e) => (e as HTMLElement).shadowRoot).length;
  const hits = all
    .filter((e) => /gesamt|total|summe|totale|razem|итого|合計|總計|总计|합계|[€$£¥₩₹₺]|kostenlos|free|bestellen|order/i.test(ownText(e)))
    .slice(0, 15)
    .map((e) => {
      const tid = e.getAttribute("data-testid") || e.getAttribute("data-qa") || "";
      const ptid = e.parentElement?.getAttribute("data-testid") || e.parentElement?.getAttribute("data-qa") || "";
      return `${e.tagName.toLowerCase()}[${tid}|p:${ptid}|${e.className && typeof e.className === "string" ? e.className.slice(0, 40) : ""}]="${ownText(e).slice(0, 40)}"`;
    });
  const testids = Array.from(new Set(all.map((e) => e.getAttribute("data-testid")).filter(Boolean))).slice(0, 60);
  return `totalLines=${lines.length} w=${window.innerWidth} shadows=${shadows} hits=${JSON.stringify(hits)} testids=${JSON.stringify(testids)}`;
}

export function cartReady(): boolean {
  const tiles = cartTiles();
  if (!tiles.length) return false;
  return tiles.every((tile) => {
    const finalPrice = queryFirst(SELECTORS.itemFinalPrice, tile);
    const itemPrice = tile.querySelector('[data-testid="item-price"]');
    return Boolean(visibleText(finalPrice) || visibleText(itemPrice));
  });
}

export interface ConsentTickResult {
  found: number;
  alreadyChecked: number;
  clicked: number;
  labelClicked: number;
  checkedAfter: number;
}

function consentBoxes(): HTMLInputElement[] {
  const boxes = new Set<HTMLInputElement>();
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

function labelFor(box: HTMLInputElement): HTMLElement | null {
  if (box.id) {
    const byFor = document.querySelector(`label[for="${CSS.escape(box.id)}"]`);
    if (byFor instanceof HTMLElement) return byFor;
  }
  const closest = box.closest("label");
  return closest instanceof HTMLElement ? closest : null;
}

export function inspectConsentCheckboxes(): { found: number; checked: number; ids: string[] } {
  const boxes = consentBoxes();
  return {
    found: boxes.length,
    checked: boxes.filter((box) => box.checked).length,
    ids: boxes.map((box) => box.id || box.className || "checkbox"),
  };
}

export function tickConsentCheckboxes(): ConsentTickResult {
  const boxes = consentBoxes();
  const result: ConsentTickResult = {
    found: boxes.length,
    alreadyChecked: 0,
    clicked: 0,
    labelClicked: 0,
    checkedAfter: 0,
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
      /* ignore */
    }
    const label = labelFor(box);
    // Custom checkboxes often hide the real input; click the label first when the input itself is hidden.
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

export interface PurchaseButtonState {
  found: boolean;
  disabled: boolean;
  visible: boolean;
  label: string;
  button: HTMLButtonElement | null;
}

export function inspectPurchaseButton(): PurchaseButtonState {
  const candidates: HTMLButtonElement[] = [];
  const add = (el: Element) => {
    if (el instanceof HTMLButtonElement && !candidates.includes(el)) candidates.push(el);
  };
  // The real button lives inside the wrapper's shadow root, so search deep (open shadow roots included).
  const deep = allElementsDeep();
  for (const wrap of deep.filter((el) => el.getAttribute("data-testid") === "confirm-purchase-button")) {
    if (wrap instanceof HTMLButtonElement) add(wrap);
    const inner: Element[] = [];
    const sr = (wrap as HTMLElement).shadowRoot;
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
    const disabled = Boolean((button as HTMLButtonElement).disabled) || button.getAttribute("aria-disabled") === "true";
    return {
      found: true,
      disabled,
      visible: isVisible(button),
      label,
      button,
    };
  }

  return { found: false, disabled: true, visible: false, label: "", button: null };
}

export function findPurchaseButton(): HTMLButtonElement | null {
  const state = inspectPurchaseButton();
  if (!state.button || state.disabled) return null;
  return state.button;
}

export type Blocker = "password" | "payment" | "captcha" | null;

/**
 * Only visible controls count. Hidden templates and generic page text are ignored.
 * Call this after the purchase click, not as a pre-check of the store page.
 */
export function detectVisibleBlocker(): Blocker {
  const passwordInputs = Array.from(document.querySelectorAll('input[type="password"]'));
  if (passwordInputs.some((el) => isVisible(el))) return "password";

  const passwordNodes = Array.from(document.querySelectorAll('[data-testid*="password"]'));
  if (passwordNodes.some((el) => isVisible(el))) return "password";

  for (const selector of SELECTORS.paymentForm) {
    try {
      const nodes = Array.from(document.querySelectorAll(selector));
      if (nodes.some((el) => isVisible(el))) return "payment";
    } catch {
      /* ignore */
    }
  }

  const captcha = document.querySelector(
    'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, #captcha',
  );
  if (captcha && isVisible(captcha)) return "captcha";
  return null;
}

export function isOrderConfirmationPage(): boolean {
  if (/\/post-purchase\/order-confirmation\//i.test(location.pathname)) return true;
  return queryAll(SELECTORS.confirmation).some((el) => isVisible(el) || visibleText(el));
}

export function readOrderNumber(): string | null {
  const el = queryFirst(SELECTORS.orderNumber);
  const text = visibleText(el);
  return text || null;
}

export function readRedirectUrl(): string | null {
  try {
    const url = new URL(location.href);
    const redirect = url.searchParams.get("redirectUrl");
    if (redirect && /^https:\/\/store\.playstation\.com\//i.test(redirect)) return redirect;
  } catch {
    /* ignore */
  }
  return null;
}

/** Store locale from the path (/xx-yy/) or the checkout ?locale=xx-YY parameter; null if unknown. */
export function storeLocalePath(): string | null {
  const match = location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\b/i);
  if (match) return match[1].toLowerCase();
  try {
    const locale = new URL(location.href).searchParams.get("locale");
    if (locale && /^[a-z]{2}[-_][a-z]{2}$/i.test(locale)) return locale.replace("_", "-").toLowerCase();
  } catch {
    /* ignore */
  }
  return null;
}

export function safeClick(el: HTMLElement | null): boolean {
  if (!el) return false;
  const label = `${visibleText(el)} ${el.getAttribute("aria-label") || ""}`;
  if (isDeniedClick(label)) return false;
  el.click();
  return true;
}

/** Debug: list every button in this frame (text, aria, testid, disabled). */
export function describeButtons(): string {
  const out: string[] = [];
  allElementsDeep().filter((e) => e.matches("button, [role='button'], input[type='submit']")).forEach((b) => {
    const el = b as HTMLElement;
    const tid = el.getAttribute("data-testid") || el.closest("[data-testid]")?.getAttribute("data-testid") || "";
    out.push(`"${visibleText(el).slice(0, 40)}"|aria="${(el.getAttribute("aria-label") || "").slice(0, 40)}"|tid=${tid}|dis=${(el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true"}|vis=${isVisible(el)}`);
  });
  return `buttons(${out.length}): ${out.slice(0, 30).join(" ; ")}`;
}
