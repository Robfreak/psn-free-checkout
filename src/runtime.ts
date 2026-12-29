import { decideFreeCart } from "./core/decision";
import { clampIntervalSec, clampMaxPurchases, nextWaitMs } from "./core/timing";
import {
  collectItemPriceTexts,
  collectTotalText,
  detectBlocker,
  detectEmptyCart,
  detectThankYou,
  findCartOpener,
  findConfirmButton,
  findContinueCheckoutButton,
  pageText,
  safeClick,
  tickRequiredLegalCheckbox,
} from "./dom";
import { t, type Lang } from "./i18n";
import { notifyUser } from "./notify";
import { ensurePanel, renderPanel } from "./panel";
import { CHECKOUT_CART_URL, CHECKOUT_HOST, STORE_HOST } from "./selectors";
import {
  loadSession,
  loadSettings,
  pushLog,
  saveSession,
  saveSettings,
  type SessionState,
  type Settings,
} from "./storage";

const PANEL_HOST = "psn-free-checkout-host";

let settings: Settings = loadSettings();
let session: SessionState = loadSession();
let timer: number | null = null;
let busy = false;
let shadow: ShadowRoot | null = null;

function isTopWindow(): boolean {
  try {
    return window.top === window;
  } catch {
    return true;
  }
}

function isLocalMock(): boolean {
  return location.hostname === "localhost" || location.hostname === "127.0.0.1";
}

function isCheckoutHost(): boolean {
  return location.hostname === CHECKOUT_HOST || isLocalMock();
}

function isStoreHost(): boolean {
  return location.hostname === STORE_HOST || isLocalMock();
}

function log(message: string): void {
  session = pushLog(session, message);
  saveSession(session);
  refreshPanel();
}

function refreshPanel(): void {
  if (!shadow) return;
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
    .replace(/^line item (\d+) is not free /, "Artikel $1 ist nicht kostenlos ")
    .replace(/^total is zero and every line item is free$/, "Summe ist null und jeder Artikel ist kostenlos");
}

function currentStatus(): string {
  const lang = settings.lang;
  if (session.pausedReason) return `${t(lang, "paused")}: ${localizeReason(session.pausedReason, lang)}`;
  if (!settings.running) return t(lang, "idle");
  return t(lang, "running");
}

