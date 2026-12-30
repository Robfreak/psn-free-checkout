import { isExactlyFree, parsePrice } from "./core/price";

/**
 * In-page add for items whose product page does not exist (avatars/themes redirect to /error).
 * Uses the signed-in store origin. Only proceeds when Chihiro reports a free price.
 * The store bundles currently expose backgroundPurchase (webCheckoutCartBuyNow), which is a
 * purchase, not an add-to-cart. That mutation is never called.
 */

export interface RemoteAddResult {
  ok: boolean;
  outcome: "added" | "library" | "skipped";
  reason: string;
}

interface ChihiroInfo {
  skuId: string | null;
  priceText: string | null;
  free: boolean;
  contentType: string;
}

const CART_MUTATION_RE = /mutation\s+([A-Za-z0-9_]*(?:[Aa]dd\w*[Cc]art|[Cc]art\w*[Aa]dd)\w*)/;

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function localeParts(locale: string): { region: string; lang: string } {
  const [lang, region] = locale.toLowerCase().split("-");
  return { lang: lang || "de", region: (region || "de").toUpperCase() };
}

export async function readChihiro(locale: string, productId: string): Promise<ChihiroInfo | null> {
  const { lang, region } = localeParts(locale);
  const url = `https://store.playstation.com/store/api/chihiro/00_09_000/container/${region}/${lang}/999/${encodeURIComponent(productId)}`;
  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      game_contentType?: string;
      default_sku?: { id?: string; display_price?: string };
    };
    const priceText = data.default_sku?.display_price ?? null;
    let free = false;
    if (priceText != null) {
      const parsed = parsePrice(priceText);
      free = parsed.ok && isExactlyFree(parsed);
    }
    return {
      skuId: typeof data.default_sku?.id === "string" ? data.default_sku.id : null,
      priceText,
      free,
      contentType: data.game_contentType || "",
    };
  } catch {
    return null;
  }
}

async function scriptTexts(): Promise<string[]> {
  const urls = Array.from(document.scripts)
    .map((script) => script.src)
    .filter((src) => src && /playstation\.com/.test(src));
  const texts: string[] = [];
  for (const src of urls.slice(0, 30)) {
    try {
      const res = await fetch(src, { credentials: "include" });
      if (!res.ok) continue;
      texts.push(await res.text());
    } catch {
      /* ignore */
    }
  }
  return texts;
}

export interface FoundCartMutation {
  operationName: string;
  sha256Hash: string;
  document: string;
}

/** Find a store mutation that adds to the cart. Ignores buy-now / background purchase. */
export async function findCartAddMutation(texts?: string[]): Promise<FoundCartMutation | null> {
  const sources = texts ?? (await scriptTexts());
  for (const text of sources) {
    const match = text.match(CART_MUTATION_RE);
    if (!match) continue;
    const operationName = match[1];
    if (/buy|purchase|checkout/i.test(operationName)) continue;
    const start = text.lastIndexOf("mutation", match.index ?? 0);
    const slice = text.slice(start >= 0 ? start : match.index ?? 0, (match.index ?? 0) + 800);
    const end = slice.indexOf("}");
    const documentText = (end >= 0 ? slice.slice(0, slice.indexOf("}", end + 1) + 1) : slice).replace(/\\n/g, "\n");
    const sha256Hash = await sha256Hex(documentText);
    return { operationName, sha256Hash, document: documentText };
  }
  return null;
}

export async function tryRemoteAdd(locale: string, productId: string): Promise<RemoteAddResult> {
  const info = await readChihiro(locale, productId);
  if (!info) {
    return { ok: false, outcome: "skipped", reason: "no store page; product lookup failed" };
  }
  if (!info.free) {
    return {
      ok: false,
      outcome: "skipped",
      reason: `no store page; not free (${info.priceText ?? "price missing"})`,
    };
  }
  const mutation = await findCartAddMutation();
  if (!mutation) {
    return {
      ok: false,
      outcome: "skipped",
      reason: `no store page; no add-to-cart operation in store scripts (sku ${info.skuId ?? "missing"}, price ${info.priceText})`,
    };
  }
  if (!info.skuId) {
    return { ok: false, outcome: "skipped", reason: "no store page; sku missing" };
  }
  try {
    const res = await fetch("https://web.np.playstation.com/api/graphql/v1/op", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operationName: mutation.operationName,
        variables: { skuId: info.skuId, skuItems: [{ skuId: info.skuId }] },
        extensions: { persistedQuery: { version: 1, sha256Hash: mutation.sha256Hash } },
      }),
    });
    const body = (await res.json().catch(() => null)) as { errors?: { message?: string }[]; data?: unknown } | null;
    if (!res.ok || body?.errors?.length) {
      const message = body?.errors?.[0]?.message || `HTTP ${res.status}`;
      return { ok: false, outcome: "skipped", reason: `no store page; cart add failed (${message})` };
    }
    return { ok: true, outcome: "added", reason: `added via ${mutation.operationName}` };
  } catch (error) {
    return {
      ok: false,
      outcome: "skipped",
      reason: `no store page; cart add error (${error instanceof Error ? error.message : String(error)})`,
    };
  }
}
