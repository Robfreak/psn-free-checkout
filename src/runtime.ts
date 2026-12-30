import { describeButtons, describeTotalArea } from "./dom";
import { detectCartError } from "./cart-error-dom";
import {
  ERROR_RELOAD_KEY,
  errorReloadWaitMs,
  isCheckoutErrorPath,
  isStoreCartPath,
  type CartErrorSignal,
} from "./core/cart-error";
import { decideZeroCountReload } from "./core/cart-count";
import { decideFreeCart } from "./core/decision";
import { isFreshReloadMark, ZERO_RELOAD_KEY } from "./core/reload";
import { iframeReportState, IFRAME_HEARTBEAT_TIMEOUT_MS } from "./core/heartbeat";
import { parsePrice } from "./core/price";
import { clampIntervalSec, clampMaxPurchases, nextWaitMs } from "./core/timing";
import {
  cartReady,
  cartTiles,
  collectCartItemText,
  collectItemPriceTexts,
  collectTotalText,
  detectVisibleBlocker,
  findCartIframe,
  findHeaderCartButton,
  findPurchaseButton,
  inspectConsentCheckboxes,
  inspectPurchaseButton,
  isOrderConfirmationPage,
  readHeaderCartCount,
  readOrderNumber,
  readRedirectUrl,
  safeClick,
  storeLocalePath,
  tickConsentCheckboxes,
} from "./dom";
import { t, type Lang, type StringKey } from "./i18n";
import { notifyUser } from "./notify";
import { ensurePanel, renderPanel } from "./panel";
import { CHECKOUT_HOST, STORE_HOST, STORE_LATEST_PATH } from "./selectors";
import {
  cancelQueue,
  consumeHandoffFragment,
  initQueueRunner,
  loadQueue,
  pauseQueue,
  queuePanelInfo,
  queueTick,
  resumeQueue,
} from "./queue-runner";
import {
  clearCartOpened,
  loadCartError,
  loadLastCartErrorReload,
  saveCartError,
  saveLastCartErrorReload,
  loadCartOpenedAt,
  loadIframeHeartbeat,
  loadLog,
  loadSession,
  loadSettings,
  markCartOpened,
  pushLog,
  resetSessionIfNewStoreVisit,
  saveSession,
  saveSettings,
  watchSharedState,
  writeIframeHeartbeat,
  type SessionState,
  type Settings,
} from "./storage";

let settings: Settings = loadSettings();
let session: SessionState = loadSession();
let timer: number | null = null;
let busy = false;
let shadow: ShadowRoot | null = null;
let purchaseClicked = false;
let heartbeatTimer: number | null = null;
let sharedWatchStarted = false;
let sawCartIframe = false;
let cartErrorLatched: string | null = null;
let cartErrorSignalId: string | null = null;
let errorReloading = false;
let frameUnloading = false;
const frameStartedAt = Date.now();
let cooldownLoggedFor: string | null = null;
let storageErrorLoggedFor: string | null = null;
let lastStoreUrl: string | null = null;
const frameId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function isTopWindow(): boolean {
  try {
    return window.top === window;
  } catch {
    return true;
  }
}

function isTestHarness(): boolean {
  try {
    return (window as unknown as { __PSN_FREE_CHECKOUT_TEST__?: boolean }).__PSN_FREE_CHECKOUT_TEST__ === true;
  } catch {
    return false;
  }
}

function isStoreHost(): boolean {
  return location.hostname === STORE_HOST || isTestHarness();
}

function isCheckoutHost(): boolean {
  return location.hostname === CHECKOUT_HOST || isTestHarness();
}

function isCartIframe(): boolean {
  if (isTopWindow()) return false;
  if (!isCheckoutHost()) return false;
  return /\/cart\b/i.test(location.pathname) || /\/unified\/cart\b/i.test(location.pathname);
}

function isErrorIframe(): boolean {
  return !isTopWindow() && isCheckoutHost() && isCheckoutErrorPath(location.pathname);
}

function frameRole(): string {
  if (isErrorIframe()) return "iframe-cart-error";
  if (isCartIframe()) return "iframe-cart";
  if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) return "top-confirmation";
  if (isTopWindow() && isStoreHost()) return "top-store";
  if (isTopWindow() && isCheckoutHost()) return "top-checkout";
  return isTopWindow() ? "top-other" : "iframe-other";
}

function cartWaitMs(): number {
  return isTestHarness() ? 4000 : 20_000;
}

function buttonWaitMs(): number {
  return isTestHarness() ? 2000 : 5000;
}

function confirmWaitMs(): number {
  return isTestHarness() ? 4000 : 20_000;
}