function pauseAuto(reason: string, notify = true): void {
  settings = { ...settings, running: false };
  session = { ...session, pausedReason: reason, consecutiveErrors: 0 };
  saveSettings(settings);
  saveSession(session);
  log(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
  if (notify) notifyUser(t(settings.lang, "title"), reason, settings.notifications);
  refreshPanel();
}

function schedule(delayMs?: number): void {
  if (timer != null) window.clearTimeout(timer);
  if (!settings.running) return;
  const wait =
    delayMs ??
    (isLocalMock()
      ? 400
      : nextWaitMs(settings.intervalSec, session.consecutiveErrors));
  timer = window.setTimeout(() => {
    void tick();
  }, wait);
}

async function tick(): Promise<void> {
  if (!settings.running || busy) {
    schedule();
    return;
  }
  busy = true;
  try {
    await runCycle();
  } catch (error) {
    session = { ...session, consecutiveErrors: session.consecutiveErrors + 1 };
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

  if (detectThankYou()) {
    if (session.awaitingThankYou) {
      session = {
        ...session,
        purchases: session.purchases + 1,
        awaitingThankYou: false,
        consecutiveErrors: 0,
      };
      saveSession(session);
      log(`Gratis-Checkout abgeschlossen (${session.purchases})`);
    }
    if (isCheckoutHost() && !isLocalMock()) {
      location.assign(CHECKOUT_CART_URL);
    }
    return;
  }

  const blocker = detectBlocker();
  if (blocker === "password") {
    pauseAuto(t(settings.lang, "password"));
    return;
  }
  if (blocker === "captcha") {
    pauseAuto(t(settings.lang, "captcha"));
    return;
  }
  if (blocker === "payment") {
    pauseAuto(t(settings.lang, "payment"));
    return;
  }

  if (isStoreHost() && !isCheckoutCartPage()) {
    if (detectEmptyCart()) {
      log(t(settings.lang, "empty"));
      return;
    }
    const opener = findCartOpener();
    if (opener && safeClick(opener)) {
      log("Warenkorb geöffnet");
      return;
    }
    if (!isLocalMock()) {
      log("Navigiere zum Warenkorb");
      location.assign(CHECKOUT_CART_URL);
    }
    return;
  }

  if (!isCheckoutCartPage() && !isLocalMock()) return;

  if (detectEmptyCart()) {
    session = { ...session, consecutiveErrors: 0 };
    saveSession(session);
    log(t(settings.lang, "empty"));
    refreshPanel();
    return;
  }

  const itemPriceTexts = collectItemPriceTexts();
  const totalText = collectTotalText();
  if (totalText) {
    session = { ...session, lastTotal: totalText };
    saveSession(session);
  }

  // Cart chrome may still be loading.
  if (!itemPriceTexts.length && !totalText) {
    session = { ...session, consecutiveErrors: session.consecutiveErrors + 1 };
    saveSession(session);
    log("Warenkorb noch nicht lesbar");
    return;
  }

  const decision = decideFreeCart({
    empty: false,
    totalText,
    itemPriceTexts,
    cartText: pageText(),
  });

  if (decision.action === "skip") {
    log(t(settings.lang, "empty"));
    return;
  }

  if (decision.action !== "checkout") {
    pauseAuto(decision.reason);
    return;
  }

  log(`${t(settings.lang, "freeOk")} (${totalText})`);

  // Re-check immediately before any confirming click.
  const again = decideFreeCart({
    empty: detectEmptyCart(),
    totalText: collectTotalText(),
    itemPriceTexts: collectItemPriceTexts(),
    cartText: pageText(),
  });
  if (again.action !== "checkout") {
    pauseAuto(again.reason || "Warenkorb hat sich vor dem Kauf geändert");
    return;
  }

  tickRequiredLegalCheckbox();

  const confirm = findConfirmButton();
  if (confirm) {
    session = { ...session, awaitingThankYou: true, consecutiveErrors: 0 };
    saveSession(session);
    if (!safeClick(confirm)) {
      pauseAuto("Bestätigungsschaltfläche ist gesperrt");
      return;
    }
    log("Bestätigung geklickt");
    return;
  }

  const cont = findContinueCheckoutButton();
  if (cont && safeClick(cont)) {
    log("Weiter zur Kasse geklickt");
    return;
  }

  session = { ...session, consecutiveErrors: session.consecutiveErrors + 1 };
  saveSession(session);
  log("Keine Checkout-Schaltfläche gefunden");
}

function isCheckoutCartPage(): boolean {
  if (isLocalMock()) return true;
  if (location.hostname !== CHECKOUT_HOST) return false;
  const path = location.pathname.toLowerCase();
  return path === "/" || path.includes("/cart") || path.includes("buynow");
}

function start(): void {
  settings = { ...settings, running: true };
  session = { ...session, pausedReason: null, consecutiveErrors: 0 };
  saveSettings(settings);
  saveSession(session);
  log(t(settings.lang, "running"));
  schedule(isLocalMock() ? 200 : 500);
}

function stop(): void {
  settings = { ...settings, running: false };
  session = { ...session, pausedReason: null };
  saveSettings(settings);
  saveSession(session);
  if (timer != null) window.clearTimeout(timer);
  timer = null;
  log(t(settings.lang, "stopped"));
}

export function boot(): void {
  if (document.getElementById(PANEL_HOST) && isTopWindow()) {
    /* already mounted */
  }

  settings = loadSettings();
  session = loadSession();

  if (isTopWindow()) {
    shadow = ensurePanel({
      onStart: start,
      onStop: stop,
      onLang: () => {
        settings = { ...settings, lang: settings.lang === "de" ? "en" : "de" };
        saveSettings(settings);
        refreshPanel();
      },
      onInterval: (value) => {
        settings = { ...settings, intervalSec: clampIntervalSec(value) };
        saveSettings(settings);
        refreshPanel();
      },
      onMaxPurchases: (value) => {
        settings = { ...settings, maxPurchases: clampMaxPurchases(value) };
        saveSettings(settings);
        refreshPanel();
      },
    });
    refreshPanel();
  }

  // Auto mode stays off until the user presses Start. A previous Start is
  // restored so checkout navigation can continue in the same browser session.
  if (settings.running) {
    schedule(isLocalMock() ? 250 : 800);
  }
}
