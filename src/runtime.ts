import { decideFreeCart } from "./core/decision";
import { clampIntervalSec, clampMaxPurchases, nextWaitMs } from "./core/timing";
import {
  cartReady,
  collectCartItemText,
  collectItemPriceTexts,
  collectTotalText,
  detectVisibleBlocker,
  findCartIframe,
  findHeaderCartButton,
  findPurchaseButton,
  isOrderConfirmationPage,
  readHeaderCartCount,
  readOrderNumber,
  readRedirectUrl,
  safeClick,
  storeLocalePath,
  tickConsentCheckboxes,
} from "./dom";
import { t, type Lang } from "./i18n";
import { notifyUser } from "./notify";
import { ensurePanel, renderPanel } from "./panel";
import { CHECKOUT_HOST, STORE_HOST, STORE_LATEST_PATH } from "./selectors";
import {
  loadSession,
  loadSettings,
  pushLog,
  resetSessionIfNewStoreVisit,
  saveSession,
  saveSettings,
  watchSharedState,
  type SessionState,
  type Settings,
} from "./storage";

let settings: Settings = loadSettings();
let session: SessionState = loadSession();
let timer: number | null = null;
let busy = false;
let shadow: ShadowRoot | null = null;
let iframeClicked = false;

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

function log(message: string): void {
  session = pushLog(loadSession(), message);
  saveSession(session);
  refreshPanel();
}

function refreshPanel(): void {
  if (!shadow) return;
  settings = loadSettings();
  session = loadSession();
  renderPanel(shadow, settings, session, currentStatus());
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

function pauseAuto(reason: string): void {
  settings = { ...loadSettings(), running: false };
  session = { ...loadSession(), pausedReason: reason, consecutiveErrors: 0, purchaseClickedAt: null };
  saveSettings(settings);
  saveSession(session);
  log(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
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
    log(`Fehler: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    busy = false;
    schedule();
  }
}

async function runCycle(): Promise<void> {
  settings = loadSettings();
  session = loadSession();
  if (!settings.running) return;

  if (session.purchases >= settings.maxPurchases) {
    pauseAuto(t(settings.lang, "limit"));
    return;
  }

  if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) {
    handleConfirmation();
    return;
  }

  if (isCartIframe()) {
    await handleCartIframe();
    return;
  }

  if (isTopWindow() && isStoreHost()) {
    handleStoreTop();
  }
}

function handleStoreTop(): void {
  if (loadSession().purchaseClickedAt) {
    const blocker = detectVisibleBlocker();
    if (blocker) {
      pauseAuto(t(settings.lang, blocker));
      return;
    }
  }

  if (findCartIframe()) return;

  const count = readHeaderCartCount();
  if (count == null) {
    session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
    saveSession(session);
    log("Warenkorb-Schaltfläche nicht gefunden");
    return;
  }
  if (count <= 0) {
    log(t(settings.lang, "empty"));
    return;
  }

  const button = findHeaderCartButton();
  if (button && safeClick(button)) {
    log(`Warenkorb geöffnet (${count})`);
    return;
  }
  session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
  saveSession(session);
  log("Warenkorb konnte nicht geöffnet werden");
}

async function handleCartIframe(): Promise<void> {
  if (session.purchaseClickedAt && Date.now() - session.purchaseClickedAt < 20000) {
    const blocker = detectVisibleBlocker();
    if (blocker) {
      pauseAuto(t(settings.lang, blocker));
    }
    return;
  }

  if (!cartReady()) {
    log("Warenkorb im iframe noch nicht lesbar");
    return;
  }

  const itemPriceTexts = collectItemPriceTexts();
  const totalText = collectTotalText();
  session = { ...loadSession(), lastTotal: totalText };
  saveSession(session);

  const snapshot = {
    empty: false,
    totalText,
    itemPriceTexts,
    cartText: collectCartItemText(),
  };
  const decision = decideFreeCart(snapshot);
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
  if (again.action !== "checkout") {
    pauseAuto(again.reason);
    return;
  }

  log(`${t(settings.lang, "freeOk")} (${totalText})`);
  tickConsentCheckboxes();

  // React enables the purchase button only after the consent click.
  await wait(isTestHarness() ? 50 : 250);

  const recheck = decideFreeCart({
    empty: false,
    totalText: collectTotalText(),
    itemPriceTexts: collectItemPriceTexts(),
    cartText: collectCartItemText(),
  });
  if (recheck.action !== "checkout") {
    pauseAuto(recheck.reason);
    return;
  }

  const button = findPurchaseButton();
  if (!button) {
    log("Kaufschaltfläche noch nicht bereit");
    return;
  }
  if (iframeClicked) return;

  iframeClicked = true;
  session = { ...loadSession(), purchaseClickedAt: Date.now(), consecutiveErrors: 0 };
  saveSession(session);
  if (!safeClick(button)) {
    iframeClicked = false;
    pauseAuto("Kaufschaltfläche ist gesperrt");
    return;
  }
  log("Bestellen und bezahlen geklickt");

  await wait(isTestHarness() ? 200 : 1500);
  const blocker = detectVisibleBlocker();
  if (blocker) pauseAuto(t(settings.lang, blocker));
}

function handleConfirmation(): void {
  const orderNumber = readOrderNumber() || location.pathname.split("/").pop() || "";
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
    log(`Gratis-Checkout abgeschlossen (${session.purchases}), Bestellung ${orderNumber}`);
  }

  const target =
    readRedirectUrl() ||
    `https://store.playstation.com/${storeLocalePath()}${STORE_LATEST_PATH}`;
  const delay = isTestHarness() ? 1600 : 2500;
  window.setTimeout(() => {
    if (!loadSettings().running) return;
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
  iframeClicked = false;
  log(t(settings.lang, "running"));
  schedule(isTestHarness() ? 150 : 400);
}

function stop(): void {
  settings = { ...loadSettings(), running: false };
  session = { ...loadSession(), pausedReason: null, purchaseClickedAt: null };
  saveSettings(settings);
  saveSession(session);
  if (timer != null) window.clearTimeout(timer);
  timer = null;
  log(t(settings.lang, "stopped"));
}

export function boot(): void {
  if (!document.documentElement) {
    document.addEventListener("DOMContentLoaded", () => boot(), { once: true });
    return;
  }

  settings = loadSettings();

  if (isTopWindow() && isStoreHost()) {
    session = resetSessionIfNewStoreVisit();
  } else {
    session = loadSession();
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
    watchSharedState(() => refreshPanel());
  }

  if (settings.running) schedule(isTestHarness() ? 200 : 700);
}
