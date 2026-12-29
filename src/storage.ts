import {
  DEFAULT_INTERVAL_SEC,
  DEFAULT_MAX_PURCHASES,
  clampIntervalSec,
  clampMaxPurchases,
} from "./core/timing";
import type { Lang } from "./i18n";

export const STORAGE_KEY = "psn-free-checkout-v1";
export const RUNTIME_KEY = "psn-free-checkout-runtime-v1";
export const SESSION_MARK = "psn-free-checkout-session-mark";

export interface Settings {
  lang: Lang;
  intervalSec: number;
  maxPurchases: number;
  running: boolean;
  notifications: boolean;
}

export interface SessionState {
  sessionId: string;
  purchases: number;
  pausedReason: string | null;
  lastTotal: string | null;
  lastOrderNumber: string | null;
  countedOrders: string[];
  log: string[];
  consecutiveErrors: number;
  purchaseClickedAt: number | null;
}

declare function GM_getValue<T>(key: string, fallback: T): T;
declare function GM_setValue(key: string, value: unknown): void;
declare function GM_addValueChangeListener(
  key: string,
  listener: (key: string, oldValue: unknown, newValue: unknown, remote: boolean) => void,
): void;

export const DEFAULT_SETTINGS: Settings = {
  lang: "de",
  intervalSec: DEFAULT_INTERVAL_SEC,
  maxPurchases: DEFAULT_MAX_PURCHASES,
  running: false,
  notifications: true,
};

export function emptySession(sessionId = ""): SessionState {
  return {
    sessionId,
    purchases: 0,
    pausedReason: null,
    lastTotal: null,
    lastOrderNumber: null,
    countedOrders: [],
    log: [],
    consecutiveErrors: 0,
    purchaseClickedAt: null,
  };
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) } as T;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

function readShared<T>(key: string, fallback: T): T {
  try {
    if (typeof GM_getValue === "function") {
      const value = GM_getValue(key, fallback) as T;
      return value == null ? fallback : value;
    }
  } catch {
    /* fall through */
  }
  return readLocal(key, fallback);
}

function writeShared(key: string, value: unknown): void {
  try {
    if (typeof GM_setValue === "function") GM_setValue(key, value);
  } catch {
    /* fall through */
  }
  writeLocal(key, value);
}

export function loadSettings(): Settings {
  return normalizeSettings(readShared<Partial<Settings>>(STORAGE_KEY, {}));
}

export function saveSettings(settings: Settings): void {
  writeShared(STORAGE_KEY, normalizeSettings(settings));
}

export function normalizeSettings(input: Partial<Settings> | null | undefined): Settings {
  const src = input ?? {};
  return {
    lang: src.lang === "en" ? "en" : "de",
    intervalSec: clampIntervalSec(Number(src.intervalSec ?? DEFAULT_INTERVAL_SEC)),
    maxPurchases: clampMaxPurchases(Number(src.maxPurchases ?? DEFAULT_MAX_PURCHASES)),
    running: src.running === true,
    notifications: src.notifications !== false,
  };
}

export function loadSession(): SessionState {
  const stored = readShared<Partial<SessionState>>(RUNTIME_KEY, emptySession());
  return {
    ...emptySession(stored.sessionId || ""),
    ...stored,
    purchases: Number(stored.purchases) || 0,
    countedOrders: Array.isArray(stored.countedOrders) ? stored.countedOrders : [],
    log: Array.isArray(stored.log) ? stored.log.slice(-20) : [],
    consecutiveErrors: Number(stored.consecutiveErrors) || 0,
    purchaseClickedAt: stored.purchaseClickedAt ?? null,
  };
}

export function saveSession(session: SessionState): void {
  writeShared(RUNTIME_KEY, { ...session, log: session.log.slice(-20) });
}

export function pushLog(session: SessionState, message: string): SessionState {
  const stamp = new Date().toLocaleTimeString();
  const log = [...session.log, `${stamp} ${message}`].slice(-20);
  return { ...session, log };
}

/** New browser session on the store origin resets the purchase counter. */
export function resetSessionIfNewStoreVisit(): SessionState {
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
    /* ignore */
  }
  const fresh = emptySession(sessionId);
  saveSession(fresh);
  return fresh;
}

export function watchSharedState(onChange: () => void): void {
  try {
    if (typeof GM_addValueChangeListener === "function") {
      GM_addValueChangeListener(RUNTIME_KEY, () => onChange());
      GM_addValueChangeListener(STORAGE_KEY, () => onChange());
    }
  } catch {
    /* polling in the top frame covers managers without this API */
  }
  window.setInterval(onChange, 1000);
}
