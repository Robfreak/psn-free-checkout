/**
 * psfree handoff queue: pure parsing and state logic (no DOM access).
 *
 * The psfree page opens the PlayStation Store with a URL fragment:
 *   #cc-psfree=<base64url JSON>                      (single part)
 *   #cc-psfree=<id>.<part>.<total>.<base64url chunk>  (split payload, part is 1-based)
 * The JSON payload is { v: 1, locale, region?, items: [{ productId, name?, storeUrl? }] }.
 * It never contains a token.
 */

export const HANDOFF_PREFIX = "cc-psfree=";
export const QUEUE_BATCH_SIZE = 10;
export const QUEUE_MAX_ITEMS = 2000;

export interface QueueItem {
  productId: string;
  name: string;
  storeUrl: string;
}

export interface HandoffPayload {
  locale: string;
  region: string;
  items: QueueItem[];
}

export type QueuePhase = "adding" | "checkout" | "paused";

export interface QueueState {
  id: string;
  locale: string;
  region: string;
  items: QueueItem[];
  /** Index of the next item to visit while adding. */
  index: number;
  phase: QueuePhase;
  /** Items added to the cart since the last checkout of this queue. */
  batchAdded: number;
  added: number;
  library: number;
  skipped: number;
  checkouts: number;
  /** Product currently being processed (waiting for the add result). */
  pending: string | null;
  pendingAt: number | null;
  /** Checkout was requested; waiting for the confirmation page. */
  checkoutRequestedAt: number | null;
  purchasesAtCheckout: number | null;
  updatedAt: number;
}

export interface FragmentPart {
  id: string | null;
  part: number;
  total: number;
  data: string;
}

const PRODUCT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{3,99}$/;
const LOCALE_RE = /^[a-z]{2}-[a-z]{2}$/;

export function normalizeLocale(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const locale = value.trim().replace("_", "-").toLowerCase();
  return LOCALE_RE.test(locale) ? locale : null;
}

export function productUrl(locale: string, productId: string): string {
  return `https://store.playstation.com/${locale}/product/${encodeURIComponent(productId)}`;
}