/** A cart overlay open this long without checkout or confirmation counts as stuck. */
function cartStuckMs(): number {
  return isTestHarness() ? 2500 : 25_000;
}

function heartbeatTimeoutMs(): number {
  return isTestHarness() ? 3000 : IFRAME_HEARTBEAT_TIMEOUT_MS;
}

function debug(message: string): void {
  console.log(`[PFC] ${message}`);
  session = pushLog(loadSession(), `[PFC] ${message}`);
  refreshPanel();
}

function refreshPanel(): void {
  if (!shadow) return;
  settings = loadSettings();
  session = loadSession();
  session = { ...session, log: loadLog() };
  renderPanel(
    shadow,
    settings,
    session,
    currentStatus(),
    iframeStatusText(),
    iframeMissing(),
    isTopWindow() && isStoreHost() ? queuePanelInfo() : undefined,
  );
}

function localizeReason(reason: string, lang: Lang): string {
  if (lang === "en") return reason;
  return reason
    .replace(/^cart is empty$/, "Warenkorb ist leer")
    .replace(/^cart mentions a subscription$/, "Warenkorb erwähnt ein Abonnement")
    .replace(/^no line-item prices found$/, "Keine Artikelpreise gefunden")
    .replace(/^order total could not be found$/, "Bestellsumme nicht gefunden")
    .replace(/^order total could not be parsed: /, "Bestellsumme nicht lesbar: ")
    .replace(/^order total is negative /, "Bestellsumme ist negativ ")
    .replace(/^order total is not zero /, "Bestellsumme ist nicht null ")
    .replace(/^line item (\d+) price could not be parsed: /, "Artikel $1: Preis nicht lesbar: ")
    .replace(/^line item (\d+) is negative /, "Artikel $1 ist negativ ")
    .replace(/^line item (\d+) is not free /, "Artikel $1 ist nicht kostenlos ");
}

function currentStatus(): string {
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
    heartbeatTimeoutMs(),
  );
}

function iframeMissing(): boolean {
  return isTopWindow() && isStoreHost() && currentIframeState() === "missing";
}

function iframeStatusText(): string {
  const lang = settings.lang;
  const state = isTopWindow() && isStoreHost() ? currentIframeState() : "idle";
  if (state === "ok") return t(lang, "iframeOk");
  if (state === "waiting") return t(lang, "iframeWaiting");
  if (state === "missing") return t(lang, "iframeMissing");
  return t(lang, "iframeIdle");
}

