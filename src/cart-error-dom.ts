import { isCartErrorIdentifier, isCheckoutErrorPath, matchCartErrorText } from "./core/cart-error";

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TEXTAREA", "IFRAME"]);
const INLINE_TAGS = new Set(["SPAN", "B", "STRONG", "EM", "I", "A", "SMALL", "U", "MARK", "FONT", "CODE", "LABEL", "SUB", "SUP"]);

function parentOf(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode() as ShadowRoot;
  return root && root.host ? root.host : null;
}

function shown(el: Element, cache: Map<Element, boolean>): boolean {
  const cached = cache.get(el);
  if (cached != null) return cached;
  let result = true;
  const parent = parentOf(el);
  if (parent && !shown(parent, cache)) {
    result = false;
  } else {
    const style = window.getComputedStyle(el);
    if (
      (el as HTMLElement).hidden ||
      el.hasAttribute("hidden") ||
      style.display === "none" ||
      (style.opacity !== "" && Number(style.opacity) === 0) ||
      SKIP_TAGS.has(el.tagName)
    ) {
      result = false;
    }
  }
  cache.set(el, result);
  return result;
}

function textVisible(el: Element, cache: Map<Element, boolean>): boolean {
  if (!shown(el, cache)) return false;
  const style = window.getComputedStyle(el);
  if (style.visibility === "hidden" || style.visibility === "collapse") return false;
  if (style.display === "contents") return true;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isProductName(el: Element): boolean {
  const ids = `${el.getAttribute("data-testid") || ""} ${el.getAttribute("data-qa") || ""}`;
  return /item-tile-name/i.test(ids) || el.id === "psn-free-checkout-host";
}

/** Collect visible text, entering open shadow roots. Skips product names and our own panel. */
function visibleContent(root: Node, cache: Map<Element, boolean>, errors?: Element[]): string {
  const parts: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      const parent = node.parentElement ?? ((node.parentNode as ShadowRoot | null)?.host ?? null);
      const text = node.textContent || "";
      if (parent && text.trim() && textVisible(parent, cache)) parts.push(text);
      else if (text && !text.trim()) parts.push(" ");
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    let boundary = false;
    if (node.nodeType === 1) {
      const el = node as Element;
      if (isProductName(el) || !shown(el, cache)) {
        parts.push(" ");
        return;
      }
      boundary = !INLINE_TAGS.has(el.tagName);
      if (boundary) parts.push(" ");
      if (
        errors &&
        (isCartErrorIdentifier(el.getAttribute("data-testid")) || isCartErrorIdentifier(el.getAttribute("data-qa")))
      ) {
        errors.push(el);
      }
    }
    const sr = node.nodeType === 1 ? (node as HTMLElement).shadowRoot : null;
    if (sr) walk(sr);
    node.childNodes.forEach(walk);
    if (boundary) parts.push(" ");
  };
  walk(root);
  return parts.join("").replace(/\s+/g, " ").trim();
}

/** Visible cart error, including open shadow roots, or the checkout error URL. */
export function detectCartError(): string | null {
  if (isCheckoutErrorPath(location.pathname)) return `checkout error URL ${location.pathname}`;
  if (!document.body) return null;
  const cache = new Map<Element, boolean>();
  const errors: Element[] = [];
  const text = visibleContent(document.body, cache, errors);

  for (const el of errors) {
    // An error-boundary wrapper may contain an otherwise normal cart.
    if (el.matches('[data-testid="unified-cart-item-tile"], [data-testid="unified-cart-items-list"]')) continue;
    if (el.querySelector('[data-testid="unified-cart-item-tile"]')) continue;
    const content = visibleContent(el, cache);
    if (!content) continue;
    const id = el.getAttribute("data-testid") || el.getAttribute("data-qa") || "";
    return `${content.slice(0, 160)} [${id}]`;
  }

  const phrase = matchCartErrorText(text);
  if (phrase) {
    const lower = text.toLowerCase();
    const index = lower.indexOf(phrase);
    return index >= 0 ? text.slice(index, index + Math.max(phrase.length, 120)).trim() : phrase;
  }

  // CJK phrases split across block elements: also check without separators.
  const compactPhrase = matchCartErrorText(text.replace(/([\u3000-\u9fff\uac00-\ud7af])\s+(?=[\u3000-\u9fff\uac00-\ud7af])/g, "$1"));
  return compactPhrase;
}
