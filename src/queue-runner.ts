import {
  afterCheckout,
  applyOutcome,
  base64UrlDecode,
  collectChunk,
  createQueue,
  parseHandoffPayload,
  parseQueueState,
  productIdFromPath,
  queueProgress,
  readHandoffFragment,
  readHandoffFragments,
  stripHandoffFragment,
  type ChunkBuffer,
  type ItemOutcome,
  type QueueState,
} from "./core/queue";
import { addConfirmed, decideProductAction, isProductNotFound } from "./queue-dom";
import { tryRemoteAdd } from "./cart-api";
import { findCartIframe, readHeaderCartCount, safeClick } from "./dom";
import {
  loadQueueChunksRaw,
  loadQueueRaw,
  saveHandoffCaptureRaw,
  saveQueueChunksRaw,
  saveQueueRaw,
} from "./storage";
import { loadHandoffCapture } from "./handoff-early";

/**
 * psfree queue runner. Runs only in the top store window.
 * It navigates product pages, adds free items, and hands each batch of 10 to the
 * existing free-only checkout flow (which keeps all of its guards).
 */

export interface QueueHost {
  debug: (message: string) => void;
  lang: () => "de" | "en";
  isRunning: () => boolean;
  setRunning: (running: boolean) => void;
  purchases: () => number;
  maxPurchases: () => number;
  pausedReason: () => string | null;
  refreshPanel: () => void;
  testHarness: () => boolean;
}

let host: QueueHost | null = null;
let busy = false;
let navigating = false;
let lastWaitLog = "";
let pageSeenAt = Date.now();
let pageSeenHref = "";

export function initQueueRunner(h: QueueHost): void {
  host = h;
}

export function loadQueue(): QueueState | null {
  return parseQueueState(loadQueueRaw());
}

function saveQueue(queue: QueueState | null): void {
  saveQueueRaw(queue);
}

function log(message: string): void {
  host?.debug(`psfree: ${message}`);
}

function waitMs(kind: "cta" | "result" | "checkout"): number {
  const test = host?.testHarness() ?? false;
  if (kind === "cta") return test ? 2500 : 15_000;
  if (kind === "result") return test ? 2500 : 10_000;
  return test ? 8000 : 120_000;
}

const OPEN_COUNT_KEY = "psn-free-checkout-psfree-open-count";

function openCount(productId: string): number {
  const raw = readSession(OPEN_COUNT_KEY) || "";
  const [id, count] = raw.split("|");
  if (id !== productId) return 0;
  const n = Number(count);
  return Number.isFinite(n) ? n : 0;
}

function bumpOpenCount(productId: string): number {
  const next = openCount(productId) + 1;
  writeSession(OPEN_COUNT_KEY, `${productId}|${next}`);
  return next;
}

function go(url: string, productId?: string): void {
  navigating = true;
  if (productId) writeSession(NAV_KEY, productId);
  location.assign(url);
}

function latestUrl(locale: string): string {
  return `https://store.playstation.com/${locale}/pages/latest`;
}

/** Read a handoff fragment, store the queue, and clear the fragment. */
const CAPTURE_TTL_MS = 2 * 60 * 60 * 1000;

function capturedHandoffHash(): { hash: string; source: string } | null {
  const capture = loadHandoffCapture();
  if (!capture) return null;
  if (Date.now() - capture.at > CAPTURE_TTL_MS) return null;
  if (capture.source === "psfree-page" && capture.payload) {
    const payload = capture.payload.startsWith("#") ? capture.payload.slice(1) : capture.payload;
    const hash = payload.startsWith("cc-psfree=") ? `#${payload}` : `#cc-psfree=${payload}`;
    return { hash, source: "psfree-page" };
  }
  if (capture.hash && capture.hash.includes("cc-psfree=")) {
    return { hash: capture.hash, source: capture.source };
  }
  return null;
}

