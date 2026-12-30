import { isExactlyFree, parsePrice } from "./core/price";

/**
 * Product-page inspection for the psfree queue.
 * Reads the main call-to-action (shadow DOM aware) and decides whether the item
 * can be added. Only a CTA that adds to the cart or library AND shows a free price is clicked.
 */

export type CtaKind = "add-cart" | "add-library" | "owned" | "in-cart" | "paid" | "unavailable" | "unknown";

export interface CtaInfo {
  kind: CtaKind;
  label: string;
  subType: string;
  priceText: string | null;
  priceFree: boolean | null;
  disabled: boolean;
  button: HTMLElement | null;
}

export type ProductDecision =
  | { action: "click"; kind: "add-cart" | "add-library"; cta: CtaInfo }
  | { action: "skip"; reason: string; cta: CtaInfo | null }
  | { action: "wait"; reason: string };

const ADD_CART_SUBTYPES = new Set(["add_to_cart"]);
const ADD_LIBRARY_SUBTYPES = new Set(["add_to_library"]);
const OWNED_SUBTYPES = new Set([
  "in_library",
  "purchased",
  "download",
  "downloaded",
  "installed",
]);
const IN_CART_SUBTYPES = new Set(["in_cart"]);

const ADD_CART_LABELS = [
  "in den warenkorb",
  "zum warenkorb hinzufügen",
  "add to cart",
  "ajouter au panier",
  "añadir al carrito",
  "agregar al carrito",
  "añadir a la cesta",
  "adicionar ao carrinho",
  "aggiungi al carrello",
  "in winkelwagen",
  "toevoegen aan winkelwagen",
  "dodaj do koszyka",
  "lägg i varukorgen",
  "læg i kurv",
  "legg i handlekurv",
  "lisää ostoskoriin",
  "do košíku",
  "pridať do košíka",
  "kosárba",
  "adaugă în coș",
  "в кошницата",
  "dodaj u košaricu",
  "προσθήκη στο καλάθι",
  "sepete ekle",
  "в корзину",
  "добавить в корзину",
  "до кошика",
  "カートに入れる",
  "장바구니에 담기",
  "加入购物车",
  "加入購物車",
  "ใส่รถเข็น",
  "เพิ่มลงรถเข็น",
  "tambahkan ke keranjang",
  "tambah ke troli",
  "thêm vào giỏ",
  "أضف إلى العربة",
  "إضافة إلى السلة",
  "הוסף לעגלה",
  "הוספה לעגלה",
];

const ADD_LIBRARY_LABELS = [
  "zu bibliothek hinzufügen",
  "add to library",
  "ajouter à la bibliothèque",
  "añadir a la biblioteca",
  "agregar a la biblioteca",
  "adicionar à biblioteca",
  "aggiungi alla libreria",
  "toevoegen aan bibliotheek",
  "dodaj do biblioteki",
  "lägg till i biblioteket",
  "føj til bibliotek",
  "legg til i biblioteket",
  "lisää kirjastoon",
  "přidat do knihovny",
  "pridať do knižnice",
  "hozzáadás a könyvtárhoz",
  "adaugă în bibliotecă",
  "добави в библиотеката",
  "dodaj u biblioteku",
  "προσθήκη στη βιβλιοθήκη",
  "kitaplığa ekle",
  "добавить в библиотеку",
  "до бібліотеки",
  "ライブラリーに追加",
  "라이브러리에 추가",
  "添加到游戏库",
  "新增至遊戲庫",
  "เพิ่มไปยังคลัง",
  "tambahkan ke pustaka",
  "tambah ke pustaka",
  "thêm vào thư viện",
  "إضافة إلى المكتبة",
  "הוסף לספרייה",
];

const IN_CART_LABELS = [
  "im warenkorb",
  "in cart",
  "dans le panier",
  "en el carrito",
  "en la cesta",
  "no carrinho",
  "nel carrello",
  "in winkelwagen",
  "w koszyku",
  "i varukorgen",
  "i kurven",
  "i handlekurven",
  "ostoskorissa",
  "v košíku",
  "a kosárban",
  "în coș",
  "в кошницата",
  "u košarici",
  "στο καλάθι",
  "sepette",
  "в корзине",
  "у кошику",
  "カートに追加済み",
  "장바구니에 있음",
  "已在购物车",
  "已在購物車",
];