function pauseAuto(reason: string): void {
  settings = { ...loadSettings(), running: false };
  session = { ...loadSession(), pausedReason: reason, consecutiveErrors: 0, purchaseClickedAt: null };
  saveSettings(settings);
  saveSession(session);
  debug(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
  notifyUser(t(settings.lang, "title"), localizeReason(reason, settings.lang), settings.notifications);
  refreshPanel();
}

function schedule(delayMs?: number): void {
  if (timer != null) window.clearTimeout(timer);
  settings = loadSettings();
  if (!settings.running) return;
  const wait = delayMs ?? (isTestHarness() ? 350 : nextWaitMs(settings.intervalSec, loadSession().consecutiveErrors));
  timer = window.setTimeout(() => {
    void tick();
  }, wait);
}

async function tick(): Promise<void> {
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

async function runCycle(): Promise<void> {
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

  if (isTopWindow() && isStoreHost()) {
    rememberStoreUrl();
    if (processCartErrorSignal()) return;
  }

  if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) {
    handleConfirmation();
    return;
  }

  if (isCartIframe() || isErrorIframe()) {
    await handleCartFrame();
    return;
  }

  if (isTopWindow() && isStoreHost()) {
    const queue = loadQueue();
    if (queue && queue.phase !== "checkout") {
      debug("psfree queue is adding items; cart checkout waits for the next batch of 10");
      return;
    }
    handleStoreTop();
    return;
  }

  debug(`no handler for ${frameRole()}`);
}

function readReloadMark(): string | null {
  try {
    return sessionStorage.getItem(ZERO_RELOAD_KEY);
  } catch {
    return null;
  }
}

function clearReloadMark(): void {
  try {
    sessionStorage.removeItem(ZERO_RELOAD_KEY);
  } catch {
    /* ignore */
  }
}

function checkoutIframePresent(): boolean {
  return Boolean(document.querySelector('iframe[src*="checkout.playstation.com"], iframe[src*="/unified/cart"]'));
}

/**
 * Header count is 0 or unreadable. Returns true when the page is being reloaded.
 * A 0 right after our own reload is trusted for this cycle only.
 */
function handleZeroOrUnreadableCount(count: number | null): boolean {
  const justReloaded = isFreshReloadMark(readReloadMark(), Date.now());
  // Consume the marker: it only covers the cycle directly after the reload.
  clearReloadMark();
  const inProgress =
    checkoutIframePresent() ||
    findCartIframe() != null ||
    loadCartOpenedAt() != null ||
    loadSession().purchaseClickedAt != null;
  let canMark = false;
  try {
    sessionStorage.setItem(ZERO_RELOAD_KEY, String(Date.now()));
    canMark = sessionStorage.getItem(ZERO_RELOAD_KEY) != null;
    sessionStorage.removeItem(ZERO_RELOAD_KEY);
  } catch {
    canMark = false;
  }
  const action = decideZeroCountReload({
    justReloaded,
    autoOn: loadSettings().running,
    cartOrCheckoutInProgress: inProgress,
    canMark,
  });
  const what = count == null ? "unreadable" : String(count);
  if (action === "trust") {
    debug(`count ${what} after reload -> trusted for this cycle`);
    return false;
  }
  if (action === "skip") {
    if (inProgress) debug(`count ${what}, cart/checkout in progress -> no reload`);
    else if (!canMark) debug(`count ${what}, sessionStorage unavailable -> no reload`);
    return false;
  }
  try {
    sessionStorage.setItem(ZERO_RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  debug(`count ${what} -> reload to recheck`);
  window.setTimeout(() => location.reload(), 150);
  return true;
}

function rememberStoreUrl(): void {
  if (isTopWindow() && isStoreHost() && !isStoreCartPath(location.pathname)) {
    lastStoreUrl = location.href;
  }
}

function checkoutFrames(): HTMLIFrameElement[] {
  return Array.from(
    document.querySelectorAll<HTMLIFrameElement>(
      'iframe[src*="checkout.playstation.com"], iframe[src*="/unified/cart"]',
    ),
  ).filter((frame) => Boolean(frame.getAttribute("src")));
}

function purchaseRecentlySubmitted(): boolean {
  if (purchaseClicked) return true;
  const at = loadSession().purchaseClickedAt;
  return at != null && Date.now() - at < confirmWaitMs();
}

/** Stop working in this iframe and tell the top store frame through the shared heartbeat channel. */
function requestCartErrorReload(text: string): void {
  if (frameUnloading || !loadSettings().running) return;
  if (purchaseRecentlySubmitted()) return;
  const first = cartErrorLatched == null;
  if (first) {
    cartErrorLatched = text.slice(0, 200);
    cartErrorSignalId = `${frameId}-${Date.now()}`;
  }
  const existing = loadCartError();
  if (!existing || existing.id !== cartErrorSignalId) {
    const signal: CartErrorSignal = {
      id: cartErrorSignalId!,
      at: Date.now(),
      action: "cart error -> reload",
      text: cartErrorLatched!,
      sessionId: loadSession().sessionId,
      frameStartedAt,
    };
    saveCartError(signal);
    if (first) debug(`cart error detected: ${cartErrorLatched} -> reload`);
    else debug(`cart error signaled: ${cartErrorLatched} -> reload`);
  }
}

/** True means the iframe must not click anything. */
function stopOnCartError(): boolean {
  if (purchaseRecentlySubmitted()) return cartErrorLatched != null;
  if (isOrderConfirmationPage()) return false;
  if (!loadSettings().running) {
    // Without auto mode, never reload; still avoid clicking an errored cart.
    return cartErrorLatched != null || detectCartError() != null;
  }
  if (cartErrorLatched != null) {
    requestCartErrorReload(cartErrorLatched);
    return true;
  }
  const error = detectCartError();
  if (!error) return false;
  requestCartErrorReload(error);
  return true;
}

function recoveryStoreUrl(frames: HTMLIFrameElement[]): string | null {
  if (!isStoreCartPath(location.pathname)) return null;
  const candidates: string[] = [];
  if (lastStoreUrl) candidates.push(lastStoreUrl);
  for (const frame of frames) {
    try {
      const host = new URL(frame.src, location.href).searchParams.get("hostUrl");
      if (host) candidates.push(host);
    } catch {
      /* ignore */
    }
  }
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate, location.href);
      if (url.origin === location.origin && !isStoreCartPath(url.pathname)) return url.href;
    } catch {
      /* ignore */
    }
  }
  const locale = storeLocalePath();
  return `${location.origin}${locale ? "/" + locale : ""}${STORE_LATEST_PATH}`;
}

function lastErrorReload(): number | null {
  let local: number | null = null;
  try {
    const raw = Number(sessionStorage.getItem(ERROR_RELOAD_KEY));
    if (Number.isFinite(raw) && raw > 0) local = raw;
  } catch {
    /* ignore */
  }
  const shared = loadLastCartErrorReload();
  if (local == null) return shared;
  if (shared == null) return local;
  return Math.max(local, shared);
}