export function base64UrlDecode(input: string): string {
  const clean = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function base64UrlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

/** Extract the handoff part from a location.hash (with or without leading #). */
export function readHandoffFragment(hash: string): FragmentPart | null {
  if (!hash) return null;
  let raw = hash.startsWith("#") ? hash.slice(1) : hash;
  // Fragments can contain other parts separated by & (rare); check each.
  const candidates = [raw, ...raw.split("&")];
  for (const candidate of candidates) {
    if (!candidate.startsWith(HANDOFF_PREFIX)) continue;
    const body = candidate.slice(HANDOFF_PREFIX.length);
    if (!body) return null;
    const chunked = body.match(/^([A-Za-z0-9]{1,32})\.(\d{1,3})\.(\d{1,3})\.([A-Za-z0-9_-]+)$/);
    if (chunked) {
      const part = Number(chunked[2]);
      const total = Number(chunked[3]);
      if (total < 1 || total > 200 || part < 1 || part > total) return null;
      return { id: chunked[1], part, total, data: chunked[4] };
    }
    if (!/^[A-Za-z0-9_-]+$/.test(body)) return null;
    return { id: null, part: 1, total: 1, data: body };
  }
  return null;
}

/** All handoff parts in one hash, in order. Chunks may share one fragment separated by &. */
export function readHandoffFragments(hash: string): FragmentPart[] {
  if (!hash) return [];
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const parts: FragmentPart[] = [];
  for (const candidate of raw.split("&")) {
    if (!candidate.startsWith(HANDOFF_PREFIX)) continue;
    const part = readHandoffFragment(`#${candidate}`);
    if (part) parts.push(part);
  }
  return parts;
}

/** Remove only the handoff part from a hash, keeping anything else. */
export function stripHandoffFragment(hash: string): string {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const kept = raw.split("&").filter((part) => !part.startsWith(HANDOFF_PREFIX));
  return kept.join("&");
}

function safeStoreUrl(value: unknown, locale: string, productId: string): string {
  if (typeof value === "string") {
    try {
      const url = new URL(value);
      if (
        url.protocol === "https:" &&
        url.hostname === "store.playstation.com" &&
        url.pathname.includes(`/product/${productId}`)
      ) {
        return `https://store.playstation.com${url.pathname}`;
      }
    } catch {
      /* fall through to the rebuilt URL */
    }
  }
  return productUrl(locale, productId);
}

/** Parse the decoded JSON payload. Throws on invalid payloads. */
export function parseHandoffPayload(json: string): HandoffPayload {
  const data = JSON.parse(json) as Record<string, unknown>;
  if (!data || typeof data !== "object") throw new Error("payload is not an object");
  if (data.v != null && data.v !== 1) throw new Error("unsupported payload version");
  const locale = normalizeLocale(data.locale) ?? "en-us";
  const region = typeof data.region === "string" ? data.region.slice(0, 8).toUpperCase() : "";
  if (!Array.isArray(data.items)) throw new Error("payload has no items");
  const seen = new Set<string>();
  const items: QueueItem[] = [];
  for (const raw of data.items) {
    let productId = "";
    let name = "";
    let storeUrl: unknown = null;
    if (typeof raw === "string") {
      productId = raw.trim();
    } else if (raw && typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      productId = typeof obj.productId === "string" ? obj.productId.trim() : "";
      name = typeof obj.name === "string" ? obj.name.slice(0, 200) : "";
      storeUrl = obj.storeUrl;
    }
    if (!PRODUCT_ID_RE.test(productId) || seen.has(productId)) continue;
    seen.add(productId);
    items.push({ productId, name: name || productId, storeUrl: safeStoreUrl(storeUrl, locale, productId) });
    if (items.length >= QUEUE_MAX_ITEMS) break;
  }
  if (!items.length) throw new Error("payload has no valid items");
  return { locale, region, items };
}

export interface ChunkBuffer {
  id: string;
  total: number;
  parts: Record<string, string>;
  at: number;
}

export const CHUNK_TTL_MS = 30 * 60 * 1000;

/** Add a fragment part to the chunk buffer. Returns the joined base64url data when complete. */
export function collectChunk(
  buffer: ChunkBuffer | null,
  part: FragmentPart,
  now = Date.now(),
): { buffer: ChunkBuffer | null; data: string | null } {
  if (part.total === 1) return { buffer: null, data: part.data };
  const id = part.id ?? "";
  let next: ChunkBuffer =
    buffer && buffer.id === id && buffer.total === part.total && now - buffer.at < CHUNK_TTL_MS
      ? { ...buffer, parts: { ...buffer.parts } }
      : { id, total: part.total, parts: {}, at: now };
  next.parts[String(part.part)] = part.data;
  next.at = now;
  for (let i = 1; i <= part.total; i++) {
    if (typeof next.parts[String(i)] !== "string") return { buffer: next, data: null };
  }
  let joined = "";
  for (let i = 1; i <= part.total; i++) joined += next.parts[String(i)];
  return { buffer: null, data: joined };
}

export function createQueue(payload: HandoffPayload, now = Date.now()): QueueState {
  return {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    locale: payload.locale,
    region: payload.region,
    items: payload.items,
    index: 0,
    phase: "adding",
    batchAdded: 0,
    added: 0,
    library: 0,
    skipped: 0,
    checkouts: 0,
    pending: null,
    pendingAt: null,
    checkoutRequestedAt: null,
    purchasesAtCheckout: null,
    updatedAt: now,
  };
}

export function parseQueueState(value: unknown): QueueState | null {
  if (!value || typeof value !== "object") return null;
  const q = value as Partial<QueueState>;
  if (!Array.isArray(q.items) || !q.items.length) return null;
  const items = q.items.filter(
    (item): item is QueueItem =>
      Boolean(item) && typeof item.productId === "string" && typeof item.storeUrl === "string",
  );
  if (!items.length) return null;
  const phase: QueuePhase = q.phase === "checkout" || q.phase === "paused" ? q.phase : "adding";
  return {
    id: typeof q.id === "string" ? q.id : "queue",
    locale: normalizeLocale(q.locale) ?? "en-us",
    region: typeof q.region === "string" ? q.region : "",
    items,
    index: Math.max(0, Math.min(items.length, Number(q.index) || 0)),
    phase,
    batchAdded: Math.max(0, Number(q.batchAdded) || 0),
    added: Math.max(0, Number(q.added) || 0),
    library: Math.max(0, Number(q.library) || 0),
    skipped: Math.max(0, Number(q.skipped) || 0),
    checkouts: Math.max(0, Number(q.checkouts) || 0),
    pending: typeof q.pending === "string" ? q.pending : null,
    pendingAt: typeof q.pendingAt === "number" ? q.pendingAt : null,
    checkoutRequestedAt: typeof q.checkoutRequestedAt === "number" ? q.checkoutRequestedAt : null,
    purchasesAtCheckout: typeof q.purchasesAtCheckout === "number" ? q.purchasesAtCheckout : null,
    updatedAt: typeof q.updatedAt === "number" ? q.updatedAt : 0,
  };
}

export type ItemOutcome = "added" | "library" | "skipped";

/**
 * Record the outcome of the current item and decide what happens next.
 * cartCount is the header cart count after the action (null if unknown).
 */
export function applyOutcome(
  queue: QueueState,
  outcome: ItemOutcome,
  cartCount: number | null,
  now = Date.now(),
): { queue: QueueState; next: "item" | "checkout" | "done" } {
  const next: QueueState = { ...queue, pending: null, pendingAt: null, updatedAt: now };
  next.index = Math.min(queue.items.length, queue.index + 1);
  if (outcome === "added") {
    next.added += 1;
    next.batchAdded += 1;
  } else if (outcome === "library") {
    next.library += 1;
  } else {
    next.skipped += 1;
  }
  const batchFull = next.batchAdded >= QUEUE_BATCH_SIZE || (cartCount != null && cartCount >= QUEUE_BATCH_SIZE);
  if (batchFull && next.batchAdded > 0) {
    next.phase = "checkout";
    return { queue: next, next: "checkout" };
  }
  if (next.index >= next.items.length) {
    if (next.batchAdded > 0) {
      next.phase = "checkout";
      return { queue: next, next: "checkout" };
    }
    return { queue: next, next: "done" };
  }
  return { queue: next, next: "item" };
}

/** After a checkout of this queue completed (or the cart turned out empty). */
export function afterCheckout(queue: QueueState, now = Date.now()): { queue: QueueState; next: "item" | "done" } {
  const next: QueueState = {
    ...queue,
    batchAdded: 0,
    phase: "adding",
    checkoutRequestedAt: null,
    purchasesAtCheckout: null,
    updatedAt: now,
  };
  return { queue: next, next: next.index >= next.items.length ? "done" : "item" };
}

export function queueProgress(queue: QueueState): { done: number; total: number; skipped: number } {
  return { done: Math.min(queue.index, queue.items.length), total: queue.items.length, skipped: queue.skipped };
}

/** Product id from a store product URL path, or null. */
export function productIdFromPath(pathname: string): string | null {
  const match = pathname.match(/\/product\/([^/?#]+)/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}