const OWNED_LABELS = [
  "in bibliothek",
  "in der bibliothek",
  "in library",
  "dans la bibliothèque",
  "en la biblioteca",
  "na biblioteca",
  "nella libreria",
  "in bibliotheek",
  "w bibliotece",
  "i biblioteket",
  "kirjastossa",
  "v knihovně",
  "v knižnici",
  "a könyvtárban",
  "în bibliotecă",
  "в библиотеката",
  "u biblioteci",
  "στη βιβλιοθήκη",
  "kitaplıkta",
  "в библиотеке",
  "у бібліотеці",
  "ライブラリーに追加済み",
  "라이브러리에 있음",
  "已在游戏库",
  "已在遊戲庫",
  "gekauft",
  "purchased",
  "acheté",
  "comprado",
  "acquistato",
  "gekocht",
  "kupiono",
  "instalado",
  "download",
  "herunterladen",
  "herunterladen",
  "télécharger",
  "descargar",
  "scarica",
  "baixar",
  "pobierz",
  "скачать",
  "ダウンロード",
];

function norm(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function hasLabel(label: string, list: readonly string[]): boolean {
  const value = norm(label);
  return list.some((entry) => value === entry || value.startsWith(entry + " ") || value.includes(entry));
}

export function allElementsDeep(root: ParentNode = document, out: Element[] = []): Element[] {
  root.querySelectorAll("*").forEach((el) => {
    out.push(el);
    const sr = (el as HTMLElement).shadowRoot;
    if (sr) allElementsDeep(sr, out);
  });
  return out;
}

function textOf(el: Element | null | undefined): string {
  return (el?.textContent || "").replace(/\s+/g, " ").trim();
}

function isHidden(el: Element): boolean {
  let node: Element | null = el;
  while (node) {
    if (node.getAttribute("aria-hidden") === "true" || (node as HTMLElement).hidden) return true;
    const root = node.getRootNode() as ShadowRoot | Document;
    node = node.parentElement ?? ((root as ShadowRoot).host as Element | undefined) ?? null;
  }
  return false;
}

function decodeAttr(value: string | null): string {
  return value || "";
}

function attrField(el: Element, field: string): string {
  for (const attr of ["data-telemetry-meta", "data-track", "data-track-click"]) {
    const raw = decodeAttr(el.getAttribute(attr));
    const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"([^"]*)"`));
    if (m) return m[1];
  }
  return "";
}

function closestQa(el: Element, prefix: string): Element | null {
  let node: Element | null = el;
  while (node) {
    const qa = node.getAttribute("data-qa") || "";
    if (qa.startsWith(prefix)) return node;
    const root = node.getRootNode() as ShadowRoot | Document;
    node = node.parentElement ?? ((root as ShadowRoot).host as Element | undefined) ?? null;
  }
  return null;
}

function priceNear(button: Element): string | null {
  const container =
    closestQa(button.parentElement ?? button, "mfeCtaMain") ||
    closestQa(button.parentElement ?? button, "mfeUpsell") ||
    button.parentElement?.parentElement?.parentElement ||
    null;
  const scope: ParentNode = container ?? document;
  const candidates = allElementsDeep(scope).filter((el) => {
    const qa = el.getAttribute("data-qa") || "";
    const tid = el.getAttribute("data-testid") || "";
    return /finalPrice$/.test(qa) || tid === "finalPrice" || /price.*final/i.test(tid);
  });
  for (const el of candidates) {
    const text = textOf(el);
    if (text) return text;
  }
  // Telemetry metadata carries the numeric discount price.
  const meta = button.getAttribute("data-telemetry-meta") || "";
  const m = meta.match(/"discountPriceValue"\s*:\s*(-?\d+(?:\.\d+)?)/);
  if (m) return Number(m[1]) === 0 ? "0" : m[1];
  return null;
}

function classify(button: Element, label: string): { kind: CtaKind; subType: string } {
  const subType = (attrField(button, "ctaSubType") || "").toLowerCase();
  const eventName = (attrField(button, "eventName") || attrField(button, "interactCta") || "").toLowerCase();
  const trackClick = (button.getAttribute("data-track-click") || "").toLowerCase();
  if (subType) {
    if (ADD_CART_SUBTYPES.has(subType)) return { kind: "add-cart", subType };
    if (ADD_LIBRARY_SUBTYPES.has(subType)) return { kind: "add-library", subType };
    if (IN_CART_SUBTYPES.has(subType)) return { kind: "in-cart", subType };
    if (OWNED_SUBTYPES.has(subType) || subType.startsWith("download")) return { kind: "owned", subType };
    if (/buy|purchase|preorder|pre_order|subscri|upsell|upgrade|trial|rent/.test(subType)) {
      return { kind: "paid", subType };
    }
  }
  if (eventName === "add to cart" || trackClick.endsWith(":addtocart")) return { kind: "add-cart", subType };
  if (eventName === "add to library" || trackClick.endsWith(":addtolibrary")) return { kind: "add-library", subType };
  if (hasLabel(label, IN_CART_LABELS)) return { kind: "in-cart", subType };
  if (hasLabel(label, ADD_CART_LABELS)) return { kind: "add-cart", subType };
  if (hasLabel(label, ADD_LIBRARY_LABELS)) return { kind: "add-library", subType };
  if (hasLabel(label, OWNED_LABELS)) return { kind: "owned", subType };
  return { kind: "unknown", subType };
}