/** Top store: consume the error signal. Returns true while handling an error. */

/** Open cart with no progress for too long -> tell top frame to reload. */
function requestStuckReload(reason: string): void {
  if (!loadSettings().running || purchaseRecentlySubmitted() || errorReloading) return;
  if (loadCartError()) {
    processCartErrorSignal();
    return;
  }
  const openedAt = loadCartOpenedAt() ?? Date.now();
  debug(`${reason} (open ${Math.round((Date.now() - openedAt) / 1000)} s) -> reload`);
  // No frameStartedAt: stuck is decided by the top store, and the page boot time
  // must not make a later stuck signal look older than the last reload marker.
  saveCartError({
    id: `stuck-${Date.now()}`,
    at: Date.now(),
    action: "cart error -> reload",
    text: reason,
    sessionId: loadSession().sessionId,
  });
  processCartErrorSignal();
}

function maybeReloadStuckCart(extraReason?: string): boolean {
  if (!loadSettings().running || purchaseRecentlySubmitted() || errorReloading) return false;
  const openedAt = loadCartOpenedAt();
  if (openedAt == null) return false;
  if (Date.now() - openedAt <= cartStuckMs()) return false;
  requestStuckReload(extraReason || "cart stuck");
  return errorReloading || loadCartError() != null;
}

function processCartErrorSignal(): boolean {
  if (errorReloading) return true;
  if (!isTopWindow() || !isStoreHost() || !loadSettings().running) return false;

  let frames = checkoutFrames();
  let signal = loadCartError();
  if (!signal) {
    // The top frame can also see an iframe whose src points directly at an error page.
    const direct = frames.find((frame) => {
      try {
        return isCheckoutErrorPath(new URL(frame.src, location.href).pathname);
      } catch {
        return false;
      }
    });
    if (!direct || purchaseRecentlySubmitted()) return false;
    signal = {
      id: `top-${Date.now()}`,
      at: Date.now(),
      action: "cart error -> reload",
      text: "checkout error URL",
      sessionId: loadSession().sessionId,
    };
    saveCartError(signal);
    debug("cart error detected: checkout error URL -> reload");
  }

  const current = loadSession();
  if (signal.sessionId && current.sessionId && signal.sessionId !== current.sessionId) {
    saveCartError(null);
    debug("cart error signal from another session discarded");
    return false;
  }

  // An iframe that was already replaced must not trigger another reload in the new page.
  const previousReload = lastErrorReload();
  if (
    previousReload != null &&
    signal.frameStartedAt != null &&
    signal.frameStartedAt <= previousReload
  ) {
    saveCartError(null);
    debug("stale cart error signal discarded");
    return false;
  }

  // Only the tab that actually shows a checkout overlay handles the signal.
  if (!frames.length) return false;

  if (purchaseRecentlySubmitted() || isOrderConfirmationPage()) return false;

  const now = Date.now();
  const waitMs = errorReloadWaitMs(lastErrorReload(), now);
  if (waitMs > 0) {
    if (cooldownLoggedFor !== signal.id) {
      cooldownLoggedFor = signal.id;
      debug(`cart error reload delayed: cooldown, ${Math.ceil(waitMs / 1000)} s remaining`);
    }
    return true;
  }

  let persisted = false;
  try {
    sessionStorage.setItem(ERROR_RELOAD_KEY, String(now));
    persisted = sessionStorage.getItem(ERROR_RELOAD_KEY) === String(now);
  } catch {
    /* shared storage is the fallback */
  }
  saveLastCartErrorReload(now);
  persisted = persisted || loadLastCartErrorReload() === now;
  if (!persisted) {
    if (storageErrorLoggedFor !== signal.id) {
      storageErrorLoggedFor = signal.id;
      debug("cart error: cannot store reload marker -> no reload");
    }
    return true;
  }

  errorReloading = true;
  const target = recoveryStoreUrl(frames);
  debug(`cart error -> reload: ${signal.text}`);
  saveCartError(null);
  frames.forEach((frame) => frame.remove());
  frames = [];
  sawCartIframe = false;
  clearCartOpened();
  // The false-zero check starts fresh on the new page; use its own separate marker.
  clearReloadMark();
  const fresh = loadSession();
  if (fresh.consecutiveErrors) {
    session = { ...fresh, consecutiveErrors: 0 };
    saveSession(session);
  }
  if (target) {
    try {
      history.replaceState(history.state, "", target);
      debug(`cart overlay closed; restored store URL ${target}`);
    } catch {
      debug("cart overlay closed; could not restore store URL");
    }
  } else {
    debug("cart overlay closed");
  }
  debug("top-store reloading");
  window.setTimeout(() => {
    if (!loadSettings().running) {
      errorReloading = false;
      debug("cart error reload cancelled because auto mode is off");
      return;
    }
    if (purchaseRecentlySubmitted()) {
      errorReloading = false;
      return;
    }
    location.reload();
  }, 150);
  return true;
}

