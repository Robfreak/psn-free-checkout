// ==UserScript==
// @name         PSN Free Checkout
// @name:de      PSN Gratis-Checkout
// @namespace    https://github.com/Robfreak/psn-free-checkout
// @version      1.5.1
// @description  Completes PlayStation Store checkout only when the cart total and every line item are free.
// @description:de Schließt den PlayStation-Store-Checkout nur ab, wenn Summe und jeder Artikel kostenlos sind.
// @author       Robfreak
// @match        https://store.playstation.com/*
// @match        https://psfree.consolecheat.com/*
// @match        https://checkout.playstation.com/*
// @match        https://*.playstation.com/*
// @match        https://playstation.com/*
// @match        https://www.playstation.com/*
// @match        https://ca.account.sony.com/*
// @match        https://*.sony.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_notification
// @grant        GM_addValueChangeListener
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.notification
// @grant        GM_cookie
// @grant        GM.cookie
// @grant        GM_setClipboard
// @run-at       document-start
// @connect      none
// @downloadURL  https://raw.githubusercontent.com/Robfreak/psn-free-checkout/main/psn-free-checkout.user.js
// @updateURL    https://raw.githubusercontent.com/Robfreak/psn-free-checkout/main/psn-free-checkout.user.js
// ==/UserScript==
"use strict";
(() => {
  // src/core/timing.ts
  var MIN_INTERVAL_SEC = 15;
  var DEFAULT_INTERVAL_SEC = 20;
  var MAX_INTERVAL_SEC = 300;
  var DEFAULT_MAX_PURCHASES = 1500;
  var BACKOFF_CAP_MS = 5 * 60 * 1e3;
  function clampIntervalSec(value) {
    if (!Number.isFinite(value)) return DEFAULT_INTERVAL_SEC;
    return Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, Math.round(value)));
  }
  function clampMaxPurchases(value) {
    if (!Number.isFinite(value)) return DEFAULT_MAX_PURCHASES;
    return Math.min(1500, Math.max(1, Math.round(value)));
  }
  function jitteredDelayMs(intervalSec, rng = Math.random) {
    const base = clampIntervalSec(intervalSec);
    const minSec = Math.max(MIN_INTERVAL_SEC, base - 3);
    const maxSec = base + 5;
    const unit = Math.min(1, Math.max(0, rng()));
    const seconds = minSec + unit * (maxSec - minSec);
    return Math.round(seconds * 1e3);
  }
  function backoffDelayMs(baseMs, consecutiveErrors, capMs = BACKOFF_CAP_MS) {
    const base = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : MIN_INTERVAL_SEC * 1e3;
    const errors = Number.isFinite(consecutiveErrors) ? Math.max(0, Math.floor(consecutiveErrors)) : 0;
    if (errors === 0) return Math.round(base);
    const factor = Math.pow(2, Math.min(errors, 8));
    return Math.min(capMs, Math.round(base * factor));
  }
  function nextWaitMs(intervalSec, consecutiveErrors, rng = Math.random) {
    const jittered = jitteredDelayMs(intervalSec, rng);
    if (consecutiveErrors <= 0) return jittered;
    return backoffDelayMs(jittered, consecutiveErrors);
  }

  // src/core/cart-error.ts
  var ERROR_RELOAD_KEY = "psn-free-checkout-error-reload";
  var ERROR_RELOAD_COOLDOWN_MS = 15e3;
  var CART_ERROR_PHRASES = [
    // de
    "etwas ist schiefgelaufen",
    "etwas ist schief gelaufen",
    "etwas ging schief",
    "ein fehler ist aufgetreten",
    "ein fehler aufgetreten",
    "ein unerwarteter fehler aufgetreten",
    "ein unerwarteter fehler ist aufgetreten",
    "fehler ist aufgetreten",
    "es gab ein problem",
    // en
    "something went wrong",
    "something has gone wrong",
    "an error occurred",
    "an error has occurred",
    "an unexpected error occurred",
    "an unexpected error has occurred",
    "an error was encountered",
    "there was an error",
    "there was a problem",
    "we encountered an error",
    "we're having trouble",
    "couldn't load your cart",
    // fr
    "un probl\xE8me est survenu",
    "une erreur s'est produite",
    "une erreur est survenue",
    "un probl\xE8me s'est produit",
    "quelque chose s'est mal pass\xE9",
    "une erreur inattendue s'est produite",
    // es
    "algo sali\xF3 mal",
    "algo ha salido mal",
    "se ha producido un error",
    "se produjo un error",
    "ha ocurrido un error",
    "ocurri\xF3 un error",
    "se ha producido un problema",
    "ocurri\xF3 un problema",
    // it
    "si \xE8 verificato un errore",
    "qualcosa \xE8 andato storto",
    "qualcosa \xE8 andata storta",
    "si \xE8 verificato un problema",
    "\xE8 avvenuto un errore",
    // pt
    "algo deu errado",
    "ocorreu um erro",
    "algo correu mal",
    "ocorreu um problema",
    "aconteceu um erro",
    "algo n\xE3o correu bem",
    // nl
    "er is iets misgegaan",
    "er ging iets mis",
    "er is een fout opgetreden",
    "er is een probleem opgetreden",
    // pl
    "co\u015B posz\u0142o nie tak",
    "wyst\u0105pi\u0142 b\u0142\u0105d",
    "wyst\u0105pi\u0142 problem",
    "wyst\u0105pi\u0142 nieoczekiwany b\u0142\u0105d",
    // ru / uk
    "\u0447\u0442\u043E-\u0442\u043E \u043F\u043E\u0448\u043B\u043E \u043D\u0435 \u0442\u0430\u043A",
    "\u043F\u0440\u043E\u0438\u0437\u043E\u0448\u043B\u0430 \u043E\u0448\u0438\u0431\u043A\u0430",
    "\u0432\u043E\u0437\u043D\u0438\u043A\u043B\u0430 \u043E\u0448\u0438\u0431\u043A\u0430",
    "\u043F\u0440\u043E\u0438\u0437\u043E\u0448\u043B\u0430 \u043D\u0435\u043F\u0440\u0435\u0434\u0432\u0438\u0434\u0435\u043D\u043D\u0430\u044F \u043E\u0448\u0438\u0431\u043A\u0430",
    "\u0432\u043E\u0437\u043D\u0438\u043A\u043B\u0430 \u043F\u0440\u043E\u0431\u043B\u0435\u043C\u0430",
    "\u0449\u043E\u0441\u044C \u043F\u0456\u0448\u043B\u043E \u043D\u0435 \u0442\u0430\u043A",
    "\u0441\u0442\u0430\u043B\u0430\u0441\u044F \u043F\u043E\u043C\u0438\u043B\u043A\u0430",
    "\u0432\u0438\u043D\u0438\u043A\u043B\u0430 \u043F\u043E\u043C\u0438\u043B\u043A\u0430",
    // ja
    "\u554F\u984C\u304C\u767A\u751F\u3057\u307E\u3057\u305F",
    "\u30A8\u30E9\u30FC\u304C\u767A\u751F\u3057\u307E\u3057\u305F",
    "\u554F\u984C\u304C\u751F\u3058\u307E\u3057\u305F",
    "\u30A8\u30E9\u30FC\u304C\u8D77\u3053\u308A\u307E\u3057\u305F",
    // zh
    "\u51FA\u4E86\u70B9\u95EE\u9898",
    "\u51FA\u4E86\u9EDE\u554F\u984C",
    "\u51FA\u4E86\u95EE\u9898",
    "\u51FA\u4E86\u554F\u984C",
    "\u51FA\u9519\u4E86",
    "\u51FA\u932F\u4E86",
    "\u53D1\u751F\u9519\u8BEF",
    "\u767C\u751F\u932F\u8AA4",
    "\u53D1\u751F\u4E86\u9519\u8BEF",
    "\u767C\u751F\u4E86\u932F\u8AA4",
    "\u51FA\u73B0\u9519\u8BEF",
    "\u51FA\u73FE\u932F\u8AA4",
    "\u51FA\u73B0\u95EE\u9898",
    "\u51FA\u73FE\u554F\u984C",
    "\u51FA\u73B0\u4E86\u95EE\u9898",
    "\u51FA\u73FE\u4E86\u554F\u984C",
    "\u51FA\u73B0\u4E86\u9519\u8BEF",
    "\u51FA\u73FE\u4E86\u932F\u8AA4",
    "\u53D1\u751F\u4E86\u4E00\u4E2A\u9519\u8BEF",
    "\u767C\u751F\u4E86\u4E00\u500B\u932F\u8AA4",
    "\u53D1\u751F\u95EE\u9898",
    "\u767C\u751F\u554F\u984C",
    // ko
    "\uBB38\uC81C\uAC00 \uBC1C\uC0DD\uD588\uC2B5\uB2C8\uB2E4",
    "\uC624\uB958\uAC00 \uBC1C\uC0DD\uD588\uC2B5\uB2C8\uB2E4",
    "\uBB38\uC81C\uAC00 \uBC1C\uC0DD\uD558\uC600\uC2B5\uB2C8\uB2E4",
    "\uC624\uB958\uAC00 \uBC1C\uC0DD\uD558\uC600\uC2B5\uB2C8\uB2E4",
    "\uBB38\uC81C\uAC00 \uBC1C\uC0DD",
    "\uC624\uB958\uAC00 \uBC1C\uC0DD",
    // tr
    "bir \u015Feyler ters gitti",
    "bir hata olu\u015Ftu",
    "bir sorun olu\u015Ftu",
    "bir hata meydana geldi",
    // cs / sk / hu
    "n\u011Bco se pokazilo",
    "do\u0161lo k chyb\u011B",
    "vyskytla se chyba",
    "nie\u010Do sa pokazilo",
    "vyskytla sa chyba",
    "do\u0161lo k chybe",
    "valami hiba t\xF6rt\xE9nt",
    "valami elromlott",
    "hiba t\xF6rt\xE9nt",
    "probl\xE9ma mer\xFClt fel",
    // nordic
    "n\xE5got gick fel",
    "n\xE5got har g\xE5tt fel",
    "ett fel uppstod",
    "ett fel har uppst\xE5tt",
    "noget gik galt",
    "der opstod en fejl",
    "der er opst\xE5et en fejl",
    "noe gikk galt",
    "det oppstod en feil",
    "en feil oppstod",
    "jokin meni pieleen",
    "tapahtui virhe",
    "virhe tapahtui",
    // el / ar / he / th / vi
    "\u03BA\u03AC\u03C4\u03B9 \u03C0\u03AE\u03B3\u03B5 \u03C3\u03C4\u03C1\u03B1\u03B2\u03AC",
    "\u03C0\u03B1\u03C1\u03BF\u03C5\u03C3\u03B9\u03AC\u03C3\u03C4\u03B7\u03BA\u03B5 \u03C3\u03C6\u03AC\u03BB\u03BC\u03B1",
    "\u03C0\u03C1\u03BF\u03AD\u03BA\u03C5\u03C8\u03B5 \u03C3\u03C6\u03AC\u03BB\u03BC\u03B1",
    "\u03C0\u03B1\u03C1\u03BF\u03C5\u03C3\u03B9\u03AC\u03C3\u03C4\u03B7\u03BA\u03B5 \u03BA\u03AC\u03C0\u03BF\u03B9\u03BF \u03C3\u03C6\u03AC\u03BB\u03BC\u03B1",
    "\u03C0\u03B1\u03C1\u03BF\u03C5\u03C3\u03B9\u03AC\u03C3\u03C4\u03B7\u03BA\u03B5 \u03C0\u03C1\u03CC\u03B2\u03BB\u03B7\u03BC\u03B1",
    "\u062D\u062F\u062B \u062E\u0637\u0623",
    "\u062D\u062F\u062B\u062A \u0645\u0634\u0643\u0644\u0629",
    "\u062D\u062F\u062B \u0645\u0634\u0643\u0644\u0629",
    "\u062D\u062F\u062B \u062E\u0637\u0623 \u0645\u0627",
    "\u0648\u0627\u062C\u0647\u0646\u0627 \u0645\u0634\u0643\u0644\u0629",
    "\u062D\u062F\u062B\u062A \u0645\u0634\u0643\u0644\u0629 \u0645\u0627",
    "\u05DE\u05E9\u05D4\u05D5 \u05D4\u05E9\u05EA\u05D1\u05E9",
    "\u05D0\u05D9\u05E8\u05E2\u05D4 \u05E9\u05D2\u05D9\u05D0\u05D4",
    "\u05D4\u05EA\u05E8\u05D7\u05E9\u05D4 \u05E9\u05D2\u05D9\u05D0\u05D4",
    "\u0E40\u0E01\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14",
    "\u0E21\u0E35\u0E1A\u0E32\u0E07\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E1C\u0E34\u0E14\u0E1E\u0E25\u0E32\u0E14",
    "\u0E40\u0E01\u0E34\u0E14\u0E1B\u0E31\u0E0D\u0E2B\u0E32",
    "\u0111\xE3 x\u1EA3y ra l\u1ED7i",
    "c\xF3 l\u1ED7i x\u1EA3y ra",
    "\u0111\xE3 c\xF3 l\u1ED7i x\u1EA3y ra",
    // other
    "ceva nu a func\u021Bionat",
    "a ap\u0103rut o eroare",
    "s-a produs o eroare",
    "ceva a mers gre\u0219it",
    "terjadi kesalahan",
    "ada yang salah",
    "terjadi masalah",
    "\u043D\u0435\u0449\u043E \u0441\u0435 \u043E\u0431\u044A\u0440\u043A\u0430",
    "\u0432\u044A\u0437\u043D\u0438\u043A\u043D\u0430 \u0433\u0440\u0435\u0448\u043A\u0430",
    "ne\u0161to je po\u0161lo po zlu",
    "do\u0161lo je do pogre\u0161ke"
  ];
  function normalizeErrorText(text) {
    return text.normalize("NFKC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").replace(/[’‘ʼ]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
  }
  var NORMALIZED = CART_ERROR_PHRASES.map(normalizeErrorText);
  function matchCartErrorText(text) {
    if (!text) return null;
    const normalized = normalizeErrorText(text);
    return NORMALIZED.find((phrase) => normalized.includes(phrase)) ?? null;
  }
  function isCartErrorIdentifier(id) {
    if (!id) return false;
    const split = id.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    if (!split.replace(/terror/g, "").includes("error")) return false;
    if (/(coupon|voucher|promo|redeem|wallet|no-error|noerror|without-error)/.test(split)) return false;
    return true;
  }
  function isCheckoutErrorPath(pathname) {
    return /(?:^|\/)(?:error|errors|error-page)(?:\/|$|\.html?$)/i.test(pathname);
  }
  function parseCartErrorSignal(value) {
    if (!value || typeof value !== "object") return null;
    const v = value;
    if (v.action !== "cart error -> reload" || typeof v.id !== "string" || typeof v.at !== "number" || !Number.isFinite(v.at) || typeof v.text !== "string") return null;
    return {
      id: v.id,
      at: v.at,
      action: v.action,
      text: v.text,
      sessionId: typeof v.sessionId === "string" ? v.sessionId : "",
      ...typeof v.frameStartedAt === "number" ? { frameStartedAt: v.frameStartedAt } : {}
    };
  }
  function errorReloadWaitMs(last, now) {
    if (last == null || !Number.isFinite(last) || last <= 0) return 0;
    const age = now - last;
    if (age >= ERROR_RELOAD_COOLDOWN_MS) return 0;
    return Math.min(ERROR_RELOAD_COOLDOWN_MS, ERROR_RELOAD_COOLDOWN_MS - age);
  }
  function isStoreCartPath(pathname) {
    return /^(?:\/[a-z]{2}-[a-z]{2})?\/(?:pages\/)?cart\/?$/i.test(pathname);
  }

  // src/storage.ts
  var STORAGE_KEY = "psn-free-checkout-v1";
  var RUNTIME_KEY = "psn-free-checkout-runtime-v1";
  var LOG_KEY = "psn-free-checkout-log-v1";
  var HEARTBEAT_KEY = "psn-free-checkout-iframe-heartbeat-v1";
  var CART_ERROR_KEY = "psn-free-checkout-cart-error-v1";
  var CART_ERROR_RELOAD_KEY = "psn-free-checkout-cart-error-reload-v1";
  var CART_OPENED_KEY = "psn-free-checkout-cart-opened-v1";
  var SESSION_MARK = "psn-free-checkout-session-mark";
  var LOG_LIMIT = 250;
  var QUEUE_KEY = "psn-free-checkout-psfree-queue-v1";
  var QUEUE_CHUNKS_KEY = "psn-free-checkout-psfree-chunks-v1";
  var HANDOFF_CAPTURE_KEY = "psn-free-checkout-psfree-handoff-v1";
  function emptySession(sessionId = "") {
    return {
      sessionId,
      purchases: 0,
      pausedReason: null,
      lastTotal: null,
      lastOrderNumber: null,
      countedOrders: [],
      log: [],
      consecutiveErrors: 0,
      purchaseClickedAt: null
    };
  }
  function readLocal(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  function writeLocal(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
    }
  }
  function readShared(key, fallback) {
    try {
      if (typeof GM_getValue === "function") {
        const value = GM_getValue(key, fallback);
        return value == null ? fallback : value;
      }
    } catch {
    }
    return readLocal(key, fallback);
  }
  function writeShared(key, value) {
    try {
      if (typeof GM_setValue === "function") GM_setValue(key, value);
    } catch {
    }
    writeLocal(key, value);
  }
  function loadSettings() {
    return normalizeSettings(readShared(STORAGE_KEY, {}));
  }
  function saveSettings(settings2) {
    writeShared(STORAGE_KEY, normalizeSettings(settings2));
  }
  function normalizeSettings(input) {
    const src = input ?? {};
    return {
      lang: src.lang === "en" ? "en" : "de",
      intervalSec: clampIntervalSec(Number(src.intervalSec ?? DEFAULT_INTERVAL_SEC)),
      maxPurchases: clampMaxPurchases(
        Number(
          // Old default was 50; bump saved installs to the new default of 1500.
          Number(src.maxPurchases) === 50 ? DEFAULT_MAX_PURCHASES : src.maxPurchases ?? DEFAULT_MAX_PURCHASES
        )
      ),
      running: src.running === true,
      notifications: src.notifications !== false
    };
  }
  function loadSession() {
    const stored = readShared(RUNTIME_KEY, emptySession());
    return {
      ...emptySession(stored.sessionId || ""),
      ...stored,
      purchases: Number(stored.purchases) || 0,
      countedOrders: Array.isArray(stored.countedOrders) ? stored.countedOrders : [],
      log: loadLog(),
      consecutiveErrors: Number(stored.consecutiveErrors) || 0,
      purchaseClickedAt: stored.purchaseClickedAt ?? null
    };
  }
  function saveSession(session2) {
    const { log: _log, ...rest } = session2;
    writeShared(RUNTIME_KEY, rest);
  }
  function loadLog() {
    const stored = readShared(LOG_KEY, []);
    return Array.isArray(stored) ? stored.filter((line) => typeof line === "string").slice(-LOG_LIMIT) : [];
  }
  function appendLog(message) {
    const stamp = (/* @__PURE__ */ new Date()).toLocaleTimeString();
    const entry = `${stamp} ${message}`;
    for (let attempt = 0; attempt < 4; attempt++) {
      const next = [...loadLog(), entry].slice(-LOG_LIMIT);
      writeShared(LOG_KEY, next);
      const verify = loadLog();
      if (verify.includes(entry)) return verify;
    }
    return loadLog();
  }
  function clearLog() {
    writeShared(LOG_KEY, []);
  }
  function pushLog(session2, message) {
    return { ...session2, log: appendLog(message) };
  }
  function writeIframeHeartbeat(href) {
    writeShared(HEARTBEAT_KEY, { at: Date.now(), href });
  }
  function loadIframeHeartbeat() {
    const stored = readShared(HEARTBEAT_KEY, null);
    if (!stored || typeof stored.at !== "number") return null;
    return { at: stored.at, href: typeof stored.href === "string" ? stored.href : "" };
  }
  function loadCartError() {
    return parseCartErrorSignal(readShared(CART_ERROR_KEY, null));
  }
  function saveCartError(signal) {
    writeShared(CART_ERROR_KEY, signal);
  }
  function loadLastCartErrorReload() {
    const value = readShared(CART_ERROR_RELOAD_KEY, null);
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  function saveLastCartErrorReload(at) {
    writeShared(CART_ERROR_RELOAD_KEY, at);
  }
  function markCartOpened(at = Date.now()) {
    const current = loadCartOpenedAt();
    if (current != null) return current;
    writeShared(CART_OPENED_KEY, at);
    return at;
  }
  function loadCartOpenedAt() {
    const stored = readShared(CART_OPENED_KEY, null);
    return typeof stored === "number" ? stored : null;
  }
  function clearCartOpened() {
    writeShared(CART_OPENED_KEY, null);
  }
  function resetSessionIfNewStoreVisit() {
    let mark = "";
    try {
      mark = sessionStorage.getItem(SESSION_MARK) || "";
    } catch {
      mark = "";
    }
    const current = loadSession();
    if (mark && current.sessionId === mark) return current;
    const sessionId = mark || `${Date.now()}`;
    try {
      sessionStorage.setItem(SESSION_MARK, sessionId);
    } catch {
    }
    const fresh = emptySession(sessionId);
    saveSession(fresh);
    clearLog();
    clearCartOpened();
    return fresh;
  }
  function watchSharedState(onChange) {
    try {
      if (typeof GM_addValueChangeListener === "function") {
        for (const key of [RUNTIME_KEY, STORAGE_KEY, LOG_KEY, HEARTBEAT_KEY, CART_OPENED_KEY, CART_ERROR_KEY]) {
          GM_addValueChangeListener(key, () => onChange());
        }
      }
    } catch {
    }
    window.setInterval(onChange, 1e3);
  }
  function loadQueueRaw() {
    return readShared(QUEUE_KEY, null);
  }
  function saveQueueRaw(value) {
    writeShared(QUEUE_KEY, value);
  }
  function loadQueueChunksRaw() {
    return readShared(QUEUE_CHUNKS_KEY, null);
  }
  function saveQueueChunksRaw(value) {
    writeShared(QUEUE_CHUNKS_KEY, value);
  }
  function loadHandoffCaptureRaw() {
    return readShared(HANDOFF_CAPTURE_KEY, null);
  }
  function saveHandoffCaptureRaw(value) {
    writeShared(HANDOFF_CAPTURE_KEY, value);
  }

  // src/handoff-early.ts
  var HANDOFF_EVENT = "cc-psfree-handoff";
  var HANDOFF_ATTR = "data-cc-psfree";
  var PSFREE_HOSTS = /* @__PURE__ */ new Set(["psfree.consolecheat.com"]);
  function looksLikeHandoff(value) {
    return value.includes("cc-psfree=");
  }
  function captureHandoffEarly() {
    try {
      const host2 = location.hostname;
      if (PSFREE_HOSTS.has(host2)) {
        installPsfreeCapture();
        return;
      }
      if (host2 !== "store.playstation.com") return;
      const hash = location.hash || "";
      const search = location.search || "";
      if (looksLikeHandoff(hash)) {
        saveHandoffCaptureRaw({
          hash,
          search,
          href: location.href,
          at: Date.now(),
          source: "fragment"
        });
        return;
      }
      const params = new URLSearchParams(search);
      const query = params.get("cc-psfree");
      if (query) {
        saveHandoffCaptureRaw({
          hash: `#cc-psfree=${query}`,
          search,
          href: location.href,
          at: Date.now(),
          source: "query"
        });
      }
    } catch {
    }
  }
  function installPsfreeCapture() {
    const save = (payload, source) => {
      if (!payload || typeof payload !== "string") return;
      saveHandoffCaptureRaw({
        hash: "",
        search: "",
        href: location.href,
        at: Date.now(),
        source,
        payload
      });
    };
    const readAttr = () => {
      const value = document.documentElement?.getAttribute(HANDOFF_ATTR);
      if (value) save(value, "psfree-page");
    };
    window.addEventListener(HANDOFF_EVENT, (event) => {
      const detail = event.detail;
      if (typeof detail === "string" && detail) save(detail, "psfree-page");
      else readAttr();
    });
    document.addEventListener(HANDOFF_EVENT, (event) => {
      const detail = event.detail;
      if (typeof detail === "string" && detail) save(detail, "psfree-page");
      else readAttr();
    });
    const startObserver = () => {
      if (!document.documentElement) return;
      readAttr();
      const observer = new MutationObserver(() => readAttr());
      observer.observe(document.documentElement, { attributes: true, attributeFilter: [HANDOFF_ATTR] });
    };
    if (document.documentElement) startObserver();
    else document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  }
  function loadHandoffCapture() {
    const raw = loadHandoffCaptureRaw();
    if (!raw || typeof raw !== "object") return null;
    const value = raw;
    if (typeof value.at !== "number") return null;
    return {
      hash: typeof value.hash === "string" ? value.hash : "",
      search: typeof value.search === "string" ? value.search : "",
      href: typeof value.href === "string" ? value.href : "",
      at: value.at,
      source: value.source === "query" || value.source === "psfree-page" ? value.source : "fragment",
      payload: typeof value.payload === "string" ? value.payload : void 0
    };
  }

  // src/core/cart-count.ts
  var CART_WORDS = /(einkaufswagen|warenkorb|shopping cart|\bcart\b|panier|carrito|cesta|carrello|carrinho|koszyk|корзин|кошик|カート|購物車|购物车|장바구니|sepet|košík|košíku|kosár|kosar|kosarában|winkelwagen|winkelmand|kundvagn|varukorg|handlekurv|indkøbskurv|\bkurv\b|ostoskori|καλάθι|سلة|العربة|ตะกร้า|giỏ hàng|coș|количка|košarica|korpa|סל)/i;
  function asciiDigits(text) {
    return text.normalize("NFKC").replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (ch) => {
      const code = ch.charCodeAt(0);
      return String(code - (code >= 1776 ? 1776 : 1632));
    });
  }
  function parseHeaderCartCount(ariaLabel, visibleText2) {
    const text = asciiDigits(visibleText2).replace(/\s+/g, " ").trim();
    if (/^\d+\+?$/.test(text)) return Number(text.replace("+", ""));
    const label = asciiDigits(ariaLabel).replace(/\s+/g, " ").trim();
    const fromLabel = label.match(/(\d+)/);
    if (fromLabel) return Number(fromLabel[1]);
    return 0;
  }
  function isCartButtonLabel(ariaLabel) {
    return CART_WORDS.test(ariaLabel);
  }
  function decideZeroCountReload(input) {
    if (input.justReloaded) return "trust";
    if (!input.autoOn || input.cartOrCheckoutInProgress || !input.canMark) return "skip";
    return "reload";
  }

  // src/selectors.ts
  var SELECTORS = {
    cartItemList: ['[data-testid="unified-cart-items-list"]'],
    cartItem: ['[data-testid="unified-cart-item-tile"]'],
    itemPrice: ['[data-testid="item-price"]', '[data-testid="item-tile-price__final"]'],
    itemFinalPrice: ['[data-testid="item-tile-price__final"]'],
    totalLine: ['[data-testid="payment-summary-total-line"]'],
    totalValue: ['[data-testid="payment-summary-line-value"]'],
    totalLabel: ['[data-testid="payment-summary-line-label"]'],
    confirmWrap: ['[data-testid="confirm-purchase-button"]'],
    consentCheckbox: [
      "input#verification-oneCommerceSIEEWarnings",
      "input.verification-oneCommerceSIEEWarnings__checkbox",
      'input[id^="verification-"][type="checkbox"]',
      'input[class*="verification-"][type="checkbox"]'
    ],
    passwordInput: ['input[type="password"]'],
    passwordTestId: ['[data-testid*="password"]'],
    paymentForm: [
      'form[data-testid*="payment"]',
      'form[data-testid*="card"]',
      '[data-testid*="add-payment"]',
      '[data-testid*="payment-form"]',
      '[data-testid="password-form"]',
      'input[autocomplete="cc-number"]',
      'input[name*="cardNumber"]',
      'input[id*="cardNumber"]'
    ],
    cartIframe: [
      'iframe[src*="checkout.playstation.com"][src*="/cart"]',
      'iframe[src*="checkout.playstation.com/unified/cart"]',
      'iframe[src*="/unified/cart"]'
    ],
    confirmation: [
      '[data-qa="order-confirmation-greeting"]',
      '[data-testid="order-confirmation-screen"]',
      '[data-testid="order-celebrate"]',
      '[data-testid="post-purchase-work-stream"]'
    ],
    orderNumber: ['[data-testid="order-number-value"]']
  };
  var PURCHASE_ARIA = [
    "bestellen und bezahlen",
    "order & pay",
    "order and pay",
    "kauf best\xE4tigen",
    "confirm purchase",
    "place order",
    "bestellung aufgeben",
    "jetzt kaufen",
    "buy now",
    // French
    "commander et payer",
    "passer la commande",
    "confirmer l'achat",
    "confirmer la commande",
    // Spanish
    "realizar pedido",
    "realizar el pedido",
    "hacer el pedido",
    "confirmar compra",
    "confirmar pedido",
    // Italian
    "ordina e paga",
    "effettua l'ordine",
    "conferma acquisto",
    // Portuguese
    "fazer pedido",
    "fazer o pedido",
    "finalizar pedido",
    "encomendar e pagar",
    "confirmar compra",
    // Polish
    "zam\xF3w i zap\u0142a\u0107",
    "z\u0142\xF3\u017C zam\xF3wienie",
    "potwierd\u017A zakup",
    // Russian / Ukrainian
    "\u043E\u0444\u043E\u0440\u043C\u0438\u0442\u044C \u0437\u0430\u043A\u0430\u0437",
    "\u0437\u0430\u043A\u0430\u0437\u0430\u0442\u044C \u0438 \u043E\u043F\u043B\u0430\u0442\u0438\u0442\u044C",
    "\u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u043F\u043E\u043A\u0443\u043F\u043A\u0443",
    "\u043E\u0444\u043E\u0440\u043C\u0438\u0442\u0438 \u0437\u0430\u043C\u043E\u0432\u043B\u0435\u043D\u043D\u044F",
    // Japanese
    "\u6CE8\u6587\u3092\u78BA\u5B9A",
    "\u6CE8\u6587\u3059\u308B",
    "\u8CFC\u5165\u3059\u308B",
    "\u8CFC\u5165\u3092\u78BA\u5B9A",
    // Chinese
    "\u4E0B\u8A02\u55AE",
    "\u4E0B\u8BA2\u5355",
    "\u78BA\u8A8D\u8CFC\u8CB7",
    "\u786E\u8BA4\u8D2D\u4E70",
    "\u8A02\u8CFC\u4E26\u4ED8\u6B3E",
    // Korean
    "\uC8FC\uBB38\uD558\uAE30",
    "\uC8FC\uBB38 \uBC0F \uACB0\uC81C",
    "\uAD6C\uB9E4 \uD655\uC778",
    // Turkish
    "sipari\u015F ver",
    "sipari\u015Fi onayla",
    "sat\u0131n al",
    // Czech / Hungarian / Dutch / Nordic
    "objednat a zaplatit",
    "potvrdit n\xE1kup",
    "megrendel\xE9s",
    "v\xE1s\xE1rl\xE1s meger\u0151s\xEDt\xE9se",
    "bestellen en betalen",
    "bestelling plaatsen",
    "best\xE4ll och betala",
    "l\xE4gg best\xE4llning",
    "bestill og betal",
    "afgiv ordre",
    "tilaa ja maksa",
    // Greek / Arabic / Thai
    "\u03BF\u03BB\u03BF\u03BA\u03BB\u03AE\u03C1\u03C9\u03C3\u03B7 \u03C0\u03B1\u03C1\u03B1\u03B3\u03B3\u03B5\u03BB\u03AF\u03B1\u03C2",
    "\u0625\u062A\u0645\u0627\u0645 \u0627\u0644\u0637\u0644\u0628",
    "\u062A\u0623\u0643\u064A\u062F \u0627\u0644\u0634\u0631\u0627\u0621",
    "\u0E2A\u0E31\u0E48\u0E07\u0E0B\u0E37\u0E49\u0E2D"
  ];
  var DENY_CLICK_TEXT = [
    "guthaben hinzuf\xFCgen",
    "add funds",
    "zahlungsmethode hinzuf\xFCgen",
    "add payment method",
    "add new payment method",
    "abonnieren",
    "subscribe",
    "aktionscode",
    "redeem",
    "entfernen",
    "remove",
    "schlie\xDFen",
    "close",
    // add funds
    "ajouter des fonds",
    "ajouter des cr\xE9dits",
    "a\xF1adir fondos",
    "agregar fondos",
    "aggiungi fondi",
    "adicionar fundos",
    "adicionar saldo",
    "dodaj \u015Brodki",
    "\u043F\u043E\u043F\u043E\u043B\u043D\u0438\u0442\u044C",
    "\u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0441\u0440\u0435\u0434\u0441\u0442\u0432\u0430",
    "\u8CC7\u91D1\u3092\u8FFD\u52A0",
    "\u30A6\u30A9\u30EC\u30C3\u30C8\u306B\u8FFD\u52A0",
    "\u65B0\u589E\u8CC7\u91D1",
    "\u65B0\u589E\u8D44\u91D1",
    "\uC790\uAE08 \uCD94\uAC00",
    "bakiye ekle",
    "para ekle",
    "p\u0159idat prost\u0159edky",
    "egyenleg felt\xF6lt\xE9se",
    "geld toevoegen",
    "l\xE4gg till pengar",
    // add payment method
    "ajouter un mode de paiement",
    "ajouter un moyen de paiement",
    "a\xF1adir m\xE9todo de pago",
    "agregar m\xE9todo de pago",
    "aggiungi metodo di pagamento",
    "adicionar forma de pagamento",
    "adicionar m\xE9todo de pagamento",
    "dodaj metod\u0119 p\u0142atno\u015Bci",
    "dodaj form\u0119 p\u0142atno\u015Bci",
    "\u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0441\u043F\u043E\u0441\u043E\u0431 \u043E\u043F\u043B\u0430\u0442\u044B",
    "\u652F\u6255\u3044\u65B9\u6CD5\u3092\u8FFD\u52A0",
    "\u65B0\u589E\u4ED8\u6B3E\u65B9\u5F0F",
    "\u6DFB\u52A0\u4ED8\u6B3E\u65B9\u5F0F",
    "\uACB0\uC81C \uC218\uB2E8 \uCD94\uAC00",
    "\xF6deme y\xF6ntemi ekle",
    "p\u0159idat platebn\xED metodu",
    "fizet\xE9si m\xF3d hozz\xE1ad\xE1sa",
    "betaalmethode toevoegen",
    // subscribe
    "s'abonner",
    "abonner",
    "suscribirse",
    "suscr\xEDbete",
    "abbonati",
    "subscrever",
    "assine",
    "subskrybuj",
    "\u043F\u043E\u0434\u043F\u0438\u0441\u0430\u0442\u044C\u0441\u044F",
    "subscribe",
    "\u30B5\u30D6\u30B9\u30AF",
    "\u8A02\u95B1",
    "\u8BA2\u9605",
    "\uAD6C\uB3C5",
    "abone ol",
    "p\u0159edplatit",
    "feliratkoz\xE1s",
    "abonneren",
    "prenumerera",
    // redeem code
    "code promo",
    "utiliser un code",
    "canjear",
    "c\xF3digo promocional",
    "riscatta",
    "codice promozionale",
    "resgatar",
    "c\xF3digo promocional",
    "realizuj kod",
    "kod promocyjny",
    "\u0430\u043A\u0442\u0438\u0432\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043A\u043E\u0434",
    "\u043F\u0440\u043E\u043C\u043E\u043A\u043E\u0434",
    "\u30B3\u30FC\u30C9\u3092\u5F15\u304D\u63DB\u3048\u308B",
    "\u5F15\u304D\u63DB\u3048",
    "\u514C\u63DB",
    "\u5151\u6362",
    "\uCF54\uB4DC \uC0AC\uC6A9",
    "kod kullan",
    "uplatnit k\xF3d",
    "k\xF3d bev\xE1lt\xE1sa",
    "code inwisselen",
    // remove / close
    "supprimer",
    "retirer",
    "eliminar",
    "quitar",
    "rimuovi",
    "remover",
    "usu\u0144",
    "\u0443\u0434\u0430\u043B\u0438\u0442\u044C",
    "\u524A\u9664",
    "\u79FB\u9664",
    "\u5220\u9664",
    "\uC0AD\uC81C",
    "kald\u0131r",
    "odebrat",
    "elt\xE1vol\xEDt\xE1s",
    "verwijderen",
    "fermer",
    "cerrar",
    "chiudi",
    "fechar",
    "zamknij",
    "\u0437\u0430\u043A\u0440\u044B\u0442\u044C",
    "\u9589\u3058\u308B",
    "\u95DC\u9589",
    "\u5173\u95ED",
    "\uB2EB\uAE30",
    "kapat",
    "zav\u0159\xEDt",
    "bez\xE1r\xE1s",
    "sluiten"
  ];
  var STORE_HOST = "store.playstation.com";
  var CHECKOUT_HOST = "checkout.playstation.com";
  var STORE_LATEST_PATH = "/pages/latest";

  // src/dom.ts
  function visibleText(el) {
    if (!el) return "";
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }
  function isVisible(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.hidden) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function queryFirst(selectors, root = document) {
    for (const selector of selectors) {
      try {
        const found = root.querySelector(selector);
        if (found) return found;
      } catch {
      }
    }
    return null;
  }
  function queryAll(selectors, root = document) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const selector of selectors) {
      try {
        root.querySelectorAll(selector).forEach((el) => {
          if (!seen.has(el)) {
            seen.add(el);
            out.push(el);
          }
        });
      } catch {
      }
    }
    return out;
  }
  function normalizeLabel(text) {
    return text.replace(/\s+/g, " ").trim().toLowerCase();
  }
  function isDeniedClick(text) {
    const hay = normalizeLabel(text);
    return DENY_CLICK_TEXT.some((label) => hay.includes(label));
  }
  function cartButtonLabelOf(node) {
    return [node.getAttribute("aria-label"), node.getAttribute("title"), visibleText(node)].filter(Boolean).join(" ");
  }
  function looksLikeAddOrRemove(node) {
    const ids = `${node.getAttribute("data-qa") || ""} ${node.getAttribute("data-testid") || ""}`.toLowerCase();
    return /add|remove|delete/.test(ids);
  }
  function findHeaderCartButton() {
    const nodes = Array.from(document.querySelectorAll("button, a, [role='button']"));
    for (const node of nodes) {
      if (!(node instanceof HTMLElement) || !isVisible(node)) continue;
      const label = node.getAttribute("aria-label") || node.getAttribute("title") || "";
      if (isCartButtonLabel(label)) return node;
    }
    const fallback = Array.from(
      document.querySelectorAll(
        "[data-qa*='cart' i], [data-testid*='cart' i], [data-qa*='basket' i], [data-testid*='basket' i]"
      )
    );
    for (const node of fallback) {
      const clickable = node.matches("button, a, [role='button']") ? node : node.closest("button, a, [role='button']");
      if (!clickable || !isVisible(clickable) || looksLikeAddOrRemove(clickable) || looksLikeAddOrRemove(node)) continue;
      const inHeader = Boolean(clickable.closest("header, nav, [role='banner'], [data-qa*='toolbar' i], [data-qa*='header' i]"));
      if (!inHeader) continue;
      if (isDeniedClick(cartButtonLabelOf(clickable))) continue;
      return clickable;
    }
    return null;
  }
  function readHeaderCartCount() {
    const button = findHeaderCartButton();
    if (!button) return null;
    const label = [button.getAttribute("aria-label"), button.getAttribute("title")].filter(Boolean).join(" ");
    return parseHeaderCartCount(label, visibleText(button));
  }
  function findCartIframe() {
    for (const el of queryAll(SELECTORS.cartIframe)) {
      if (el instanceof HTMLIFrameElement && isVisible(el)) return el;
    }
    return null;
  }
  function cartTiles() {
    return queryAll(SELECTORS.cartItem);
  }
  function collectItemPriceTexts() {
    const prices = [];
    for (const tile of cartTiles()) {
      const finalPrice = queryFirst(SELECTORS.itemFinalPrice, tile);
      const itemPrice = tile.querySelector('[data-testid="item-price"]');
      const chosen = visibleText(finalPrice) || visibleText(itemPrice);
      prices.push(chosen);
      const other = visibleText(itemPrice);
      if (finalPrice && itemPrice && other && other !== chosen) prices.push(other);
    }
    return prices;
  }
  function collectCartItemText() {
    return cartTiles().map((tile) => {
      const name = tile.querySelector('[data-testid="item-tile-name-text"]');
      return name ? visibleText(name) : "";
    }).join(" ");
  }
  var TOTAL_LABEL_RE = /^(gesamt|gesamtbetrag|summe|total|totale|totalt|totaal|razem|łącznie|итого|всего|разом|合計|總計|總額|总计|总额|합계|총|toplam|celkem|összesen|yhteensä|σύνολο|الإجمالي|المجموع|รวม|tổng)/i;
  var SUBTOTAL_RE = /^(zwischen|sub|sous|subtotale|subtotaal|podsuma|сумма|小計|小计|소계)/i;
  function isTotalLabel(text) {
    const t2 = text.replace(/\s+/g, " ").trim().toLowerCase();
    if (SUBTOTAL_RE.test(t2)) return false;
    return TOTAL_LABEL_RE.test(t2);
  }
  var PRICE_TOKEN = /(kostenlos|gratis|gratuit[oa]?|grátis|free|inbegriffen|enthalten|included|darmowe|бесплатно|無料|免費|免费|무료|ücretsiz|zdarma|ingyenes|-?[^\s\d]{0,4}\s?\d[\d.,]*\s?[^\s\d]{0,4})/i;
  function ownText(el) {
    let t2 = "";
    el.childNodes.forEach((n) => {
      if (n.nodeType === 3) t2 += n.textContent || "";
    });
    return t2.replace(/\s+/g, " ").trim();
  }
  function allElementsDeep(root = document, out = []) {
    root.querySelectorAll("*").forEach((el) => {
      out.push(el);
      const sr = el.shadowRoot;
      if (sr) allElementsDeep(sr, out);
    });
    return out;
  }
  function collectTotalText() {
    const lines = queryAll(SELECTORS.totalLine);
    for (const line of lines) {
      for (const value of queryAll(SELECTORS.totalValue, line)) {
        const text = visibleText(value);
        if (text) return text;
      }
    }
    for (const line of lines) {
      const label = visibleText(queryFirst(['[data-testid="payment-summary-line-label"]'], line));
      let text = visibleText(line);
      if (label && text.startsWith(label)) text = text.slice(label.length).trim();
      const m = text.match(/(kostenlos|gratis|free|inbegriffen|enthalten|included|-?[^\s\d]{0,4}\s?\d[\d.,\s]*\s?[^\s\d]{0,4})\s*$/i);
      if (m && m[1].trim()) return m[1].trim();
    }
    for (const label of queryAll(['[data-testid="payment-summary-line-label"]'])) {
      const l = visibleText(label).toLowerCase();
      if (!isTotalLabel(l)) continue;
      const parent = label.parentElement;
      const value = parent ? queryFirst(SELECTORS.totalValue, parent) : null;
      const text = visibleText(value);
      if (text) return text;
    }
    for (const el of allElementsDeep()) {
      const own = ownText(el);
      if (!isTotalLabel(own)) continue;
      let node = el;
      for (let depth = 0; depth < 3 && node; depth++) {
        const parent = node.parentElement;
        if (!parent) break;
        const rest = visibleText(parent).replace(visibleText(node), " ").trim();
        const m = rest.match(PRICE_TOKEN);
        if (m) return m[0].trim();
        node = parent;
      }
    }
    return null;
  }
  function describeTotalArea() {
    const lines = queryAll(SELECTORS.totalLine);
    const all = allElementsDeep();
    const shadows = all.filter((e) => e.shadowRoot).length;
    const hits = all.filter((e) => /gesamt|total|summe|totale|razem|итого|合計|總計|总计|합계|[€$£¥₩₹₺]|kostenlos|free|bestellen|order/i.test(ownText(e))).slice(0, 15).map((e) => {
      const tid = e.getAttribute("data-testid") || e.getAttribute("data-qa") || "";
      const ptid = e.parentElement?.getAttribute("data-testid") || e.parentElement?.getAttribute("data-qa") || "";
      return `${e.tagName.toLowerCase()}[${tid}|p:${ptid}|${e.className && typeof e.className === "string" ? e.className.slice(0, 40) : ""}]="${ownText(e).slice(0, 40)}"`;
    });
    const testids = Array.from(new Set(all.map((e) => e.getAttribute("data-testid")).filter(Boolean))).slice(0, 60);
    return `totalLines=${lines.length} w=${window.innerWidth} shadows=${shadows} hits=${JSON.stringify(hits)} testids=${JSON.stringify(testids)}`;
  }
  function cartReady() {
    const tiles = cartTiles();
    if (!tiles.length) return false;
    return tiles.every((tile) => {
      const finalPrice = queryFirst(SELECTORS.itemFinalPrice, tile);
      const itemPrice = tile.querySelector('[data-testid="item-price"]');
      return Boolean(visibleText(finalPrice) || visibleText(itemPrice));
    });
  }
  function consentBoxes() {
    const boxes = /* @__PURE__ */ new Set();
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
  function labelFor(box) {
    if (box.id) {
      const byFor = document.querySelector(`label[for="${CSS.escape(box.id)}"]`);
      if (byFor instanceof HTMLElement) return byFor;
    }
    const closest = box.closest("label");
    return closest instanceof HTMLElement ? closest : null;
  }
  function inspectConsentCheckboxes() {
    const boxes = consentBoxes();
    return {
      found: boxes.length,
      checked: boxes.filter((box) => box.checked).length,
      ids: boxes.map((box) => box.id || box.className || "checkbox")
    };
  }
  function tickConsentCheckboxes() {
    const boxes = consentBoxes();
    const result = {
      found: boxes.length,
      alreadyChecked: 0,
      clicked: 0,
      labelClicked: 0,
      checkedAfter: 0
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
      }
      const label = labelFor(box);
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
  function inspectPurchaseButton() {
    const candidates = [];
    const add = (el) => {
      if (el instanceof HTMLButtonElement && !candidates.includes(el)) candidates.push(el);
    };
    const deep = allElementsDeep();
    for (const wrap of deep.filter((el) => el.getAttribute("data-testid") === "confirm-purchase-button")) {
      if (wrap instanceof HTMLButtonElement) add(wrap);
      const inner = [];
      const sr = wrap.shadowRoot;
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
      const disabled = Boolean(button.disabled) || button.getAttribute("aria-disabled") === "true";
      return {
        found: true,
        disabled,
        visible: isVisible(button),
        label,
        button
      };
    }
    return { found: false, disabled: true, visible: false, label: "", button: null };
  }
  function findPurchaseButton() {
    const state = inspectPurchaseButton();
    if (!state.button || state.disabled) return null;
    return state.button;
  }
  function detectVisibleBlocker() {
    const passwordInputs = Array.from(document.querySelectorAll('input[type="password"]'));
    if (passwordInputs.some((el) => isVisible(el))) return "password";
    const passwordNodes = Array.from(document.querySelectorAll('[data-testid*="password"]'));
    if (passwordNodes.some((el) => isVisible(el))) return "password";
    for (const selector of SELECTORS.paymentForm) {
      try {
        const nodes = Array.from(document.querySelectorAll(selector));
        if (nodes.some((el) => isVisible(el))) return "payment";
      } catch {
      }
    }
    const captcha = document.querySelector(
      'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], .g-recaptcha, #captcha'
    );
    if (captcha && isVisible(captcha)) return "captcha";
    return null;
  }
  function isOrderConfirmationPage() {
    if (/\/post-purchase\/order-confirmation\//i.test(location.pathname)) return true;
    return queryAll(SELECTORS.confirmation).some((el) => isVisible(el) || visibleText(el));
  }
  function readOrderNumber() {
    const el = queryFirst(SELECTORS.orderNumber);
    const text = visibleText(el);
    return text || null;
  }
  function readRedirectUrl() {
    try {
      const url = new URL(location.href);
      const redirect = url.searchParams.get("redirectUrl");
      if (redirect && /^https:\/\/store\.playstation\.com\//i.test(redirect)) return redirect;
    } catch {
    }
    return null;
  }
  function storeLocalePath() {
    const match = location.pathname.match(/^\/([a-z]{2}-[a-z]{2})\b/i);
    if (match) return match[1].toLowerCase();
    try {
      const locale = new URL(location.href).searchParams.get("locale");
      if (locale && /^[a-z]{2}[-_][a-z]{2}$/i.test(locale)) return locale.replace("_", "-").toLowerCase();
    } catch {
    }
    return null;
  }
  function safeClick(el) {
    if (!el) return false;
    const label = `${visibleText(el)} ${el.getAttribute("aria-label") || ""}`;
    if (isDeniedClick(label)) return false;
    el.click();
    return true;
  }
  function describeButtons() {
    const out = [];
    allElementsDeep().filter((e) => e.matches("button, [role='button'], input[type='submit']")).forEach((b) => {
      const el = b;
      const tid = el.getAttribute("data-testid") || el.closest("[data-testid]")?.getAttribute("data-testid") || "";
      out.push(`"${visibleText(el).slice(0, 40)}"|aria="${(el.getAttribute("aria-label") || "").slice(0, 40)}"|tid=${tid}|dis=${el.disabled || el.getAttribute("aria-disabled") === "true"}|vis=${isVisible(el)}`);
    });
    return `buttons(${out.length}): ${out.slice(0, 30).join(" ; ")}`;
  }

  // src/cart-error-dom.ts
  var SKIP_TAGS = /* @__PURE__ */ new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TEXTAREA", "IFRAME"]);
  var INLINE_TAGS = /* @__PURE__ */ new Set(["SPAN", "B", "STRONG", "EM", "I", "A", "SMALL", "U", "MARK", "FONT", "CODE", "LABEL", "SUB", "SUP"]);
  function parentOf(el) {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root && root.host ? root.host : null;
  }
  function shown(el, cache) {
    const cached = cache.get(el);
    if (cached != null) return cached;
    let result = true;
    const parent = parentOf(el);
    if (parent && !shown(parent, cache)) {
      result = false;
    } else {
      const style = window.getComputedStyle(el);
      if (el.hidden || el.hasAttribute("hidden") || style.display === "none" || style.opacity !== "" && Number(style.opacity) === 0 || SKIP_TAGS.has(el.tagName)) {
        result = false;
      }
    }
    cache.set(el, result);
    return result;
  }
  function textVisible(el, cache) {
    if (!shown(el, cache)) return false;
    const style = window.getComputedStyle(el);
    if (style.visibility === "hidden" || style.visibility === "collapse") return false;
    if (style.display === "contents") return true;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function isProductName(el) {
    const ids = `${el.getAttribute("data-testid") || ""} ${el.getAttribute("data-qa") || ""}`;
    return /item-tile-name/i.test(ids) || el.id === "psn-free-checkout-host";
  }
  function visibleContent(root, cache, errors) {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === 3) {
        const parent = node.parentElement ?? (node.parentNode?.host ?? null);
        const text = node.textContent || "";
        if (parent && text.trim() && textVisible(parent, cache)) parts.push(text);
        else if (text && !text.trim()) parts.push(" ");
        return;
      }
      if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
      let boundary = false;
      if (node.nodeType === 1) {
        const el = node;
        if (isProductName(el) || !shown(el, cache)) {
          parts.push(" ");
          return;
        }
        boundary = !INLINE_TAGS.has(el.tagName);
        if (boundary) parts.push(" ");
        if (errors && (isCartErrorIdentifier(el.getAttribute("data-testid")) || isCartErrorIdentifier(el.getAttribute("data-qa")))) {
          errors.push(el);
        }
      }
      const sr = node.nodeType === 1 ? node.shadowRoot : null;
      if (sr) walk(sr);
      node.childNodes.forEach(walk);
      if (boundary) parts.push(" ");
    };
    walk(root);
    return parts.join("").replace(/\s+/g, " ").trim();
  }
  function detectCartError() {
    if (isCheckoutErrorPath(location.pathname)) return `checkout error URL ${location.pathname}`;
    if (!document.body) return null;
    const cache = /* @__PURE__ */ new Map();
    const errors = [];
    const text = visibleContent(document.body, cache, errors);
    for (const el of errors) {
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
    const compactPhrase = matchCartErrorText(text.replace(/([\u3000-\u9fff\uac00-\ud7af])\s+(?=[\u3000-\u9fff\uac00-\ud7af])/g, "$1"));
    return compactPhrase;
  }

  // src/core/price.ts
  var FREE_LABELS = /* @__PURE__ */ new Set([
    // German
    "kostenlos",
    "gratis",
    "kostenfrei",
    "inbegriffen",
    "enthalten",
    "im paket enthalten",
    // English
    "free",
    "included",
    "free of charge",
    // French
    "gratuit",
    "gratuite",
    "inclus",
    "incluse",
    // Spanish / Italian / Portuguese / Romanian
    "gratuito",
    "gratuita",
    "gr\xE1tis",
    "incluido",
    "incluida",
    "incluso",
    "inclusa",
    "inclu\xEDdo",
    "inclu\xEDda",
    "gratuit\u0103",
    // Polish
    "darmowe",
    "darmowy",
    "darmowa",
    "bezp\u0142atne",
    "bezp\u0142atny",
    "bezplatne",
    "bezp\u0142atnie",
    // Russian / Ukrainian
    "\u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u043E",
    "\u0431\u0435\u0441\u043F\u043B\u0430\u0442\u043D\u044B\u0439",
    "\u0431\u0435\u0437\u043A\u043E\u0448\u0442\u043E\u0432\u043D\u043E",
    // Japanese / Chinese / Korean
    "\u7121\u6599",
    "\u514D\u8CBB",
    "\u514D\u8D39",
    "\uBB34\uB8CC",
    // Turkish
    "\xFCcretsiz",
    // Czech / Slovak
    "zdarma",
    "zadarmo",
    // Hungarian
    "ingyenes",
    // Dutch
    "kosteloos",
    // Nordic
    "ilmainen",
    "maksuton",
    "kostnadsfri",
    "kostnadsfritt",
    // Greek
    "\u03B4\u03C9\u03C1\u03B5\u03AC\u03BD",
    // Arabic
    "\u0645\u062C\u0627\u0646\u064A",
    "\u0645\u062C\u0627\u0646\u0627",
    "\u0645\u062C\u0627\u0646\u064B\u0627",
    "\u0645\u062C\u0627\u0646\u0627\u064B",
    // Thai / Vietnamese / Hebrew / Indonesian
    "\u0E1F\u0E23\u0E35",
    "mi\u1EC5n ph\xED",
    "\u05D7\u05D9\u05E0\u05DD"
  ]);
  var CURRENCY_WORDS = [
    "eur",
    "usd",
    "gbp",
    "chf",
    "pln",
    "czk",
    "sek",
    "nok",
    "dkk",
    "isk",
    "aud",
    "cad",
    "nzd",
    "jpy",
    "brl",
    "mxn",
    "hkd",
    "sgd",
    "twd",
    "krw",
    "cny",
    "rmb",
    "inr",
    "try",
    "zar",
    "thb",
    "aed",
    "sar",
    "ils",
    "rub",
    "uah",
    "ron",
    "huf",
    "bgn",
    "hrk",
    "rsd",
    "myr",
    "idr",
    "php",
    "vnd",
    "clp",
    "cop",
    "pen",
    "ars",
    "qar",
    "kwd",
    "bhd",
    "omr",
    "jod",
    "lbp",
    "egp",
    "mad",
    "kzt",
    "pkr",
    "bdt",
    "lkr",
    "npr",
    // local abbreviations
    "zl",
    "z\u0142",
    "k\u010D",
    "kc",
    "ft",
    "lei",
    "kr",
    "rp",
    "rm",
    "tl",
    "dh",
    "sr",
    "qr",
    "bd",
    "kd"
  ];
  var CURRENCY_SYMBOLS = "\u20AC$\xA3\xA5\u20A9\u20B9\u20BA\u20BD\u20B4\u20AA\u20AB\u0E3F\u20B1\u20A6\u20B2\u20B5\u20A1\u20AD\u20AE\xA2\uFDFC";
  var DOLLAR_PREFIXES = ["NT", "HK", "US", "NZ", "SG", "MX", "CA", "AU", "AR", "CL", "CO", "RD", "TT", "BZ", "R", "S", "A", "C", "Z"];
  var TAX_SUFFIXES = [
    "inkl. mwst.",
    "inkl. mwst",
    "inkl mwst",
    "incl. vat",
    "incl vat",
    "inc. vat",
    "vat included",
    "incl. tax",
    "tax included",
    "ttc",
    "iva incl.",
    "iva incluida",
    "iva incluso",
    "iva inclu\xEDdo",
    "\u7A0E\u8FBC",
    "\u542B\u7A05",
    "\u542B\u7A0E",
    "\uBD80\uAC00\uC138 \uD3EC\uD568"
  ];
  function asciiDigits2(text) {
    return text.replace(/[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]/g, (ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 65296) return String(code - 65296);
      if (code >= 1776) return String(code - 1776);
      return String(code - 1632);
    });
  }
  function normalizePriceText(input) {
    return asciiDigits2(input.normalize("NFKC")).replace(/[\u00a0\u202f\u2007\u2009\u2008]/g, " ").replace(/[−–—]/g, "-").replace(/\s+/g, " ").trim();
  }
  function stripTaxSuffix(text) {
    const lower = text.toLowerCase();
    for (const suffix of TAX_SUFFIXES) {
      if (lower.endsWith(suffix) && lower.length > suffix.length) {
        return text.slice(0, text.length - suffix.length).trim();
      }
    }
    return text;
  }
  function freeLabelOf(text) {
    const cleaned = text.toLowerCase().replace(/[\p{P}\p{S}\p{Sc}]/gu, " ").replace(/\s+/g, " ").trim();
    if (FREE_LABELS.has(cleaned)) return cleaned;
    return null;
  }
  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  var WORD_RE = new RegExp(
    `(^|[^\\p{L}])(${CURRENCY_WORDS.map(escapeRe).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}])`,
    "giu"
  );
  var SYMBOL_RE = new RegExp(`[${CURRENCY_SYMBOLS.replace(/[-\]\\^]/g, "\\$&")}]`, "g");
  var DOLLAR_PREFIX_RE = new RegExp(`(^|[^A-Za-z])(${DOLLAR_PREFIXES.join("|")})\\s?\\$`, "gi");
  function stripCurrencies(text) {
    let out = text.replace(DOLLAR_PREFIX_RE, "$1 ");
    out = out.replace(SYMBOL_RE, " ");
    out = out.replace(/[円圓원元]/g, " ");
    out = out.replace(WORD_RE, "$1 ");
    return out.replace(/\s+/g, " ").trim();
  }
  function parsePrice(input) {
    const raw = input == null ? "" : String(input);
    if (input == null) {
      return { ok: false, reason: "missing price text", raw };
    }
    let text = stripTaxSuffix(normalizePriceText(raw));
    if (!text) {
      return { ok: false, reason: "empty price text", raw };
    }
    if (/^(ab|from|starting at|à partir de|a partir de|desde|da|od|от|vanaf|från|fra)\b/i.test(text)) {
      return { ok: false, reason: "price is a range or starting price", raw };
    }
    const label = freeLabelOf(text);
    if (label) {
      return { ok: true, amount: 0, kind: "free-label", raw };
    }
    const negative = /^\s*-/.test(text) || new RegExp(`-\\s*[${CURRENCY_SYMBOLS}]`).test(text) || /(^|[\s(])-\s*\d/.test(text) || /\d\s*-$/.test(text) || /^\(.*\d.*\)$/.test(text);
    let numeric = stripCurrencies(text);
    numeric = numeric.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
    numeric = numeric.replace(/^-+s*/, "").replace(/\s*-+$/, "").trim();
    if (!numeric) {
      return { ok: false, reason: "no numeric amount", raw };
    }
    if (/\p{L}/u.test(numeric)) {
      return { ok: false, reason: "unrecognized price text", raw };
    }
    if (!/^\d[\d\s.,'’]*$/.test(numeric)) {
      return { ok: false, reason: "unrecognized price text", raw };
    }
    const compact = numeric.replace(/[\s'’]/g, "");
    const amount = parseAmountToken(compact);
    if (amount == null || !Number.isFinite(amount)) {
      return { ok: false, reason: "could not parse amount", raw };
    }
    const signed = negative ? -Math.abs(amount) : amount;
    return { ok: true, amount: signed, kind: "amount", raw };
  }
  function parseAmountToken(token) {
    if (!token || !/^[\d.,]+$/.test(token)) return null;
    const lastComma = token.lastIndexOf(",");
    const lastDot = token.lastIndexOf(".");
    let normalized = token;
    if (lastComma >= 0 && lastDot >= 0) {
      const decimalSep = lastComma > lastDot ? "," : ".";
      const thousandSep = decimalSep === "," ? "." : ",";
      normalized = token.split(thousandSep).join("");
      if (decimalSep === ",") normalized = normalized.replace(",", ".");
    } else if (lastComma >= 0) {
      const parts = token.split(",");
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) {
        normalized = `${parts[0]}.${parts[1]}`;
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0) {
        normalized = parts[0] + parts[1];
      } else if (parts.length > 2 && parts[parts.length - 1].length > 0 && parts[parts.length - 1].length <= 2 && parts.slice(1, -1).every((part) => part.length === 3)) {
        const frac = parts.pop();
        normalized = `${parts.join("")}.${frac}`;
      } else if (parts.length > 2 && parts.slice(1).every((part) => part.length === 3)) {
        normalized = parts.join("");
      } else if (parts.length > 2 && parts.slice(1).every((part) => part.length === 2 || part.length === 3)) {
        normalized = parts.join("");
      } else {
        return null;
      }
    } else if (lastDot >= 0) {
      const parts = token.split(".");
      if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) {
        normalized = token;
      } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0) {
        normalized = parts[0] + parts[1];
      } else if (parts.length > 2 && parts[parts.length - 1].length > 0 && parts[parts.length - 1].length <= 2 && parts.slice(1, -1).every((part) => part.length === 3)) {
        const frac = parts.pop();
        normalized = `${parts.join("")}.${frac}`;
      } else if (parts.length > 2 && parts.every((p, i) => i === 0 ? p.length > 0 : p.length === 3)) {
        normalized = parts.join("");
      } else {
        return null;
      }
    }
    if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : null;
  }
  function isExactlyFree(parsed) {
    if (!parsed.ok) return false;
    if (parsed.amount < 0) return false;
    return Math.round(parsed.amount * 100) === 0;
  }
  function formatParsedAmount(parsed) {
    if (!parsed.ok) return parsed.raw || "(unparsed)";
    if (parsed.kind === "free-label") return parsed.raw;
    return parsed.amount.toFixed(2);
  }

  // src/core/decision.ts
  var SUBSCRIPTION_RE = /(\b(playstation\s*plus|ps\s*plus|ps\s*portal\s*plus|abonnement|abbonamento|assinatura|suscripci[oó]n|subskrypcj\w*|subscription|subscribe|abonnieren|s'abonner|suscri\w*|abbonati|subscrever|subskrybuj|подписк\w*|předplatn\w*|előfizetés|abonnemang|tilaus|prenumeration)\b|定期購入|訂閱|订阅|구독|サブスク|اشتراك)/i;
  function decideFreeCart(snapshot) {
    if (snapshot.empty) {
      return {
        action: "skip",
        reason: "cart is empty",
        pause: false,
        total: null,
        items: []
      };
    }
    if (snapshot.cartText && SUBSCRIPTION_RE.test(snapshot.cartText)) {
      return {
        action: "abort",
        reason: "cart mentions a subscription",
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items: snapshot.itemPriceTexts.map((text) => parsePrice(text))
      };
    }
    if (!snapshot.itemPriceTexts.length) {
      return {
        action: "abort",
        reason: "no line-item prices found",
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items: []
      };
    }
    const items = snapshot.itemPriceTexts.map((text) => parsePrice(text));
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.ok) {
        return {
          action: "abort",
          reason: `line item ${i + 1} price could not be parsed: ${item.reason}`,
          pause: true,
          total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
          items
        };
      }
      if (item.amount < 0) {
        return {
          action: "abort",
          reason: `line item ${i + 1} is negative (${formatParsedAmount(item)})`,
          pause: true,
          total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
          items
        };
      }
      if (!isExactlyFree(item)) {
        return {
          action: "abort",
          reason: `line item ${i + 1} is not free (${formatParsedAmount(item)})`,
          pause: true,
          total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
          items
        };
      }
    }
    if (snapshot.totalText == null || !String(snapshot.totalText).trim()) {
      return {
        action: "checkout",
        reason: "no total shown; every line item is free",
        pause: false,
        total: null,
        items
      };
    }
    const total = parsePrice(snapshot.totalText);
    if (!total.ok) {
      return {
        action: "abort",
        reason: `order total could not be parsed: ${total.reason}`,
        pause: true,
        total,
        items
      };
    }
    if (total.amount < 0) {
      return {
        action: "abort",
        reason: `order total is negative (${formatParsedAmount(total)})`,
        pause: true,
        total,
        items
      };
    }
    if (!isExactlyFree(total)) {
      return {
        action: "abort",
        reason: `order total is not zero (${formatParsedAmount(total)})`,
        pause: true,
        total,
        items
      };
    }
    return {
      action: "checkout",
      reason: "total is zero and every line item is free",
      pause: false,
      total,
      items
    };
  }

  // src/core/reload.ts
  var ZERO_RELOAD_KEY = "psn-free-checkout-zero-reload";
  var ZERO_RELOAD_MAX_AGE_MS = 6e4;
  function isFreshReloadMark(raw, now) {
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || ts <= 0) return false;
    const age = now - ts;
    return age >= -5e3 && age <= ZERO_RELOAD_MAX_AGE_MS;
  }

  // src/core/heartbeat.ts
  var IFRAME_HEARTBEAT_TIMEOUT_MS = 1e4;
  function iframeReportState(cartOpen, cartOpenedAt, heartbeatAt, now, timeoutMs = IFRAME_HEARTBEAT_TIMEOUT_MS) {
    if (!cartOpen || cartOpenedAt == null) return "idle";
    if (heartbeatAt != null && heartbeatAt >= cartOpenedAt) return "ok";
    if (now - cartOpenedAt < timeoutMs) return "waiting";
    return "missing";
  }

  // src/i18n.ts
  var STRINGS = {
    de: {
      title: "PSN Gratis-Checkout",
      start: "Start",
      stop: "Stopp",
      status: "Status",
      interval: "Intervall (s)",
      maxPurchases: "Max. K\xE4ufe",
      completed: "Bestellungen",
      lastOrder: "Letzte Bestellung",
      lastTotal: "Letzte Summe",
      cartFrame: "Warenkorb-Fenster",
      log: "Protokoll",
      copyLog: "Debug-Log kopieren",
      copied: "Log kopiert",
      copyToken: "Token kopieren",
      tokenCopied: "pdccws_p in die Zwischenablage kopiert",
      tokenMissing: "pdccws_p nicht gefunden \u2014 bitte bei PlayStation eingeloggt sein",
      tokenHttpOnly: "Hinweis: pdccws_p ist meist httpOnly. Daf\xFCr brauchst du Tampermonkey Beta, oder f\xFCg den Wert aus den Entwicklertools ein.",
      tokenPastePrompt: "pdccws_p nicht lesbar. Wert aus DevTools (Application \u2192 Cookies \u2192 www.playstation.com \u2192 pdccws_p) einf\xFCgen:",
      tokenPasteCopied: "Eingef\xFCgten pdccws_p in die Zwischenablage kopiert",
      langToggle: "EN",
      idle: "Aus \u2014 Auto-Modus startet erst nach Start",
      running: "L\xE4uft",
      paused: "Pausiert",
      stopped: "Gestoppt",
      empty: "Warenkorb leer \u2014 \xFCbersprungen",
      freeOk: "Warenkorb ist kostenlos",
      blocked: "Abbruch",
      limit: "Limit f\xFCr diese Sitzung erreicht",
      password: "Passwort verlangt \u2014 bitte selbst fortfahren",
      payment: "Zahlung oder Karteneingabe verlangt \u2014 gestoppt",
      captcha: "CAPTCHA erkannt \u2014 gestoppt",
      iframeIdle: "\u2014",
      iframeWaiting: "warte auf Meldung \u2026",
      iframeOk: "gemeldet",
      iframeMissing: "Script l\xE4uft nicht im Warenkorb-Fenster \u2013 in Tampermonkey pr\xFCfen, ob checkout.playstation.com erlaubt ist",
      none: "\u2014",
      queueLabel: "psfree-Warteschlange",
      queuePause: "Pause",
      queueResume: "Fortsetzen",
      queueCancel: "Abbrechen"
    },
    en: {
      title: "PSN Free Checkout",
      start: "Start",
      stop: "Stop",
      status: "Status",
      interval: "Interval (s)",
      maxPurchases: "Max purchases",
      completed: "Orders",
      lastOrder: "Last order",
      lastTotal: "Last total",
      cartFrame: "Cart frame",
      log: "Log",
      copyLog: "Copy debug log",
      copied: "Log copied",
      copyToken: "Copy token",
      tokenCopied: "pdccws_p copied to clipboard",
      tokenMissing: "pdccws_p not found \u2014 please be signed in to PlayStation",
      tokenHttpOnly: "Note: pdccws_p is usually httpOnly. You need Tampermonkey Beta, or paste the value from DevTools.",
      tokenPastePrompt: "pdccws_p unreadable. Paste the value from DevTools (Application \u2192 Cookies \u2192 www.playstation.com \u2192 pdccws_p):",
      tokenPasteCopied: "Pasted pdccws_p copied to clipboard",
      langToggle: "DE",
      idle: "Off \u2014 auto mode stays off until Start",
      running: "Running",
      paused: "Paused",
      stopped: "Stopped",
      empty: "Cart empty \u2014 skipped",
      freeOk: "Cart is free",
      blocked: "Aborted",
      limit: "Session purchase limit reached",
      password: "Password required \u2014 continue yourself",
      payment: "Payment or card entry required \u2014 stopped",
      captcha: "CAPTCHA detected \u2014 stopped",
      iframeIdle: "\u2014",
      iframeWaiting: "waiting for report\u2026",
      iframeOk: "reported",
      iframeMissing: "Script is not running in the cart frame \u2013 check in Tampermonkey whether checkout.playstation.com is allowed",
      none: "\u2014",
      queueLabel: "psfree queue",
      queuePause: "Pause",
      queueResume: "Resume",
      queueCancel: "Cancel"
    }
  };
  function t(lang, key) {
    return STRINGS[lang][key];
  }

  // src/notify.ts
  function notifyUser(title, text, enabled) {
    if (!enabled) return;
    try {
      if (typeof GM_notification === "function") {
        GM_notification({ title, text, timeout: 8e3 });
        return;
      }
    } catch {
    }
    try {
      GM?.notification?.({ title, text });
    } catch {
    }
  }

  // src/panel.ts
  var HOST_ID = "psn-free-checkout-host";
  function ensurePanel(handlers) {
    let host2 = document.getElementById(HOST_ID);
    if (!host2) {
      host2 = document.createElement("div");
      host2.id = HOST_ID;
      host2.style.all = "initial";
      host2.style.position = "fixed";
      host2.style.zIndex = "2147483646";
      host2.style.right = "12px";
      host2.style.bottom = "12px";
      (document.documentElement || document.body).appendChild(host2);
    }
    const shadow2 = host2.shadowRoot ?? host2.attachShadow({ mode: "open" });
    if (!shadow2.getElementById("pfc-panel")) {
      shadow2.innerHTML = panelMarkup();
      bindPanel(shadow2, handlers);
    }
    return shadow2;
  }
  function renderPanel(shadow2, settings2, session2, status, iframeStatus, iframeMissing2, queue) {
    const lang = settings2.lang;
    setText(shadow2, "pfc-title", t(lang, "title"));
    setText(shadow2, "pfc-start", t(lang, "start"));
    setText(shadow2, "pfc-stop", t(lang, "stop"));
    setText(shadow2, "pfc-lang", t(lang, "langToggle"));
    setText(shadow2, "pfc-copy", t(lang, "copyLog"));
    setText(shadow2, "pfc-token", t(lang, "copyToken"));
    setText(shadow2, "pfc-status-label", t(lang, "status"));
    setText(shadow2, "pfc-interval-label", t(lang, "interval"));
    setText(shadow2, "pfc-max-label", t(lang, "maxPurchases"));
    setText(shadow2, "pfc-count-label", t(lang, "completed"));
    setText(shadow2, "pfc-order-label", t(lang, "lastOrder"));
    setText(shadow2, "pfc-total-label", t(lang, "lastTotal"));
    setText(shadow2, "pfc-frame-label", t(lang, "cartFrame"));
    setText(shadow2, "pfc-log-label", t(lang, "log"));
    setText(shadow2, "pfc-status", status);
    setText(shadow2, "pfc-count", String(session2.purchases));
    setText(shadow2, "pfc-order", session2.lastOrderNumber || t(lang, "none"));
    setText(shadow2, "pfc-total", session2.lastTotal || t(lang, "none"));
    setText(shadow2, "pfc-frame", iframeStatus);
    const frame = shadow2.getElementById("pfc-frame");
    if (frame) frame.classList.toggle("warn", iframeMissing2);
    const interval = shadow2.getElementById("pfc-interval");
    if (interval && document.activeElement !== interval) interval.value = String(settings2.intervalSec);
    const max = shadow2.getElementById("pfc-max");
    if (max && document.activeElement !== max) max.value = String(settings2.maxPurchases);
    const log2 = shadow2.getElementById("pfc-log");
    if (log2) {
      log2.textContent = session2.log.length ? session2.log.join("\n") : t(lang, "none");
    }
    const start2 = shadow2.getElementById("pfc-start");
    const stop2 = shadow2.getElementById("pfc-stop");
    if (start2) start2.disabled = settings2.running && !session2.pausedReason;
    if (stop2) stop2.disabled = !settings2.running && !session2.pausedReason;
    const queueRow = shadow2.getElementById("pfc-queue");
    if (queueRow) {
      const active = Boolean(queue?.active);
      queueRow.hidden = !active;
      if (active && queue) {
        setText(shadow2, "pfc-queue-label", t(lang, "queueLabel"));
        setText(shadow2, "pfc-queue-text", queue.text);
        setText(shadow2, "pfc-queue-pause", queue.paused ? t(lang, "queueResume") : t(lang, "queuePause"));
        shadow2.getElementById("pfc-queue-pause")?.setAttribute("data-paused", String(queue.paused));
        setText(shadow2, "pfc-queue-cancel", t(lang, "queueCancel"));
      }
    }
  }
  function setText(shadow2, id, value) {
    const el = shadow2.getElementById(id);
    if (el) el.textContent = value;
  }
  function bindPanel(shadow2, handlers) {
    shadow2.getElementById("pfc-start")?.addEventListener("click", () => handlers.onStart());
    shadow2.getElementById("pfc-stop")?.addEventListener("click", () => handlers.onStop());
    shadow2.getElementById("pfc-lang")?.addEventListener("click", () => handlers.onLang());
    shadow2.getElementById("pfc-copy")?.addEventListener("click", () => handlers.onCopyLog());
    shadow2.getElementById("pfc-token")?.addEventListener("click", () => handlers.onCopyToken());
    shadow2.getElementById("pfc-queue-pause")?.addEventListener("click", () => {
      const btn = shadow2.getElementById("pfc-queue-pause");
      if (btn?.getAttribute("data-paused") === "true") handlers.onQueueResume();
      else handlers.onQueuePause();
    });
    shadow2.getElementById("pfc-queue-cancel")?.addEventListener("click", () => handlers.onQueueCancel());
    shadow2.getElementById("pfc-interval")?.addEventListener("change", (event) => {
      const value = Number(event.target.value);
      handlers.onInterval(value);
    });
    shadow2.getElementById("pfc-max")?.addEventListener("change", (event) => {
      const value = Number(event.target.value);
      handlers.onMaxPurchases(value);
    });
  }
  function panelMarkup() {
    return `
    <style>
      :host { all: initial; }
      #pfc-panel {
        width: 320px;
        font: 12px/1.4 system-ui, sans-serif;
        color: #f4f7fb;
        background: #0f1724;
        border: 1px solid #2b3b55;
        border-radius: 10px;
        box-shadow: 0 8px 24px rgba(0,0,0,.35);
        padding: 10px;
      }
      h1 { font-size: 13px; margin: 0 0 8px; }
      .row { display: flex; gap: 6px; margin-bottom: 6px; align-items: center; }
      .grow { flex: 1; }
      button {
        border: 0;
        border-radius: 6px;
        padding: 5px 8px;
        cursor: pointer;
        background: #2f6fed;
        color: white;
      }
      button:disabled { opacity: .45; cursor: default; }
      #pfc-stop { background: #8a3140; }
      #pfc-lang, #pfc-copy, #pfc-token, #pfc-queue-pause { background: #31425c; }
      #pfc-queue-cancel { background: #8a3140; }
      #pfc-queue { border: 1px solid #2b3b55; border-radius: 6px; padding: 6px; margin-bottom: 6px; }
      #pfc-queue[hidden] { display: none; }
      #pfc-queue-text { font-weight: 600; }
      input {
        width: 64px;
        background: #182334;
        color: #f4f7fb;
        border: 1px solid #31425c;
        border-radius: 4px;
        padding: 3px 4px;
      }
      .muted { color: #9db0c9; }
      #pfc-status { font-weight: 600; }
      #pfc-frame.warn { color: #ffb4b4; font-weight: 600; }
      #pfc-log {
        white-space: pre-wrap;
        max-height: 180px;
        overflow: auto;
        background: #0b1220;
        border-radius: 6px;
        padding: 6px;
        margin: 0;
        color: #d5deea;
      }
    </style>
    <div id="pfc-panel">
      <div class="row">
        <h1 id="pfc-title" class="grow"></h1>
        <button id="pfc-lang" type="button"></button>
      </div>
      <div class="row">
        <button id="pfc-start" type="button"></button>
        <button id="pfc-stop" type="button"></button>
        <button id="pfc-copy" type="button"></button>
      </div>
      <div class="row">
        <button id="pfc-token" type="button" class="grow"></button>
      </div>
      <div id="pfc-queue" hidden>
        <div class="row"><span class="muted" id="pfc-queue-label"></span><span id="pfc-queue-text" class="grow"></span></div>
        <div class="row">
          <button id="pfc-queue-pause" type="button"></button>
          <button id="pfc-queue-cancel" type="button"></button>
        </div>
      </div>
      <div class="row"><span class="muted" id="pfc-status-label"></span><span id="pfc-status" class="grow"></span></div>
      <div class="row"><label class="muted grow" id="pfc-interval-label"></label><input id="pfc-interval" type="number" min="15" step="1"></div>
      <div class="row"><label class="muted grow" id="pfc-max-label"></label><input id="pfc-max" type="number" min="1" step="1"></div>
      <div class="row"><span class="muted" id="pfc-count-label"></span><span id="pfc-count"></span></div>
      <div class="row"><span class="muted" id="pfc-order-label"></span><span id="pfc-order"></span></div>
      <div class="row"><span class="muted" id="pfc-total-label"></span><span id="pfc-total"></span></div>
      <div class="row"><span class="muted" id="pfc-frame-label"></span><span id="pfc-frame" class="grow"></span></div>
      <div class="muted" id="pfc-log-label"></div>
      <pre id="pfc-log"></pre>
    </div>
  `;
  }

  // src/core/queue.ts
  var HANDOFF_PREFIX = "cc-psfree=";
  var QUEUE_BATCH_SIZE = 10;
  var QUEUE_MAX_ITEMS = 2e3;
  var PRODUCT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{3,99}$/;
  var LOCALE_RE = /^[a-z]{2}-[a-z]{2}$/;
  function normalizeLocale(value) {
    if (typeof value !== "string") return null;
    const locale = value.trim().replace("_", "-").toLowerCase();
    return LOCALE_RE.test(locale) ? locale : null;
  }
  function productUrl(locale, productId) {
    return `https://store.playstation.com/${locale}/product/${encodeURIComponent(productId)}`;
  }
  function base64UrlDecode(input) {
    const clean = input.replace(/-/g, "+").replace(/_/g, "/");
    const padded = clean + "=".repeat((4 - clean.length % 4) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function readHandoffFragment(hash) {
    if (!hash) return null;
    let raw = hash.startsWith("#") ? hash.slice(1) : hash;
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
  function readHandoffFragments(hash) {
    if (!hash) return [];
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    const parts = [];
    for (const candidate of raw.split("&")) {
      if (!candidate.startsWith(HANDOFF_PREFIX)) continue;
      const part = readHandoffFragment(`#${candidate}`);
      if (part) parts.push(part);
    }
    return parts;
  }
  function stripHandoffFragment(hash) {
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    const kept = raw.split("&").filter((part) => !part.startsWith(HANDOFF_PREFIX));
    return kept.join("&");
  }
  function safeStoreUrl(value, locale, productId) {
    if (typeof value === "string") {
      try {
        const url = new URL(value);
        if (url.protocol === "https:" && url.hostname === "store.playstation.com" && url.pathname.includes(`/product/${productId}`)) {
          return `https://store.playstation.com${url.pathname}`;
        }
      } catch {
      }
    }
    return productUrl(locale, productId);
  }
  function parseHandoffPayload(json) {
    const data = JSON.parse(json);
    if (!data || typeof data !== "object") throw new Error("payload is not an object");
    if (data.v != null && data.v !== 1) throw new Error("unsupported payload version");
    const locale = normalizeLocale(data.locale) ?? "en-us";
    const region = typeof data.region === "string" ? data.region.slice(0, 8).toUpperCase() : "";
    if (!Array.isArray(data.items)) throw new Error("payload has no items");
    const seen = /* @__PURE__ */ new Set();
    const items = [];
    for (const raw of data.items) {
      let productId = "";
      let name = "";
      let storeUrl = null;
      if (typeof raw === "string") {
        productId = raw.trim();
      } else if (raw && typeof raw === "object") {
        const obj = raw;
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
  var CHUNK_TTL_MS = 30 * 60 * 1e3;
  function collectChunk(buffer, part, now = Date.now()) {
    if (part.total === 1) return { buffer: null, data: part.data };
    const id = part.id ?? "";
    let next = buffer && buffer.id === id && buffer.total === part.total && now - buffer.at < CHUNK_TTL_MS ? { ...buffer, parts: { ...buffer.parts } } : { id, total: part.total, parts: {}, at: now };
    next.parts[String(part.part)] = part.data;
    next.at = now;
    for (let i = 1; i <= part.total; i++) {
      if (typeof next.parts[String(i)] !== "string") return { buffer: next, data: null };
    }
    let joined = "";
    for (let i = 1; i <= part.total; i++) joined += next.parts[String(i)];
    return { buffer: null, data: joined };
  }
  function createQueue(payload, now = Date.now()) {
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
      updatedAt: now
    };
  }
  function parseQueueState(value) {
    if (!value || typeof value !== "object") return null;
    const q = value;
    if (!Array.isArray(q.items) || !q.items.length) return null;
    const items = q.items.filter(
      (item) => Boolean(item) && typeof item.productId === "string" && typeof item.storeUrl === "string"
    );
    if (!items.length) return null;
    const phase = q.phase === "checkout" || q.phase === "paused" ? q.phase : "adding";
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
      updatedAt: typeof q.updatedAt === "number" ? q.updatedAt : 0
    };
  }
  function applyOutcome(queue, outcome, cartCount, now = Date.now()) {
    const next = { ...queue, pending: null, pendingAt: null, updatedAt: now };
    next.index = Math.min(queue.items.length, queue.index + 1);
    if (outcome === "added") {
      next.added += 1;
      next.batchAdded += 1;
    } else if (outcome === "library") {
      next.library += 1;
    } else {
      next.skipped += 1;
    }
    const batchFull = next.batchAdded >= QUEUE_BATCH_SIZE || cartCount != null && cartCount >= QUEUE_BATCH_SIZE;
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
  function afterCheckout(queue, now = Date.now()) {
    const next = {
      ...queue,
      batchAdded: 0,
      phase: "adding",
      checkoutRequestedAt: null,
      purchasesAtCheckout: null,
      updatedAt: now
    };
    return { queue: next, next: next.index >= next.items.length ? "done" : "item" };
  }
  function queueProgress(queue) {
    return { done: Math.min(queue.index, queue.items.length), total: queue.items.length, skipped: queue.skipped };
  }
  function productIdFromPath(pathname) {
    const match = pathname.match(/\/product\/([^/?#]+)/i);
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }

  // src/queue-dom.ts
  var ADD_CART_SUBTYPES = /* @__PURE__ */ new Set(["add_to_cart"]);
  var ADD_LIBRARY_SUBTYPES = /* @__PURE__ */ new Set(["add_to_library"]);
  var OWNED_SUBTYPES = /* @__PURE__ */ new Set([
    "in_library",
    "purchased",
    "download",
    "downloaded",
    "installed"
  ]);
  var IN_CART_SUBTYPES = /* @__PURE__ */ new Set(["in_cart"]);
  var ADD_CART_LABELS = [
    "in den warenkorb",
    "zum warenkorb hinzuf\xFCgen",
    "add to cart",
    "ajouter au panier",
    "a\xF1adir al carrito",
    "agregar al carrito",
    "a\xF1adir a la cesta",
    "adicionar ao carrinho",
    "aggiungi al carrello",
    "in winkelwagen",
    "toevoegen aan winkelwagen",
    "dodaj do koszyka",
    "l\xE4gg i varukorgen",
    "l\xE6g i kurv",
    "legg i handlekurv",
    "lis\xE4\xE4 ostoskoriin",
    "do ko\u0161\xEDku",
    "prida\u0165 do ko\u0161\xEDka",
    "kos\xE1rba",
    "adaug\u0103 \xEEn co\u0219",
    "\u0432 \u043A\u043E\u0448\u043D\u0438\u0446\u0430\u0442\u0430",
    "dodaj u ko\u0161aricu",
    "\u03C0\u03C1\u03BF\u03C3\u03B8\u03AE\u03BA\u03B7 \u03C3\u03C4\u03BF \u03BA\u03B1\u03BB\u03AC\u03B8\u03B9",
    "sepete ekle",
    "\u0432 \u043A\u043E\u0440\u0437\u0438\u043D\u0443",
    "\u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0432 \u043A\u043E\u0440\u0437\u0438\u043D\u0443",
    "\u0434\u043E \u043A\u043E\u0448\u0438\u043A\u0430",
    "\u30AB\u30FC\u30C8\u306B\u5165\u308C\u308B",
    "\uC7A5\uBC14\uAD6C\uB2C8\uC5D0 \uB2F4\uAE30",
    "\u52A0\u5165\u8D2D\u7269\u8F66",
    "\u52A0\u5165\u8CFC\u7269\u8ECA",
    "\u0E43\u0E2A\u0E48\u0E23\u0E16\u0E40\u0E02\u0E47\u0E19",
    "\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E25\u0E07\u0E23\u0E16\u0E40\u0E02\u0E47\u0E19",
    "tambahkan ke keranjang",
    "tambah ke troli",
    "th\xEAm v\xE0o gi\u1ECF",
    "\u0623\u0636\u0641 \u0625\u0644\u0649 \u0627\u0644\u0639\u0631\u0628\u0629",
    "\u0625\u0636\u0627\u0641\u0629 \u0625\u0644\u0649 \u0627\u0644\u0633\u0644\u0629",
    "\u05D4\u05D5\u05E1\u05E3 \u05DC\u05E2\u05D2\u05DC\u05D4",
    "\u05D4\u05D5\u05E1\u05E4\u05D4 \u05DC\u05E2\u05D2\u05DC\u05D4"
  ];
  var ADD_LIBRARY_LABELS = [
    "zu bibliothek hinzuf\xFCgen",
    "add to library",
    "ajouter \xE0 la biblioth\xE8que",
    "a\xF1adir a la biblioteca",
    "agregar a la biblioteca",
    "adicionar \xE0 biblioteca",
    "aggiungi alla libreria",
    "toevoegen aan bibliotheek",
    "dodaj do biblioteki",
    "l\xE4gg till i biblioteket",
    "f\xF8j til bibliotek",
    "legg til i biblioteket",
    "lis\xE4\xE4 kirjastoon",
    "p\u0159idat do knihovny",
    "prida\u0165 do kni\u017Enice",
    "hozz\xE1ad\xE1s a k\xF6nyvt\xE1rhoz",
    "adaug\u0103 \xEEn bibliotec\u0103",
    "\u0434\u043E\u0431\u0430\u0432\u0438 \u0432 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0430\u0442\u0430",
    "dodaj u biblioteku",
    "\u03C0\u03C1\u03BF\u03C3\u03B8\u03AE\u03BA\u03B7 \u03C3\u03C4\u03B7 \u03B2\u03B9\u03B2\u03BB\u03B9\u03BF\u03B8\u03AE\u03BA\u03B7",
    "kitapl\u0131\u011Fa ekle",
    "\u0434\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0432 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0443",
    "\u0434\u043E \u0431\u0456\u0431\u043B\u0456\u043E\u0442\u0435\u043A\u0438",
    "\u30E9\u30A4\u30D6\u30E9\u30EA\u30FC\u306B\u8FFD\u52A0",
    "\uB77C\uC774\uBE0C\uB7EC\uB9AC\uC5D0 \uCD94\uAC00",
    "\u6DFB\u52A0\u5230\u6E38\u620F\u5E93",
    "\u65B0\u589E\u81F3\u904A\u6232\u5EAB",
    "\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E44\u0E1B\u0E22\u0E31\u0E07\u0E04\u0E25\u0E31\u0E07",
    "tambahkan ke pustaka",
    "tambah ke pustaka",
    "th\xEAm v\xE0o th\u01B0 vi\u1EC7n",
    "\u0625\u0636\u0627\u0641\u0629 \u0625\u0644\u0649 \u0627\u0644\u0645\u0643\u062A\u0628\u0629",
    "\u05D4\u05D5\u05E1\u05E3 \u05DC\u05E1\u05E4\u05E8\u05D9\u05D9\u05D4"
  ];
  var IN_CART_LABELS = [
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
    "v ko\u0161\xEDku",
    "a kos\xE1rban",
    "\xEEn co\u0219",
    "\u0432 \u043A\u043E\u0448\u043D\u0438\u0446\u0430\u0442\u0430",
    "u ko\u0161arici",
    "\u03C3\u03C4\u03BF \u03BA\u03B1\u03BB\u03AC\u03B8\u03B9",
    "sepette",
    "\u0432 \u043A\u043E\u0440\u0437\u0438\u043D\u0435",
    "\u0443 \u043A\u043E\u0448\u0438\u043A\u0443",
    "\u30AB\u30FC\u30C8\u306B\u8FFD\u52A0\u6E08\u307F",
    "\uC7A5\uBC14\uAD6C\uB2C8\uC5D0 \uC788\uC74C",
    "\u5DF2\u5728\u8D2D\u7269\u8F66",
    "\u5DF2\u5728\u8CFC\u7269\u8ECA"
  ];
  var OWNED_LABELS = [
    "in bibliothek",
    "in der bibliothek",
    "in library",
    "dans la biblioth\xE8que",
    "en la biblioteca",
    "na biblioteca",
    "nella libreria",
    "in bibliotheek",
    "w bibliotece",
    "i biblioteket",
    "kirjastossa",
    "v knihovn\u011B",
    "v kni\u017Enici",
    "a k\xF6nyvt\xE1rban",
    "\xEEn bibliotec\u0103",
    "\u0432 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0430\u0442\u0430",
    "u biblioteci",
    "\u03C3\u03C4\u03B7 \u03B2\u03B9\u03B2\u03BB\u03B9\u03BF\u03B8\u03AE\u03BA\u03B7",
    "kitapl\u0131kta",
    "\u0432 \u0431\u0438\u0431\u043B\u0438\u043E\u0442\u0435\u043A\u0435",
    "\u0443 \u0431\u0456\u0431\u043B\u0456\u043E\u0442\u0435\u0446\u0456",
    "\u30E9\u30A4\u30D6\u30E9\u30EA\u30FC\u306B\u8FFD\u52A0\u6E08\u307F",
    "\uB77C\uC774\uBE0C\uB7EC\uB9AC\uC5D0 \uC788\uC74C",
    "\u5DF2\u5728\u6E38\u620F\u5E93",
    "\u5DF2\u5728\u904A\u6232\u5EAB",
    "gekauft",
    "purchased",
    "achet\xE9",
    "comprado",
    "acquistato",
    "gekocht",
    "kupiono",
    "instalado",
    "download",
    "herunterladen",
    "herunterladen",
    "t\xE9l\xE9charger",
    "descargar",
    "scarica",
    "baixar",
    "pobierz",
    "\u0441\u043A\u0430\u0447\u0430\u0442\u044C",
    "\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9"
  ];
  function norm(text) {
    return text.replace(/\s+/g, " ").trim().toLowerCase();
  }
  function hasLabel(label, list) {
    const value = norm(label);
    return list.some((entry) => value === entry || value.startsWith(entry + " ") || value.includes(entry));
  }
  function allElementsDeep2(root = document, out = []) {
    root.querySelectorAll("*").forEach((el) => {
      out.push(el);
      const sr = el.shadowRoot;
      if (sr) allElementsDeep2(sr, out);
    });
    return out;
  }
  function textOf(el) {
    return (el?.textContent || "").replace(/\s+/g, " ").trim();
  }
  function isHidden(el) {
    let node = el;
    while (node) {
      if (node.getAttribute("aria-hidden") === "true" || node.hidden) return true;
      const root = node.getRootNode();
      node = node.parentElement ?? root.host ?? null;
    }
    return false;
  }
  function decodeAttr(value) {
    return value || "";
  }
  function attrField(el, field) {
    for (const attr of ["data-telemetry-meta", "data-track", "data-track-click"]) {
      const raw = decodeAttr(el.getAttribute(attr));
      const m = raw.match(new RegExp(`"${field}"\\s*:\\s*"([^"]*)"`));
      if (m) return m[1];
    }
    return "";
  }
  function closestQa(el, prefix) {
    let node = el;
    while (node) {
      const qa = node.getAttribute("data-qa") || "";
      if (qa.startsWith(prefix)) return node;
      const root = node.getRootNode();
      node = node.parentElement ?? root.host ?? null;
    }
    return null;
  }
  function priceNear(button) {
    const container = closestQa(button.parentElement ?? button, "mfeCtaMain") || closestQa(button.parentElement ?? button, "mfeUpsell") || button.parentElement?.parentElement?.parentElement || null;
    const scope = container ?? document;
    const candidates = allElementsDeep2(scope).filter((el) => {
      const qa = el.getAttribute("data-qa") || "";
      const tid = el.getAttribute("data-testid") || "";
      return /finalPrice$/.test(qa) || tid === "finalPrice" || /price.*final/i.test(tid);
    });
    for (const el of candidates) {
      const text = textOf(el);
      if (text) return text;
    }
    const meta = button.getAttribute("data-telemetry-meta") || "";
    const m = meta.match(/"discountPriceValue"\s*:\s*(-?\d+(?:\.\d+)?)/);
    if (m) return Number(m[1]) === 0 ? "0" : m[1];
    return null;
  }
  function classify(button, label) {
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
  function labelOf(button) {
    return [textOf(button), button.getAttribute("aria-label") || ""].filter(Boolean).join(" ").trim();
  }
  function slotHidden(el) {
    if (el.getAttribute("aria-hidden") === "true" || el.hidden) return true;
    let node = el.parentElement;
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
  function inspectProductCta(doc = document) {
    const all = allElementsDeep2(doc);
    const buttons = all.filter((el) => el.matches("button, [role='button'], a[role='button']"));
    const scored = [];
    for (const el of buttons) {
      const qa = el.getAttribute("data-qa") || "";
      if (/hiddenCta|wishlist|signin|sign-in|star-rating/i.test(qa)) continue;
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
    let chosen = scored[0]?.el ?? null;
    if (!chosen) {
      for (const el of buttons) {
        const qa = el.getAttribute("data-qa") || "";
        if (/hiddenCta|wishlist/i.test(qa) || isHidden(el)) continue;
        const label2 = labelOf(el);
        if (hasLabel(label2, ADD_CART_LABELS) || hasLabel(label2, ADD_LIBRARY_LABELS) || hasLabel(label2, IN_CART_LABELS) || hasLabel(label2, OWNED_LABELS)) {
          chosen = el;
          break;
        }
      }
    }
    if (!chosen) return null;
    const label = labelOf(chosen);
    const { kind, subType } = classify(chosen, label);
    const priceText = priceNear(chosen);
    let priceFree = null;
    if (priceText != null) {
      const parsed = parsePrice(priceText);
      priceFree = parsed.ok ? isExactlyFree(parsed) : null;
    }
    const btn = chosen;
    const disabled = Boolean(btn.disabled) || chosen.getAttribute("aria-disabled") === "true";
    return { kind, label, subType, priceText, priceFree, disabled, button: chosen };
  }
  function isProductNotFound(doc = document) {
    return Boolean(doc.querySelector('[data-qa="page-not-found"], [data-qa="error#header"]'));
  }
  function decideProductAction(doc = document) {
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
        cta
      };
    }
    if (cta.disabled) return { action: "wait", reason: "CTA disabled" };
    return { action: "click", kind: cta.kind, cta };
  }
  function addConfirmed(kind, doc = document) {
    const cta = inspectProductCta(doc);
    if (!cta) return false;
    if (kind === "add-cart") return cta.kind === "in-cart" || cta.kind === "owned";
    return cta.kind === "owned";
  }

  // src/cart-api.ts
  var CART_MUTATION_RE = /mutation\s+([A-Za-z0-9_]*(?:[Aa]dd\w*[Cc]art|[Cc]art\w*[Aa]dd)\w*)/;
  async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  function localeParts(locale) {
    const [lang, region] = locale.toLowerCase().split("-");
    return { lang: lang || "de", region: (region || "de").toUpperCase() };
  }
  async function readChihiro(locale, productId) {
    const { lang, region } = localeParts(locale);
    const url = `https://store.playstation.com/store/api/chihiro/00_09_000/container/${region}/${lang}/999/${encodeURIComponent(productId)}`;
    try {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) return null;
      const data = await res.json();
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
        contentType: data.game_contentType || ""
      };
    } catch {
      return null;
    }
  }
  async function scriptTexts() {
    const urls = Array.from(document.scripts).map((script) => script.src).filter((src) => src && /playstation\.com/.test(src));
    const texts = [];
    for (const src of urls.slice(0, 30)) {
      try {
        const res = await fetch(src, { credentials: "include" });
        if (!res.ok) continue;
        texts.push(await res.text());
      } catch {
      }
    }
    return texts;
  }
  async function findCartAddMutation(texts) {
    const sources = texts ?? await scriptTexts();
    for (const text of sources) {
      const match = text.match(CART_MUTATION_RE);
      if (!match) continue;
      const operationName = match[1];
      if (/buy|purchase|checkout/i.test(operationName)) continue;
      const start2 = text.lastIndexOf("mutation", match.index ?? 0);
      const slice = text.slice(start2 >= 0 ? start2 : match.index ?? 0, (match.index ?? 0) + 800);
      const end = slice.indexOf("}");
      const documentText = (end >= 0 ? slice.slice(0, slice.indexOf("}", end + 1) + 1) : slice).replace(/\\n/g, "\n");
      const sha256Hash = await sha256Hex(documentText);
      return { operationName, sha256Hash, document: documentText };
    }
    return null;
  }
  async function tryRemoteAdd(locale, productId) {
    const info = await readChihiro(locale, productId);
    if (!info) {
      return { ok: false, outcome: "skipped", reason: "no store page; product lookup failed" };
    }
    if (!info.free) {
      return {
        ok: false,
        outcome: "skipped",
        reason: `no store page; not free (${info.priceText ?? "price missing"})`
      };
    }
    const mutation = await findCartAddMutation();
    if (!mutation) {
      return {
        ok: false,
        outcome: "skipped",
        reason: `no store page; no add-to-cart operation in store scripts (sku ${info.skuId ?? "missing"}, price ${info.priceText})`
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
          extensions: { persistedQuery: { version: 1, sha256Hash: mutation.sha256Hash } }
        })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.errors?.length) {
        const message = body?.errors?.[0]?.message || `HTTP ${res.status}`;
        return { ok: false, outcome: "skipped", reason: `no store page; cart add failed (${message})` };
      }
      return { ok: true, outcome: "added", reason: `added via ${mutation.operationName}` };
    } catch (error) {
      return {
        ok: false,
        outcome: "skipped",
        reason: `no store page; cart add error (${error instanceof Error ? error.message : String(error)})`
      };
    }
  }

  // src/queue-runner.ts
  var host = null;
  var busy = false;
  var navigating = false;
  var lastWaitLog = "";
  var pageSeenAt = Date.now();
  var pageSeenHref = "";
  function initQueueRunner(h) {
    host = h;
  }
  function loadQueue() {
    return parseQueueState(loadQueueRaw());
  }
  function saveQueue(queue) {
    saveQueueRaw(queue);
  }
  function log(message) {
    host?.debug(`psfree: ${message}`);
  }
  function waitMs(kind) {
    const test = host?.testHarness() ?? false;
    if (kind === "cta") return test ? 2500 : 15e3;
    if (kind === "result") return test ? 2500 : 1e4;
    return test ? 8e3 : 12e4;
  }
  var OPEN_COUNT_KEY = "psn-free-checkout-psfree-open-count";
  function openCount(productId) {
    const raw = readSession(OPEN_COUNT_KEY) || "";
    const [id, count] = raw.split("|");
    if (id !== productId) return 0;
    const n = Number(count);
    return Number.isFinite(n) ? n : 0;
  }
  function bumpOpenCount(productId) {
    const next = openCount(productId) + 1;
    writeSession(OPEN_COUNT_KEY, `${productId}|${next}`);
    return next;
  }
  function go(url, productId) {
    navigating = true;
    if (productId) writeSession(NAV_KEY, productId);
    location.assign(url);
  }
  function latestUrl(locale) {
    return `https://store.playstation.com/${locale}/pages/latest`;
  }
  var CAPTURE_TTL_MS = 2 * 60 * 60 * 1e3;
  function capturedHandoffHash() {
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
  function consumeHandoffFragment() {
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
    }
    const stored = loadQueueChunksRaw();
    const buffer = stored && typeof stored === "object" ? stored : null;
    let nextBuffer = buffer;
    let data = null;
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
      }
    } catch (error) {
      log(`handoff ignored: ${error instanceof Error ? error.message : String(error)}`);
    }
    host?.refreshPanel();
    return true;
  }
  function queuePanelInfo() {
    const queue = loadQueue();
    if (!queue) return { active: false, paused: false, text: "" };
    const p = queueProgress(queue);
    const de = (host?.lang() ?? "de") === "de";
    const state = queue.phase === "paused" ? de ? " \xB7 pausiert" : " \xB7 paused" : queue.phase === "checkout" ? de ? " \xB7 Checkout" : " \xB7 checkout" : "";
    const text = de ? `${p.done} von ${p.total} \xB7 \xFCbersprungen: ${p.skipped}${state}` : `${p.done} of ${p.total} \xB7 skipped: ${p.skipped}${state}`;
    return { active: true, paused: queue.phase === "paused", text };
  }
  function pauseQueue() {
    const queue = loadQueue();
    if (!queue || queue.phase === "paused") return;
    saveQueue({ ...queue, phase: "paused", updatedAt: Date.now() });
    log("queue paused");
    host?.refreshPanel();
  }
  function resumeQueue() {
    const queue = loadQueue();
    if (!queue || queue.phase !== "paused") return;
    const phase = queue.checkoutRequestedAt != null || queue.batchAdded > 0 && queue.index >= queue.items.length ? "checkout" : "adding";
    saveQueue({ ...queue, phase, updatedAt: Date.now() });
    log("queue resumed");
    if (phase === "checkout") host?.setRunning(true);
    host?.refreshPanel();
    void queueTick();
  }
  function cancelQueue() {
    if (!loadQueue()) return;
    saveQueue(null);
    saveQueueChunksRaw(null);
    log("queue cancelled and cleared");
    host?.refreshPanel();
  }
  function finishQueue(queue, reason) {
    log(
      `queue finished (${reason}): ${queue.items.length} items, added to cart ${queue.added}, added to library ${queue.library}, skipped ${queue.skipped}, checkouts ${queue.checkouts}`
    );
    saveQueue(null);
    host?.refreshPanel();
  }
  function currentItemUrl(queue) {
    const item = queue.items[queue.index];
    return item ? item.storeUrl : null;
  }
  function onItemPage(queue) {
    const item = queue.items[queue.index];
    if (!item) return false;
    const id = productIdFromPath(location.pathname);
    if (id != null && id.toUpperCase() === item.productId.toUpperCase()) return true;
    const nav = readSession(NAV_KEY);
    if (nav && nav.toUpperCase() === item.productId.toUpperCase() && /\/concept\//i.test(location.pathname)) return true;
    if (nav && nav.toUpperCase() === item.productId.toUpperCase() && /\/error\/?$/i.test(location.pathname)) return true;
    const errorId = new URLSearchParams(location.search).get("productId");
    if (errorId && errorId.toUpperCase() === item.productId.toUpperCase()) return true;
    return false;
  }
  async function finishItem(queue, outcome, note) {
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
  async function beginCheckout(queue) {
    if (!host) return;
    if (host.purchases() >= host.maxPurchases()) {
      saveQueue({ ...queue, phase: "paused" });
      log("queue paused: max purchases limit reached");
      host.refreshPanel();
      return;
    }
    const next = {
      ...queue,
      phase: "checkout",
      checkoutRequestedAt: Date.now(),
      purchasesAtCheckout: host.purchases()
    };
    saveQueue(next);
    host.setRunning(true);
    log(`batch ready (${queue.batchAdded} added) -> opening cart for free-only checkout`);
    host.refreshPanel();
    if (!findCartIframe() && !/\/pages\/latest/.test(location.pathname)) {
      go(latestUrl(queue.locale));
    }
  }
  function isErrorLanding() {
    return /\/error\/?$/i.test(location.pathname) || isProductNotFound();
  }
  async function handleMissingStorePage(queue) {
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
  async function processItemPage(queue) {
    const item = queue.items[queue.index];
    if (!item) return;
    if (pageSeenHref !== location.href) {
      pageSeenHref = location.href;
      pageSeenAt = Date.now();
    }
    if (queue.pending === item.productId) {
      const kind = pendingKind(item.productId);
      const count = readHeaderCartCount();
      const before2 = pendingCount(item.productId);
      const confirmed = addConfirmed(kind) || kind === "add-cart" && count != null && before2 != null && count > before2;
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
  var PENDING_KIND_KEY = "psn-free-checkout-psfree-pending-kind";
  var PENDING_COUNT_KEY = "psn-free-checkout-psfree-pending-count";
  var NAV_KEY = "psn-free-checkout-psfree-nav";
  function readSession(key) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function writeSession(key, value) {
    try {
      if (value == null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch {
    }
  }
  function rememberPending(productId, kind, count) {
    writeSession(PENDING_KIND_KEY, `${productId}|${kind}`);
    writeSession(PENDING_COUNT_KEY, count == null ? null : `${productId}|${count}`);
  }
  function pendingKind(productId) {
    const raw = readSession(PENDING_KIND_KEY) || "";
    const [id, kind] = raw.split("|");
    if (id === productId && kind === "add-library") return "add-library";
    return "add-cart";
  }
  function pendingCount(productId) {
    const raw = readSession(PENDING_COUNT_KEY) || "";
    const [id, count] = raw.split("|");
    if (id !== productId || count == null || count === "") return null;
    const n = Number(count);
    return Number.isFinite(n) ? n : null;
  }
  async function checkoutTick(queue) {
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
  async function queueTick() {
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

  // src/runtime.ts
  var settings = loadSettings();
  var session = loadSession();
  var timer = null;
  var busy2 = false;
  var shadow = null;
  var purchaseClicked = false;
  var heartbeatTimer = null;
  var sharedWatchStarted = false;
  var sawCartIframe = false;
  var cartErrorLatched = null;
  var cartErrorSignalId = null;
  var errorReloading = false;
  var frameUnloading = false;
  var frameStartedAt = Date.now();
  var cooldownLoggedFor = null;
  var storageErrorLoggedFor = null;
  var lastStoreUrl = null;
  var frameId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  function isTopWindow() {
    try {
      return window.top === window;
    } catch {
      return true;
    }
  }
  function isTestHarness() {
    try {
      return window.__PSN_FREE_CHECKOUT_TEST__ === true;
    } catch {
      return false;
    }
  }
  function isStoreHost() {
    return location.hostname === STORE_HOST || isTestHarness();
  }
  function isCheckoutHost() {
    return location.hostname === CHECKOUT_HOST || isTestHarness();
  }
  function isCartIframe() {
    if (isTopWindow()) return false;
    if (!isCheckoutHost()) return false;
    return /\/cart\b/i.test(location.pathname) || /\/unified\/cart\b/i.test(location.pathname);
  }
  function isErrorIframe() {
    return !isTopWindow() && isCheckoutHost() && isCheckoutErrorPath(location.pathname);
  }
  function frameRole() {
    if (isErrorIframe()) return "iframe-cart-error";
    if (isCartIframe()) return "iframe-cart";
    if (isTopWindow() && isCheckoutHost() && isOrderConfirmationPage()) return "top-confirmation";
    if (isTopWindow() && isStoreHost()) return "top-store";
    if (isTopWindow() && isCheckoutHost()) return "top-checkout";
    return isTopWindow() ? "top-other" : "iframe-other";
  }
  function cartWaitMs() {
    return isTestHarness() ? 4e3 : 2e4;
  }
  function buttonWaitMs() {
    return isTestHarness() ? 2e3 : 5e3;
  }
  function confirmWaitMs() {
    return isTestHarness() ? 4e3 : 2e4;
  }
  function cartStuckMs() {
    return isTestHarness() ? 2500 : 25e3;
  }
  function heartbeatTimeoutMs() {
    return isTestHarness() ? 3e3 : IFRAME_HEARTBEAT_TIMEOUT_MS;
  }
  function debug(message) {
    console.log(`[PFC] ${message}`);
    session = pushLog(loadSession(), `[PFC] ${message}`);
    refreshPanel();
  }
  function refreshPanel() {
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
      isTopWindow() && isStoreHost() ? queuePanelInfo() : void 0
    );
  }
  function localizeReason(reason, lang) {
    if (lang === "en") return reason;
    return reason.replace(/^cart is empty$/, "Warenkorb ist leer").replace(/^cart mentions a subscription$/, "Warenkorb erw\xE4hnt ein Abonnement").replace(/^no line-item prices found$/, "Keine Artikelpreise gefunden").replace(/^order total could not be found$/, "Bestellsumme nicht gefunden").replace(/^order total could not be parsed: /, "Bestellsumme nicht lesbar: ").replace(/^order total is negative /, "Bestellsumme ist negativ ").replace(/^order total is not zero /, "Bestellsumme ist nicht null ").replace(/^line item (\d+) price could not be parsed: /, "Artikel $1: Preis nicht lesbar: ").replace(/^line item (\d+) is negative /, "Artikel $1 ist negativ ").replace(/^line item (\d+) is not free /, "Artikel $1 ist nicht kostenlos ");
  }
  function currentStatus() {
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
      heartbeatTimeoutMs()
    );
  }
  function iframeMissing() {
    return isTopWindow() && isStoreHost() && currentIframeState() === "missing";
  }
  function iframeStatusText() {
    const lang = settings.lang;
    const state = isTopWindow() && isStoreHost() ? currentIframeState() : "idle";
    if (state === "ok") return t(lang, "iframeOk");
    if (state === "waiting") return t(lang, "iframeWaiting");
    if (state === "missing") return t(lang, "iframeMissing");
    return t(lang, "iframeIdle");
  }
  function pauseAuto(reason) {
    settings = { ...loadSettings(), running: false };
    session = { ...loadSession(), pausedReason: reason, consecutiveErrors: 0, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    debug(`${t(settings.lang, "blocked")}: ${localizeReason(reason, settings.lang)}`);
    notifyUser(t(settings.lang, "title"), localizeReason(reason, settings.lang), settings.notifications);
    refreshPanel();
  }
  function schedule(delayMs) {
    if (timer != null) window.clearTimeout(timer);
    settings = loadSettings();
    if (!settings.running) return;
    const wait2 = delayMs ?? (isTestHarness() ? 350 : nextWaitMs(settings.intervalSec, loadSession().consecutiveErrors));
    timer = window.setTimeout(() => {
      void tick();
    }, wait2);
  }
  async function tick() {
    settings = loadSettings();
    session = loadSession();
    if (!settings.running || busy2) {
      schedule();
      return;
    }
    busy2 = true;
    try {
      await runCycle();
    } catch (error) {
      session = { ...loadSession(), consecutiveErrors: loadSession().consecutiveErrors + 1 };
      saveSession(session);
      debug(`Fehler: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy2 = false;
      schedule();
    }
  }
  async function runCycle() {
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
  function readReloadMark() {
    try {
      return sessionStorage.getItem(ZERO_RELOAD_KEY);
    } catch {
      return null;
    }
  }
  function clearReloadMark() {
    try {
      sessionStorage.removeItem(ZERO_RELOAD_KEY);
    } catch {
    }
  }
  function checkoutIframePresent() {
    return Boolean(document.querySelector('iframe[src*="checkout.playstation.com"], iframe[src*="/unified/cart"]'));
  }
  function handleZeroOrUnreadableCount(count) {
    const justReloaded = isFreshReloadMark(readReloadMark(), Date.now());
    clearReloadMark();
    const inProgress = checkoutIframePresent() || findCartIframe() != null || loadCartOpenedAt() != null || loadSession().purchaseClickedAt != null;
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
      canMark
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
  function rememberStoreUrl() {
    if (isTopWindow() && isStoreHost() && !isStoreCartPath(location.pathname)) {
      lastStoreUrl = location.href;
    }
  }
  function checkoutFrames() {
    return Array.from(
      document.querySelectorAll(
        'iframe[src*="checkout.playstation.com"], iframe[src*="/unified/cart"]'
      )
    ).filter((frame) => Boolean(frame.getAttribute("src")));
  }
  function purchaseRecentlySubmitted() {
    if (purchaseClicked) return true;
    const at = loadSession().purchaseClickedAt;
    return at != null && Date.now() - at < confirmWaitMs();
  }
  function requestCartErrorReload(text) {
    if (frameUnloading || !loadSettings().running) return;
    if (purchaseRecentlySubmitted()) return;
    const first = cartErrorLatched == null;
    if (first) {
      cartErrorLatched = text.slice(0, 200);
      cartErrorSignalId = `${frameId}-${Date.now()}`;
    }
    const existing = loadCartError();
    if (!existing || existing.id !== cartErrorSignalId) {
      const signal = {
        id: cartErrorSignalId,
        at: Date.now(),
        action: "cart error -> reload",
        text: cartErrorLatched,
        sessionId: loadSession().sessionId,
        frameStartedAt
      };
      saveCartError(signal);
      if (first) debug(`cart error detected: ${cartErrorLatched} -> reload`);
      else debug(`cart error signaled: ${cartErrorLatched} -> reload`);
    }
  }
  function stopOnCartError() {
    if (purchaseRecentlySubmitted()) return cartErrorLatched != null;
    if (isOrderConfirmationPage()) return false;
    if (!loadSettings().running) {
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
  function recoveryStoreUrl(frames) {
    if (!isStoreCartPath(location.pathname)) return null;
    const candidates = [];
    if (lastStoreUrl) candidates.push(lastStoreUrl);
    for (const frame of frames) {
      try {
        const host2 = new URL(frame.src, location.href).searchParams.get("hostUrl");
        if (host2) candidates.push(host2);
      } catch {
      }
    }
    for (const candidate of candidates) {
      try {
        const url = new URL(candidate, location.href);
        if (url.origin === location.origin && !isStoreCartPath(url.pathname)) return url.href;
      } catch {
      }
    }
    const locale = storeLocalePath();
    return `${location.origin}${locale ? "/" + locale : ""}${STORE_LATEST_PATH}`;
  }
  function lastErrorReload() {
    let local = null;
    try {
      const raw = Number(sessionStorage.getItem(ERROR_RELOAD_KEY));
      if (Number.isFinite(raw) && raw > 0) local = raw;
    } catch {
    }
    const shared = loadLastCartErrorReload();
    if (local == null) return shared;
    if (shared == null) return local;
    return Math.max(local, shared);
  }
  function requestStuckReload(reason) {
    if (!loadSettings().running || purchaseRecentlySubmitted() || errorReloading) return;
    if (loadCartError()) {
      processCartErrorSignal();
      return;
    }
    const openedAt = loadCartOpenedAt() ?? Date.now();
    debug(`${reason} (open ${Math.round((Date.now() - openedAt) / 1e3)} s) -> reload`);
    saveCartError({
      id: `stuck-${Date.now()}`,
      at: Date.now(),
      action: "cart error -> reload",
      text: reason,
      sessionId: loadSession().sessionId
    });
    processCartErrorSignal();
  }
  function maybeReloadStuckCart(extraReason) {
    if (!loadSettings().running || purchaseRecentlySubmitted() || errorReloading) return false;
    const openedAt = loadCartOpenedAt();
    if (openedAt == null) return false;
    if (Date.now() - openedAt <= cartStuckMs()) return false;
    requestStuckReload(extraReason || "cart stuck");
    return errorReloading || loadCartError() != null;
  }
  function processCartErrorSignal() {
    if (errorReloading) return true;
    if (!isTopWindow() || !isStoreHost() || !loadSettings().running) return false;
    let frames = checkoutFrames();
    let signal = loadCartError();
    if (!signal) {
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
        sessionId: loadSession().sessionId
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
    const previousReload = lastErrorReload();
    if (previousReload != null && signal.frameStartedAt != null && signal.frameStartedAt <= previousReload) {
      saveCartError(null);
      debug("stale cart error signal discarded");
      return false;
    }
    if (!frames.length) return false;
    if (purchaseRecentlySubmitted() || isOrderConfirmationPage()) return false;
    const now = Date.now();
    const waitMs2 = errorReloadWaitMs(lastErrorReload(), now);
    if (waitMs2 > 0) {
      if (cooldownLoggedFor !== signal.id) {
        cooldownLoggedFor = signal.id;
        debug(`cart error reload delayed: cooldown, ${Math.ceil(waitMs2 / 1e3)} s remaining`);
      }
      return true;
    }
    let persisted = false;
    try {
      sessionStorage.setItem(ERROR_RELOAD_KEY, String(now));
      persisted = sessionStorage.getItem(ERROR_RELOAD_KEY) === String(now);
    } catch {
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
  function handleStoreTop() {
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
        heartbeatTimeoutMs()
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
  function describePrices(itemPriceTexts, totalText) {
    debug(`tiles found=${cartTiles().length}`);
    itemPriceTexts.forEach((text, index) => {
      const parsed = parsePrice(text);
      debug(
        parsed.ok ? `item ${index + 1} price "${text}" -> ${parsed.amount}` : `item ${index + 1} price "${text}" unparsed: ${parsed.reason}`
      );
    });
    if (totalText == null) {
      debug("total missing from payment-summary-total-line");
      return;
    }
    const total = parsePrice(totalText);
    debug(total.ok ? `total "${totalText}" -> ${total.amount}` : `total "${totalText}" unparsed: ${total.reason}`);
  }
  async function pollUntil(label, timeoutMs, check) {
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
  async function handleCartFrame() {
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
        `cart not ready: tiles=${cartTiles().length} prices=${collectItemPriceTexts().length} total=${collectTotalText() ?? "null"}`
      );
      debug(describeTotalArea());
      requestCartErrorReload(
        `cart tiles did not load within ${cartWaitMs()} ms (tiles=${cartTiles().length})`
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
      cartText: collectCartItemText()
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
      cartText: collectCartItemText()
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
      `consent found=${consentBefore.found} checked=${consentBefore.checked} ids=${consentBefore.ids.join(",") || "none"}`
    );
    const tickResult = tickConsentCheckboxes();
    debug(
      `consent click: found=${tickResult.found} already=${tickResult.alreadyChecked} clicked=${tickResult.clicked} labelClicked=${tickResult.labelClicked} checkedAfter=${tickResult.checkedAfter}`
    );
    const enabled = await pollUntil("purchase button enabled", buttonWaitMs(), () => findPurchaseButton() != null);
    const buttonState = inspectPurchaseButton();
    debug(
      `purchase button found=${buttonState.found} disabled=${buttonState.disabled} visible=${buttonState.visible} label="${buttonState.label}"`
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
      cartText: collectCartItemText()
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
      pauseAuto("Kaufschaltfl\xE4che ist gesperrt");
      return;
    }
    debug("purchase click done");
    await waitForConfirmationOrBlocker();
  }
  function stopBeforeCartClick() {
    if (stopOnCartError()) return true;
    if (!loadSettings().running) {
      debug("auto mode is off -> no click");
      return true;
    }
    return false;
  }
  function recoverFromErrorAfterPurchase() {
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
  async function waitForConfirmationOrBlocker() {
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
        pauseAuto(t(settings.lang, blocker));
        return;
      }
      if (recoverFromErrorAfterPurchase()) return;
      await wait(isTestHarness() ? 80 : 250);
    }
    debug(
      `timeout: no confirmation URL /post-purchase/order-confirmation/ and no data-qa=order-confirmation-greeting after ${timeoutMs} ms`
    );
  }
  function handleConfirmation() {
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
        consecutiveErrors: 0
      };
      saveSession(session);
      debug(`Gratis-Checkout abgeschlossen (${session.purchases}), Bestellung ${orderNumber}`);
    } else {
      debug(`order ${orderNumber || "missing"} already counted or empty`);
    }
    const locale = storeLocalePath();
    const target = readRedirectUrl() || (locale ? `https://store.playstation.com/${locale}${STORE_LATEST_PATH}` : "https://store.playstation.com/");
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
  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }
  function start() {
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
  function stop() {
    if (isTopWindow() && isStoreHost()) pauseQueue();
    settings = { ...loadSettings(), running: false };
    session = { ...loadSession(), pausedReason: null, purchaseClickedAt: null };
    saveSettings(settings);
    saveSession(session);
    if (timer != null) window.clearTimeout(timer);
    timer = null;
    debug(t(settings.lang, "stopped"));
  }
  async function copyLog() {
    const text = loadLog().join("\n");
    try {
      await navigator.clipboard.writeText(text);
      debug(t(loadSettings().lang, "copied"));
    } catch (error) {
      debug(`copy log failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  function pickPdccws(cookies) {
    if (!Array.isArray(cookies)) return null;
    const hit = cookies.find((c) => c && c.name === "pdccws_p");
    if (hit && typeof hit.value === "string" && hit.value) return hit.value;
    return null;
  }
  async function gmCookieList(details) {
    const g = globalThis;
    if (g.GM_cookie && typeof g.GM_cookie.list === "function") {
      return await new Promise((resolve) => {
        try {
          g.GM_cookie.list(details, (cookies, err) => {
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
  async function readPdccwsToken() {
    const g = globalThis;
    const hasGmCookie = Boolean(
      g.GM_cookie && typeof g.GM_cookie.list === "function" || g.GM && g.GM.cookie && typeof g.GM.cookie.list === "function"
    );
    if (!hasGmCookie) {
      debug("token: no GM_cookie API (Tampermonkey Cookie-Zugriff n\xF6tig)");
    }
    const queries = [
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
      { name: "pdccws_p" }
    ];
    let anyCookies = 0;
    const seenNames = /* @__PURE__ */ new Set();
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
          how: `GM_cookie ${JSON.stringify(details)} len=${token.length} httpOnly=${http === true}`
        };
      }
    }
    debug(
      `token: GM_cookie scanned ${queries.length} targets, ${anyCookies} cookies, names=${[...seenNames].slice(0, 30).join(",") || "(empty)"}`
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
      how: hasGmCookie ? anyCookies ? "GM_cookie has cookies but no pdccws_p (often httpOnly needs Tampermonkey Beta)" : "GM_cookie empty (often httpOnly needs Tampermonkey Beta, or open www.playstation.com signed in)" : "no API"
    };
  }
  function writeClipboard(text) {
    const g = globalThis;
    if (typeof g.GM_setClipboard === "function") {
      try {
        g.GM_setClipboard(text, "text");
        return true;
      } catch {
        try {
          g.GM_setClipboard(text);
          return true;
        } catch {
        }
      }
    }
    if (g.GM && typeof g.GM.setClipboard === "function") {
      try {
        g.GM.setClipboard(text);
        return true;
      } catch {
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
    }
    return false;
  }
  async function copyToken() {
    const lang = loadSettings().lang;
    debug("token: reading pdccws_p \u2026");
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
      debug("token copy failed \u2014 Zwischenablage blockiert");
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
      debug("token copy failed \u2014 Zwischenablage blockiert");
    }
  }
  function startSharedWatch(onChange) {
    if (sharedWatchStarted) return;
    sharedWatchStarted = true;
    watchSharedState(onChange);
  }
  function startIframeHeartbeat() {
    writeIframeHeartbeat(location.href);
    if (heartbeatTimer != null) return;
    heartbeatTimer = window.setInterval(() => {
      writeIframeHeartbeat(location.href);
    }, 2e3);
  }
  function boot() {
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
        testHarness: isTestHarness
      });
      consumeHandoffFragment();
      window.addEventListener("hashchange", () => {
        consumeHandoffFragment();
        void queueTick();
      });
      window.setInterval(() => {
        void queueTick();
      }, isTestHarness() ? 200 : 1e3);
      void queueTick();
    }
    debug(`loaded in ${frame} ${location.href}`);
    debug(`frame role=${frameRole()} auto=${settings.running ? "on" : "off"}`);
    if (isCartIframe() || !isTopWindow() && isCheckoutHost()) {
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
        }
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
      }, 1e3);
    }
    if (isCartIframe()) {
      startSharedWatch(() => {
        settings = loadSettings();
        if (settings.running && timer == null && !busy2) {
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
      }, isTestHarness() ? 150 : 1e3);
    }
    if (settings.running) schedule(isTestHarness() ? 200 : 700);
  }

  // src/main.ts
  captureHandoffEarly();
  boot();
})();
