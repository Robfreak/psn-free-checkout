import { describeButtons, describeTotalArea } from "./dom";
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
  clearCartOpened,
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

function frameRole(): string {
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
  renderPanel(shadow, settings, session, currentStatus(), iframeStatusText(), iframeMissing());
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

function handleStoreTop(): void {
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
    if (state === "missing") debug(t(settings.lang, "iframeMissing"));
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

  const ready = await pollUntil("cart tiles and total", cartWaitMs(), () => cartReady());
  if (!ready) {
    debug(
      `cart not ready: tiles=${cartTiles().length} prices=${collectItemPriceTexts().length} total=${collectTotalText() ?? "null"}`,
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
    cartText: collectCartItemText(),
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
    pauseAuto("Kaufschaltfläche ist gesperrt");
    return;
  }
  debug("purchase click done");
  await waitForConfirmationOrBlocker();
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
  settings = { ...loadSettings(), running: true };
  session = { ...loadSession(), pausedReason: null, consecutiveErrors: 0, purchaseClickedAt: null };
  saveSettings(settings);
  saveSession(session);
  purchaseClicked = false;
  debug(t(settings.lang, "running"));
  schedule(isTestHarness() ? 150 : 400);
}

function stop(): void {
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

  if (settings.running) schedule(isTestHarness() ? 200 : 700);
}