function handleStoreTop(): void {
  if (processCartErrorSignal()) return;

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
      heartbeatTimeoutMs(),
    );
    debug(`cart iframe already open, heartbeat=${state}`);
    if (state === "missing") {
      debug(t(settings.lang, "iframeMissing"));
      requestStuckReload("cart iframe heartbeat missing");
      refreshPanel();
      return;
    }
    if (maybeReloadStuckCart("cart open without progress")) {
      refreshPanel();
      return;
    }
    refreshPanel();
    return;
  }

  clearCartOpened();

  const count = readHeaderCartCount();
  if (count == null || count <= 0) {
    if (count == null) {
      session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
      saveSession(session);
      debug("header cart button not found");
    } else {
      debug(`header cart count=${count}`);
    }
    if (handleZeroOrUnreadableCount(count)) return;
    if (count != null) debug(t(settings.lang, "empty"));
    return;
  }
  clearReloadMark();
  debug(`header cart count=${count}`);

  const button = findHeaderCartButton();
  if (button) {
    // No overlay is open here, so any remaining error signal is stale.
    if (loadCartError()) saveCartError(null);
  }
  if (button && safeClick(button)) {
    markCartOpened();
    debug(`clicked header cart button (${count})`);
    return;
  }
  session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
  saveSession(session);
  debug("header cart button click failed");
}

function describePrices(itemPriceTexts: string[], totalText: string | null): void {
  debug(`tiles found=${cartTiles().length}`);
  itemPriceTexts.forEach((text, index) => {
    const parsed = parsePrice(text);
    debug(
      parsed.ok
        ? `item ${index + 1} price "${text}" -> ${parsed.amount}`
        : `item ${index + 1} price "${text}" unparsed: ${parsed.reason}`,
    );
  });
  if (totalText == null) {
    debug("total missing from payment-summary-total-line");
    return;
  }
  const total = parsePrice(totalText);
  debug(total.ok ? `total "${totalText}" -> ${total.amount}` : `total "${totalText}" unparsed: ${total.reason}`);
}

async function pollUntil(label: string, timeoutMs: number, check: () => boolean): Promise<boolean> {
  const started = Date.now();
  debug(`wait start: ${label}, timeout ${timeoutMs} ms`);
  while (Date.now() - started < timeoutMs) {
    if (stopOnCartError()) {
      debug(`wait stopped: ${label}, cart error`);
      return false;
    }
    if (check()) {
      debug(`wait ok: ${label} after ${Date.now() - started} ms`);
      return true;
    }
    await wait(isTestHarness() ? 80 : 200);
  }
  debug(`timeout: ${label} after ${timeoutMs} ms`);
  return false;
}

async function handleCartFrame(): Promise<void> {
  writeIframeHeartbeat(location.href);

  if (session.purchaseClickedAt && Date.now() - session.purchaseClickedAt < confirmWaitMs()) {
    debug("purchase already clicked this cycle, checking blockers and confirmation");
    await waitForConfirmationOrBlocker();
    return;
  }
  if (cartErrorLatched != null) {
    stopOnCartError();
    return;
  }
  if (stopOnCartError()) return;

  const ready = await pollUntil("cart tiles and total", cartWaitMs(), () => cartReady());
  if (stopOnCartError()) return;
  if (!ready) {
    debug(
      `cart not ready: tiles=${cartTiles().length} prices=${collectItemPriceTexts().length} total=${collectTotalText() ?? "null"}`,
    );
    debug(describeTotalArea());
    requestCartErrorReload(
      `cart tiles did not load within ${cartWaitMs()} ms (tiles=${cartTiles().length})`,
    );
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
    cartText: collectCartItemText(),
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
    cartText: collectCartItemText(),
  });
  debug(`free-cart recheck=${again.action} reason=${again.reason}`);
  if (again.action !== "checkout") {
    pauseAuto(again.reason);
    return;
  }

  debug(`${t(settings.lang, "freeOk")} (${totalText})`);
  if (stopBeforeCartClick()) return;

  const consentBefore = inspectConsentCheckboxes();
  debug(
    `consent found=${consentBefore.found} checked=${consentBefore.checked} ids=${consentBefore.ids.join(",") || "none"}`,
  );
  const tickResult = tickConsentCheckboxes();
  debug(
    `consent click: found=${tickResult.found} already=${tickResult.alreadyChecked} clicked=${tickResult.clicked} labelClicked=${tickResult.labelClicked} checkedAfter=${tickResult.checkedAfter}`,
  );

  const enabled = await pollUntil("purchase button enabled", buttonWaitMs(), () => findPurchaseButton() != null);
  const buttonState = inspectPurchaseButton();
  debug(
    `purchase button found=${buttonState.found} disabled=${buttonState.disabled} visible=${buttonState.visible} label="${buttonState.label}"`,
  );
  if (stopOnCartError()) return;
  if (!enabled) {
    debug("timeout: inner purchase button stayed disabled or missing after consent");
    debug(describeButtons());
    debug(describeTotalArea());
    requestCartErrorReload("purchase button stuck after consent");
    return;
  }

  const recheck = decideFreeCart({
    empty: false,
    totalText: collectTotalText(),
    itemPriceTexts: collectItemPriceTexts(),
    cartText: collectCartItemText(),
  });
  debug(`free-cart final check=${recheck.action} reason=${recheck.reason}`);
  if (recheck.action !== "checkout") {
    pauseAuto(recheck.reason);
    return;
  }

  if (stopBeforeCartClick()) return;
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
    pauseAuto("Kaufschaltfläche ist gesperrt");
    return;
  }
  debug("purchase click done");
  await waitForConfirmationOrBlocker();
}