function labelOf(button: Element): string {
  return [textOf(button), button.getAttribute("aria-label") || ""].filter(Boolean).join(" ").trim();
}

function slotHidden(el: Element): boolean {
  if (el.getAttribute("aria-hidden") === "true" || (el as HTMLElement).hidden) return true;
  let node: Element | null = el.parentElement;
  while (node) {
    const qa = node.getAttribute("data-qa") || "";
    if (qa.startsWith("inline-toast#slot")) {
      return node.getAttribute("aria-hidden") === "true";
    }
    if (qa === "mfeCtaMain") break;
    node = node.parentElement;
  }
  return false;
}

/** Find the main CTA on a product page. */
export function inspectProductCta(doc: Document = document): CtaInfo | null {
  const all = allElementsDeep(doc);
  const buttons = all.filter((el) => el.matches("button, [role='button'], a[role='button']"));
  const scored: { el: Element; score: number }[] = [];
  for (const el of buttons) {
    const qa = el.getAttribute("data-qa") || "";
    if (/hiddenCta|wishlist|signin|sign-in|star-rating/i.test(qa)) continue;
    // Server-rendered store pages mark the whole mfeCtaMain root aria-hidden and
    // visibility:hidden until hydration. The real action lives in a slot that is
    // aria-hidden=false, so only skip it when that slot itself is hidden.
    if (qa === "mfeCtaMain#cta#action") {
      if (slotHidden(el)) continue;
    } else if (isHidden(el)) continue;
    let score = 0;
    if (qa === "mfeCtaMain#cta#action") score = 3;
    else if (closestQa(el, "mfeCtaMain")) score = 2;
    else if (/cta.*action$/.test(qa) && closestQa(el, "mfeUpsell#productEdition0")) score = 1;
    if (score) scored.push({ el, score });
  }
  scored.sort((a, b) => b.score - a.score);
  let chosen: Element | null = scored[0]?.el ?? null;

  if (!chosen) {
    // Fallback: a visible button whose label is an add/owned label.
    for (const el of buttons) {
      const qa = el.getAttribute("data-qa") || "";
      if (/hiddenCta|wishlist/i.test(qa) || isHidden(el)) continue;
      const label = labelOf(el);
      if (
        hasLabel(label, ADD_CART_LABELS) ||
        hasLabel(label, ADD_LIBRARY_LABELS) ||
        hasLabel(label, IN_CART_LABELS) ||
        hasLabel(label, OWNED_LABELS)
      ) {
        chosen = el;
        break;
      }
    }
  }
  if (!chosen) return null;
  const label = labelOf(chosen);
  const { kind, subType } = classify(chosen, label);
  const priceText = priceNear(chosen);
  let priceFree: boolean | null = null;
  if (priceText != null) {
    const parsed = parsePrice(priceText);
    priceFree = parsed.ok ? isExactlyFree(parsed) : null;
  }
  const btn = chosen as HTMLButtonElement;
  const disabled = Boolean(btn.disabled) || chosen.getAttribute("aria-disabled") === "true";
  return { kind, label, subType, priceText, priceFree, disabled, button: chosen as HTMLElement };
}

export function isProductNotFound(doc: Document = document): boolean {
  return Boolean(doc.querySelector('[data-qa="page-not-found"], [data-qa="error#header"]'));
}

/** Decide what to do with the current product page. */
export function decideProductAction(doc: Document = document): ProductDecision {
  if (isProductNotFound(doc)) return { action: "skip", reason: "product page not found", cta: null };
  const cta = inspectProductCta(doc);
  if (!cta) return { action: "wait", reason: "CTA not found yet" };
  if (cta.kind === "owned") return { action: "skip", reason: `already owned (${cta.label})`, cta };
  if (cta.kind === "in-cart") return { action: "skip", reason: `already in cart (${cta.label})`, cta };
  if (cta.kind === "paid") return { action: "skip", reason: `not an add button (${cta.label || cta.subType})`, cta };
  if (cta.kind === "unknown") return { action: "skip", reason: `unknown CTA "${cta.label}"`, cta };
  if (cta.priceFree !== true) {
    return {
      action: "skip",
      reason: cta.priceText == null ? "price not found" : `not free (${cta.priceText})`,
      cta,
    };
  }
  if (cta.disabled) return { action: "wait", reason: "CTA disabled" };
  return { action: "click", kind: cta.kind as "add-cart" | "add-library", cta };
}

/** After clicking: did the CTA change to in-cart / in-library? */
export function addConfirmed(kind: "add-cart" | "add-library", doc: Document = document): boolean {
  const cta = inspectProductCta(doc);
  if (!cta) return false;
  if (kind === "add-cart") return cta.kind === "in-cart" || cta.kind === "owned";
  return cta.kind === "owned";
}