export function consumeHandoffFragment(): boolean {
  let parts = readHandoffFragments(location.hash);
  let source = "fragment";
  if (!parts.length) {
    const query = new URLSearchParams(location.search).get("cc-psfree");
    if (query) {
      parts = readHandoffFragments(`#cc-psfree=${query}`);
      source = "query";
    }
  }
  if (!parts.length) {
    const captured = capturedHandoffHash();
    if (captured) {
      parts = readHandoffFragments(captured.hash);
      source = captured.source;
    }
  }
  if (!parts.length) return false;
  log(`handoff found via ${source} (${parts.length} part${parts.length === 1 ? "" : "s"}) at ${location.href}`);
  const rest = stripHandoffFragment(location.hash);
  try {
    history.replaceState(history.state, "", location.pathname + location.search + (rest ? `#${rest}` : ""));
  } catch {
    /* ignore */
  }
  const stored = loadQueueChunksRaw();
  const buffer = stored && typeof stored === "object" ? (stored as ChunkBuffer) : null;
  let nextBuffer = buffer;
  let data: string | null = null;
  for (const part of parts) {
    const collected = collectChunk(nextBuffer, part);
    nextBuffer = collected.buffer;
    if (collected.data != null) data = collected.data;
  }
  saveQueueChunksRaw(nextBuffer);
  if (data == null) {
    log(`handoff part ${parts[parts.length - 1].part}/${parts[parts.length - 1].total} received, waiting for the remaining parts`);
    host?.refreshPanel();
    return true;
  }
  try {
    const payload = parseHandoffPayload(base64UrlDecode(data));
    const queue = createQueue(payload);
    saveQueue(queue);
    saveHandoffCaptureRaw(null);
    log(`queue received via ${source}: ${queue.items.length} items (${payload.locale}), first ${queue.items[0]?.productId ?? "-"}`);
    if (host && !host.isRunning()) {
      // The queue drives navigation itself; checkout is enabled when a batch is ready.
    }
  } catch (error) {
    log(`handoff ignored: ${error instanceof Error ? error.message : String(error)}`);
  }
  host?.refreshPanel();
  return true;
}

export function queuePanelInfo(): { active: boolean; paused: boolean; text: string } {
  const queue = loadQueue();
  if (!queue) return { active: false, paused: false, text: "" };
  const p = queueProgress(queue);
  const de = (host?.lang() ?? "de") === "de";
  const state = queue.phase === "paused" ? (de ? " · pausiert" : " · paused") : queue.phase === "checkout" ? (de ? " · Checkout" : " · checkout") : "";
  const text = de
    ? `${p.done} von ${p.total} · übersprungen: ${p.skipped}${state}`
    : `${p.done} of ${p.total} · skipped: ${p.skipped}${state}`;
  return { active: true, paused: queue.phase === "paused", text };
}

export function pauseQueue(): void {
  const queue = loadQueue();
  if (!queue || queue.phase === "paused") return;
  saveQueue({ ...queue, phase: "paused", updatedAt: Date.now() });
  log("queue paused");
  host?.refreshPanel();
}

export function resumeQueue(): void {
  const queue = loadQueue();
  if (!queue || queue.phase !== "paused") return;
  const phase = queue.checkoutRequestedAt != null || (queue.batchAdded > 0 && queue.index >= queue.items.length) ? "checkout" : "adding";
  saveQueue({ ...queue, phase, updatedAt: Date.now() });
  log("queue resumed");
  if (phase === "checkout") host?.setRunning(true);
  host?.refreshPanel();
  void queueTick();
}

export function cancelQueue(): void {
  if (!loadQueue()) return;
  saveQueue(null);
  saveQueueChunksRaw(null);
  log("queue cancelled and cleared");
  host?.refreshPanel();
}

function finishQueue(queue: QueueState, reason: string): void {
  log(
    `queue finished (${reason}): ${queue.items.length} items, added to cart ${queue.added}, added to library ${queue.library}, skipped ${queue.skipped}, checkouts ${queue.checkouts}`,
  );
  saveQueue(null);
  host?.refreshPanel();
}

function currentItemUrl(queue: QueueState): string | null {
  const item = queue.items[queue.index];
  return item ? item.storeUrl : null;
}