function stopBeforeCartClick(): boolean {
  if (stopOnCartError()) return true;
  if (!loadSettings().running) {
    debug("auto mode is off -> no click");
    return true;
  }
  return false;
}

/** A cart error after the purchase click means the order did not go through: forget the click and reload. */
function recoverFromErrorAfterPurchase(): boolean {
  if (isOrderConfirmationPage()) return false;
  const error = detectCartError();
  if (!error) return false;
  debug(`cart error after purchase click: ${error.slice(0, 120)} -> reset click and reload`);
  purchaseClicked = false;
  session = { ...loadSession(), purchaseClickedAt: null };
  saveSession(session);
  requestCartErrorReload(error);
  return true;
}

async function waitForConfirmationOrBlocker(): Promise<void> {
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
      pauseAuto(t(settings.lang, blocker as StringKey));
      return;
    }
    if (recoverFromErrorAfterPurchase()) return;
    await wait(isTestHarness() ? 80 : 250);
  }
  debug(
    `timeout: no confirmation URL /post-purchase/order-confirmation/ and no data-qa=order-confirmation-greeting after ${timeoutMs} ms`,
  );
}

function handleConfirmation(): void {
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
      consecutiveErrors: 0,
    };
    saveSession(session);
    debug(`Gratis-Checkout abgeschlossen (${session.purchases}), Bestellung ${orderNumber}`);
  } else {
    debug(`order ${orderNumber || "missing"} already counted or empty`);
  }

  const locale = storeLocalePath();
  const target =
    readRedirectUrl() ||
    (locale
      ? `https://store.playstation.com/${locale}${STORE_LATEST_PATH}`
      : "https://store.playstation.com/");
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function start(): void {
  const queue = isTopWindow() && isStoreHost() ? loadQueue() : null;
  if (queue && queue.phase === "paused") {
    resumeQueue();
    return;
  }
  settings = { ...loadSettings(), running: true };
  session = { ...loadSession(), pausedReason: null, consecutiveErrors: 0, purchaseClickedAt: null };
  saveSettings(settings);
  saveSession(session);
  purchaseClicked = false;
  debug(t(settings.lang, "running"));
  schedule(isTestHarness() ? 150 : 400);
}

function stop(): void {
  if (isTopWindow() && isStoreHost()) pauseQueue();
  settings = { ...loadSettings(), running: false };
  session = { ...loadSession(), pausedReason: null, purchaseClickedAt: null };
  saveSettings(settings);
  saveSession(session);
  if (timer != null) window.clearTimeout(timer);
  timer = null;
  debug(t(settings.lang, "stopped"));
}

async function copyLog(): Promise<void> {
  const text = loadLog().join("\n");
  try {
    await navigator.clipboard.writeText(text);
    debug(t(loadSettings().lang, "copied"));
  } catch (error) {
    debug(`copy log failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function pickPdccws(cookies: any): string | null {
  if (!Array.isArray(cookies)) return null;
  const hit = cookies.find((c) => c && c.name === "pdccws_p");
  if (hit && typeof hit.value === "string" && hit.value) return hit.value;
  return null;
}

function cookieNames(cookies: any[] | null): string {
  if (!cookies || !cookies.length) return "(none)";
  return cookies
    .slice(0, 40)
    .map((c) => {
      const name = c?.name || "?";
      const http = c?.httpOnly ? "H" : "-";
      return `${name}[${http}]`;
    })
    .join(",");
}

async function gmCookieList(details: Record<string, string>): Promise<any[] | null> {
  const g = globalThis as any;
  // Prefer the classic callback API: it is what working PlayStation cookie scripts use.
  if (g.GM_cookie && typeof g.GM_cookie.list === "function") {
    return await new Promise<any[] | null>((resolve) => {
      try {
        g.GM_cookie.list(details, (cookies: any, err: any) => {
          if (err) {
            debug(`GM_cookie.list error: ${String(err)}`);
            resolve(null);
            return;
          }
          resolve(Array.isArray(cookies) ? cookies : null);
        });
      } catch (error) {
        debug(`GM_cookie.list threw: ${error instanceof Error ? error.message : String(error)}`);
        resolve(null);
      }
    });
  }
  try {
    if (g.GM && g.GM.cookie && typeof g.GM.cookie.list === "function") {
      const cookies = await g.GM.cookie.list(details);
      return Array.isArray(cookies) ? cookies : null;
    }
  } catch (error) {
    debug(`GM.cookie.list failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return null;
}

/** Reads the PSN login cookie pdccws_p. Only Tampermonkey's cookie grant can read it (httpOnly). */
async function readPdccwsToken(): Promise<{ token: string | null; how: string }> {
  const g = globalThis as any;
  const hasGmCookie = Boolean(
    (g.GM_cookie && typeof g.GM_cookie.list === "function") ||
      (g.GM && g.GM.cookie && typeof g.GM.cookie.list === "function"),
  );
  if (!hasGmCookie) {
    debug("token: no GM_cookie API (Tampermonkey Cookie-Zugriff nötig)");
  }

  // Same targets as working PlayStation cookie exporters. pdccws_p lives on www.playstation.com.
  const queries: Record<string, string>[] = [
    { url: "https://www.playstation.com/" },
    { url: "https://playstation.com/" },
    { url: "https://store.playstation.com/" },
    { url: "https://web.np.playstation.com/" },
    { url: "https://io.playstation.com/" },
    { url: "https://ca.account.sony.com/" },
    { url: location.href },
    { domain: "playstation.com" },
    { domain: ".playstation.com" },
    { domain: "www.playstation.com" },
    { domain: "ca.account.sony.com" },
    { name: "pdccws_p", url: "https://www.playstation.com/" },
    { name: "pdccws_p", domain: ".playstation.com" },
    { name: "pdccws_p", domain: "playstation.com" },
    { name: "pdccws_p" },
  ];

  let anyCookies = 0;
  const seenNames = new Set<string>();
  for (const details of queries) {
    const cookies = await gmCookieList(details);
    if (!cookies) continue;
    anyCookies += cookies.length;
    for (const c of cookies) if (c?.name) seenNames.add(String(c.name));
    const token = pickPdccws(cookies);
    if (token) {
      const http = cookies.find((c) => c?.name === "pdccws_p")?.httpOnly;
      return {
        token,
        how: `GM_cookie ${JSON.stringify(details)} len=${token.length} httpOnly=${http === true}`,
      };
    }
  }

  debug(
    `token: GM_cookie scanned ${queries.length} targets, ${anyCookies} cookies, names=${[...seenNames].slice(0, 30).join(",") || "(empty)"}`,
  );

  const match = document.cookie.match(/(?:^|;\s*)pdccws_p=([^;]+)/);
  if (match) {
    try {
      const token = decodeURIComponent(match[1]);
      if (token) return { token, how: `document.cookie len=${token.length}` };
    } catch {
      if (match[1]) return { token: match[1], how: `document.cookie raw len=${match[1].length}` };
    }
  }
  return {
    token: null,
    how: hasGmCookie
      ? anyCookies
        ? "GM_cookie has cookies but no pdccws_p (often httpOnly needs Tampermonkey Beta)"
        : "GM_cookie empty (often httpOnly needs Tampermonkey Beta, or open www.playstation.com signed in)"
      : "no API",
  };
}

function writeClipboard(text: string): boolean {
  const g = globalThis as any;
  if (typeof g.GM_setClipboard === "function") {
    try {
      g.GM_setClipboard(text, "text");
      return true;
    } catch {
      try {
        g.GM_setClipboard(text);
        return true;
      } catch {
        /* fall through */
      }
    }
  }
  if (g.GM && typeof g.GM.setClipboard === "function") {
    try {
      g.GM.setClipboard(text);
      return true;
    } catch {
      /* fall through */
    }
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    if (ok) return true;
  } catch {
    /* fall through */
  }
  return false;
}

/** Copies pdccws_p to the clipboard. The value is never written to the log. */
async function copyToken(): Promise<void> {
  const lang = loadSettings().lang;
  debug("token: reading pdccws_p …");
  const { token, how } = await readPdccwsToken();
  if (token) {
    debug(`token: found (${how})`);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(token);
        debug(t(lang, "tokenCopied"));
        return;
      }
    } catch (error) {
      debug(`clipboard API failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (writeClipboard(token)) {
      debug(t(lang, "tokenCopied"));
      return;
    }
    debug("token copy failed — Zwischenablage blockiert");
    return;
  }

  debug(`${t(lang, "tokenMissing")} (${how})`);
  debug(t(lang, "tokenHttpOnly"));
  const pasted = window.prompt(t(lang, "tokenPastePrompt"), "");
  if (!pasted || !pasted.trim()) return;
  const value = pasted.trim();
  if (writeClipboard(value)) {
    debug(t(lang, "tokenPasteCopied"));
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    debug(t(lang, "tokenPasteCopied"));
  } catch {
    debug("token copy failed — Zwischenablage blockiert");
  }
}

function startSharedWatch(onChange: () => void): void {
  if (sharedWatchStarted) return;
  sharedWatchStarted = true;
  watchSharedState(onChange);
}

function startIframeHeartbeat(): void {
  writeIframeHeartbeat(location.href);
  if (heartbeatTimer != null) return;
  heartbeatTimer = window.setInterval(() => {
    writeIframeHeartbeat(location.href);
  }, 2000);
}

export function boot(): void {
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

  if (isTopWindow() && isStoreHost()) {
    initQueueRunner({
      debug,
      lang: () => loadSettings().lang,
      isRunning: () => loadSettings().running,
      setRunning: (running) => {
        settings = { ...loadSettings(), running };
        saveSettings(settings);
        if (running) {
          session = { ...loadSession(), pausedReason: null };
          saveSession(session);
          schedule(isTestHarness() ? 150 : 400);
        }
        refreshPanel();
      },
      purchases: () => loadSession().purchases,
      maxPurchases: () => loadSettings().maxPurchases,
      pausedReason: () => loadSession().pausedReason,
      refreshPanel,
      testHarness: isTestHarness,
    });
    consumeHandoffFragment();
    window.addEventListener("hashchange", () => {
      consumeHandoffFragment();
      void queueTick();
    });
    window.setInterval(() => {
      void queueTick();
    }, isTestHarness() ? 200 : 1000);
    void queueTick();
  }

  debug(`loaded in ${frame} ${location.href}`);
  debug(`frame role=${frameRole()} auto=${settings.running ? "on" : "off"}`);

  if (isCartIframe() || (!isTopWindow() && isCheckoutHost())) {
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
      onCopyToken: () => {
        void copyToken();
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
      },
      onQueuePause: () => {
        pauseQueue();
        settings = { ...loadSettings(), running: false };
        saveSettings(settings);
        refreshPanel();
      },
      onQueueResume: () => {
        resumeQueue();
      },
      onQueueCancel: () => {
        cancelQueue();
        settings = { ...loadSettings(), running: false };
        saveSettings(settings);
        refreshPanel();
      },
    });
    refreshPanel();
    rememberStoreUrl();
    startSharedWatch(() => {
      settings = loadSettings();
      rememberStoreUrl();
      if (isStoreHost()) processCartErrorSignal();
      refreshPanel();
    });
    window.setInterval(() => {
      rememberStoreUrl();
      if (isStoreHost() && !errorReloading) {
        processCartErrorSignal();
        if (errorReloading) return;
        if (findCartIframe()) {
          sawCartIframe = true;
          markCartOpened();
          if (maybeReloadStuckCart("cart open without progress")) return;
        } else if (sawCartIframe) {
          sawCartIframe = false;
          clearCartOpened();
        }
      }
      refreshPanel();
    }, 1000);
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

  if (isCartIframe() || isErrorIframe()) {
    window.addEventListener("pagehide", () => {
      frameUnloading = true;
      if (!window.top || window.parent) {
        const signal = loadCartError();
        if (signal && signal.id === cartErrorSignalId) {
          // Keep the signal unless the top store already consumed it and started reloading.
          const last = loadLastCartErrorReload();
          if (last != null && last >= frameStartedAt) saveCartError(null);
        }
      }
    });
    window.addEventListener("pageshow", () => {
      frameUnloading = false;
    });
    window.setInterval(() => {
      if (frameUnloading || !loadSettings().running) return;
      if (purchaseRecentlySubmitted()) {
        recoverFromErrorAfterPurchase();
        return;
      }
      stopOnCartError();
    }, isTestHarness() ? 150 : 1000);
  }

  if (settings.running) schedule(isTestHarness() ? 200 : 700);
}