function onItemPage(queue: QueueState): boolean {
  const item = queue.items[queue.index];
  if (!item) return false;
  const id = productIdFromPath(location.pathname);
  if (id != null && id.toUpperCase() === item.productId.toUpperCase()) return true;
  // Some product URLs redirect to a concept page that no longer contains the product id.
  const nav = readSession(NAV_KEY);
  if (nav && nav.toUpperCase() === item.productId.toUpperCase() && /\/concept\//i.test(location.pathname)) return true;
  // Logged-out avatar/theme pages redirect to /error and then drop the query string.
  // Treat that error page as the item we just opened so the queue does not reload forever.
  if (nav && nav.toUpperCase() === item.productId.toUpperCase() && /\/error\/?$/i.test(location.pathname)) return true;
  const errorId = new URLSearchParams(location.search).get("productId");
  if (errorId && errorId.toUpperCase() === item.productId.toUpperCase()) return true;
  return false;
}

async function finishItem(queue: QueueState, outcome: ItemOutcome, note: string): Promise<void> {
  writeSession(OPEN_COUNT_KEY, "");
  const item = queue.items[queue.index];
  const count = readHeaderCartCount();
  const result = applyOutcome(queue, outcome, count);
  log(`item ${queue.index + 1}/${queue.items.length} ${item?.name ?? ""}: ${outcome} (${note})`);
  if (result.next === "done") {
    finishQueue(result.queue, "all items processed");
    return;
  }
  saveQueue(result.queue);
  host?.refreshPanel();
  if (result.next === "checkout") {
    await beginCheckout(result.queue);
    return;
  }
  const url = currentItemUrl(result.queue);
  if (url) go(url, result.queue.items[result.queue.index]?.productId);
}

async function beginCheckout(queue: QueueState): Promise<void> {
  if (!host) return;
  if (host.purchases() >= host.maxPurchases()) {
    saveQueue({ ...queue, phase: "paused" });
    log("queue paused: max purchases limit reached");
    host.refreshPanel();
    return;
  }
  const next: QueueState = {
    ...queue,
    phase: "checkout",
    checkoutRequestedAt: Date.now(),
    purchasesAtCheckout: host.purchases(),
  };
  saveQueue(next);
  host.setRunning(true);
  log(`batch ready (${queue.batchAdded} added) -> opening cart for free-only checkout`);
  host.refreshPanel();
  if (!findCartIframe() && !/\/pages\/latest/.test(location.pathname)) {
    // The header cart button is available on store pages; latest is a safe place.
    go(latestUrl(queue.locale));
  }
}


function isErrorLanding(): boolean {
  return /\/error\/?$/i.test(location.pathname) || isProductNotFound();
}

async function handleMissingStorePage(queue: QueueState): Promise<void> {
  const item = queue.items[queue.index];
  if (!item) return;
  log(`item ${queue.index + 1}/${queue.items.length} ${item.productId}: no store page at ${location.href}`);
  const remote = await tryRemoteAdd(queue.locale, item.productId);
  log(`item ${queue.index + 1}/${queue.items.length} remote add: ${remote.reason}`);
  if (remote.ok) {
    await finishItem(queue, remote.outcome, remote.reason);
    return;
  }
  await finishItem(queue, "skipped", remote.reason.startsWith("no store page") ? remote.reason : `no store page; ${remote.reason}`);
}

async function processItemPage(queue: QueueState): Promise<void> {
  const item = queue.items[queue.index];
  if (!item) return;
  if (pageSeenHref !== location.href) {
    pageSeenHref = location.href;
    pageSeenAt = Date.now();
  }

  if (queue.pending === item.productId) {
    // Clicked earlier; wait for the result.
    const kind = pendingKind(item.productId);
    const count = readHeaderCartCount();
    const before = pendingCount(item.productId);
    const confirmed =
      addConfirmed(kind) ||
      (kind === "add-cart" && count != null && before != null && count > before);
    if (confirmed) {
      await finishItem(queue, kind === "add-cart" ? "added" : "library", "confirmed");
      return;
    }
    const age = Date.now() - (queue.pendingAt ?? Date.now());
    if (age > waitMs("result")) {
      if (kind === "add-library") {
        await finishItem(queue, "library", "clicked, no confirmation shown");
      } else {
        await finishItem(queue, "skipped", "add to cart not confirmed");
      }
    }
    return;
  }

  if (isErrorLanding()) {
    await handleMissingStorePage(queue);
    return;
  }
  const decision = decideProductAction();
  if (decision.action === "skip" && decision.reason === "product page not found") {
    await handleMissingStorePage(queue);
    return;
  }
  if (decision.action === "wait") {
    if (Date.now() - pageSeenAt > waitMs("cta")) {
      await finishItem(queue, "skipped", `timeout: ${decision.reason}`);
    } else if (lastWaitLog !== location.href + decision.reason) {
      lastWaitLog = location.href + decision.reason;
      log(`waiting: ${decision.reason}`);
    }
    return;
  }
  if (decision.action === "skip") {
    await finishItem(queue, "skipped", decision.reason);
    return;
  }
  const button = decision.cta.button;
  if (!button) {
    await finishItem(queue, "skipped", "CTA disappeared");
    return;
  }
  const before = readHeaderCartCount();
  if (!safeClick(button)) {
    await finishItem(queue, "skipped", "CTA click blocked");
    return;
  }
  rememberPending(item.productId, decision.kind, before);
  saveQueue({ ...queue, pending: item.productId, pendingAt: Date.now(), updatedAt: Date.now() });
  log(`item ${queue.index + 1}/${queue.items.length} ${item.name}: clicked "${decision.cta.label}" (${decision.kind}, price "${decision.cta.priceText}")`);
}

const PENDING_KIND_KEY = "psn-free-checkout-psfree-pending-kind";
const PENDING_COUNT_KEY = "psn-free-checkout-psfree-pending-count";
const NAV_KEY = "psn-free-checkout-psfree-nav";

function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string | null): void {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function rememberPending(productId: string, kind: "add-cart" | "add-library", count: number | null): void {
  writeSession(PENDING_KIND_KEY, `${productId}|${kind}`);
  writeSession(PENDING_COUNT_KEY, count == null ? null : `${productId}|${count}`);
}

function pendingKind(productId: string): "add-cart" | "add-library" {
  const raw = readSession(PENDING_KIND_KEY) || "";
  const [id, kind] = raw.split("|");
  if (id === productId && kind === "add-library") return "add-library";
  return "add-cart";
}

function pendingCount(productId: string): number | null {
  const raw = readSession(PENDING_COUNT_KEY) || "";
  const [id, count] = raw.split("|");
  if (id !== productId || count == null || count === "") return null;
  const n = Number(count);
  return Number.isFinite(n) ? n : null;
}

async function checkoutTick(queue: QueueState): Promise<void> {
  if (!host) return;
  if (queue.checkoutRequestedAt == null) {
    await beginCheckout(queue);
    return;
  }
  if (host.purchases() > (queue.purchasesAtCheckout ?? host.purchases())) {
    const result = afterCheckout({ ...queue, checkouts: queue.checkouts + 1 });
    log(`batch checkout completed (${result.queue.checkouts})`);
    if (result.next === "done") {
      finishQueue(result.queue, "all items processed");
      return;
    }
    saveQueue(result.queue);
    const url = currentItemUrl(result.queue);
    if (url) go(url, result.queue.items[result.queue.index]?.productId);
    return;
  }
  if (host.pausedReason()) {
    saveQueue({ ...queue, phase: "paused" });
    log(`queue paused: checkout paused (${host.pausedReason()})`);
    host.refreshPanel();
    return;
  }
  const age = Date.now() - queue.checkoutRequestedAt;
  if (age > waitMs("checkout")) {
    const count = readHeaderCartCount();
    if (count === 0 && !findCartIframe()) {
      const result = afterCheckout(queue);
      log("checkout wait: cart is empty, continuing with the next items");
      if (result.next === "done") {
        finishQueue(result.queue, "all items processed");
        return;
      }
      saveQueue(result.queue);
      const url = currentItemUrl(result.queue);
      if (url) go(url, result.queue.items[result.queue.index]?.productId);
      return;
    }
    saveQueue({ ...queue, phase: "paused" });
    log("queue paused: checkout did not complete in time");
    host.refreshPanel();
  }
}

/** Drive the queue. Called periodically from the top store window. */
export async function queueTick(): Promise<void> {
  if (!host || busy || navigating) return;
  const queue = loadQueue();
  if (!queue || queue.phase === "paused") return;
  busy = true;
  try {
    if (queue.phase === "checkout") {
      await checkoutTick(queue);
      return;
    }
    if (queue.index >= queue.items.length) {
      if (queue.batchAdded > 0) await beginCheckout(queue);
      else finishQueue(queue, "all items processed");
      return;
    }
    if (onItemPage(queue)) {
      await processItemPage(queue);
      return;
    }
    const url = currentItemUrl(queue);
    if (url && !findCartIframe()) {
      const item = queue.items[queue.index];
      const opens = bumpOpenCount(item.productId);
      if (opens > 2) {
        log(`item ${queue.index + 1}/${queue.items.length} ${item.productId}: opened ${opens} times, skipping to avoid a loop`);
        await finishItem(queue, "skipped", "no store page; loop guard");
        return;
      }
      log(`opening item ${queue.index + 1}/${queue.items.length}: ${item.productId} -> ${url} (now ${location.href}, open ${opens})`);
      go(url, item.productId);
    } else if (url && findCartIframe()) {
      log(`waiting to open item ${queue.index + 1}/${queue.items.length}: cart overlay is open at ${location.href}`);
    }
  } finally {
    busy = false;
  }
}

/** True while the queue is checking out a batch, so the normal checkout loop should run. */
export function queueWantsCheckout(): boolean {
  const queue = loadQueue();
  return Boolean(queue && queue.phase === "checkout");
}
