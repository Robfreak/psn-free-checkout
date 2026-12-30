import {
  DEFAULT_INTERVAL_SEC,
  DEFAULT_MAX_PURCHASES,
  clampIntervalSec,
  clampMaxPurchases,
} from "./core/timing";
import type { Lang } from "./i18n";
import { parseCartErrorSignal, type CartErrorSignal } from "./core/cart-error";

export const STORAGE_KEY = "psn-free-checkout-v1";
export const RUNTIME_KEY = "psn-free-checkout-runtime-v1";
export const LOG_KEY = "psn-free-checkout-log-v1";
export const HEARTBEAT_KEY = "psn-free-checkout-iframe-heartbeat-v1";
export const CART_ERROR_KEY = "psn-free-checkout-cart-error-v1";
export const CART_ERROR_RELOAD_KEY = "psn-free-checkout-cart-error-reload-v1";
export const CART_OPENED_KEY = "psn-free-checkout-cart-opened-v1";
export const SESSION_MARK = "psn-free-checkout-session-mark";
export const LOG_LIMIT = 250;
export const QUEUE_KEY = "psn-free-checkout-psfree-queue-v1";
export const QUEUE_CHUNKS_KEY = "psn-free-checkout-psfree-chunks-v1";
export const HANDOFF_CAPTURE_KEY = "psn-free-checkout-psfree-handoff-v1";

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

export interface IframeHeartbeat {
  at: number;
  href: string;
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
    return JSON.parse(raw) as T;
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
    maxPurchases: clampMaxPurchases(
      Number(
        // Old default was 50; bump saved installs to the new default of 1500.
        Number(src.maxPurchases) === 50
          ? DEFAULT_MAX_PURCHASES
          : (src.maxPurchases ?? DEFAULT_MAX_PURCHASES),
      ),
    ),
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
    log: loadLog(),
    consecutiveErrors: Number(stored.consecutiveErrors) || 0,
    purchaseClickedAt: stored.purchaseClickedAt ?? null,
  };
}

export function saveSession(session: SessionState): void {
  const { log: _log, ...rest } = session;
  writeShared(RUNTIME_KEY, rest);
}

export function loadLog(): string[] {
  const stored = readShared<unknown>(LOG_KEY, []);
  return Array.isArray(stored) ? stored.filter((line) => typeof line === "string").slice(-LOG_LIMIT) : [];
}

export function appendLog(message: string): string[] {
  const stamp = new Date().toLocaleTimeString();
  const entry = `${stamp} ${message}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const next = [...loadLog(), entry].slice(-LOG_LIMIT);
    writeShared(LOG_KEY, next);
    const verify = loadLog();
    if (verify.includes(entry)) return verify;
  }
  return loadLog();
}

export function clearLog(): void {
  writeShared(LOG_KEY, []);
}

export function pushLog(session: SessionState, message: string): SessionState {
  return { ...session, log: appendLog(message) };
}

export function writeIframeHeartbeat(href: string): void {
  writeShared(HEARTBEAT_KEY, { at: Date.now(), href } satisfies IframeHeartbeat);
}

export function loadIframeHeartbeat(): IframeHeartbeat | null {
  const stored = readShared<Partial<IframeHeartbeat> | null>(HEARTBEAT_KEY, null);
  if (!stored || typeof stored.at !== "number") return null;
  return { at: stored.at, href: typeof stored.href === "string" ? stored.href : "" };
}

export function loadCartError(): CartErrorSignal | null {
  return parseCartErrorSignal(readShared<unknown>(CART_ERROR_KEY, null));
}

export function saveCartError(signal: CartErrorSignal | null): void {
  writeShared(CART_ERROR_KEY, signal);
}

export function loadLastCartErrorReload(): number | null {
  const value = readShared<number | null>(CART_ERROR_RELOAD_KEY, null);
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function saveLastCartErrorReload(at: number): void {
  writeShared(CART_ERROR_RELOAD_KEY, at);
}

export function markCartOpened(at = Date.now()): number {
  const current = loadCartOpenedAt();
  if (current != null) return current;
  writeShared(CART_OPENED_KEY, at);
  return at;
}

export function loadCartOpenedAt(): number | null {
  const stored = readShared<number | null>(CART_OPENED_KEY, null);
  return typeof stored === "number" ? stored : null;
}

export function clearCartOpened(): void {
  writeShared(CART_OPENED_KEY, null);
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
  clearLog();
  clearCartOpened();
  return fresh;
}

export function watchSharedState(onChange: () => void): void {
  try {
    if (typeof GM_addValueChangeListener === "function") {
      for (const key of [RUNTIME_KEY, STORAGE_KEY, LOG_KEY, HEARTBEAT_KEY, CART_OPENED_KEY, CART_ERROR_KEY]) {
        GM_addValueChangeListener(key, () => onChange());
      }
    }
  } catch {
    /* polling covers managers without this API */
  }
  window.setInterval(onChange, 1000);
}

/** psfree handoff queue (shared GM storage so it survives navigation between product pages). */
export function loadQueueRaw(): unknown {
  return readShared<unknown>(QUEUE_KEY, null);
}

export function saveQueueRaw(value: unknown): void {
  writeShared(QUEUE_KEY, value);
}

export function loadQueueChunksRaw(): unknown {
  return readShared<unknown>(QUEUE_CHUNKS_KEY, null);
}

export function saveQueueChunksRaw(value: unknown): void {
  writeShared(QUEUE_CHUNKS_KEY, value);
}

export function loadHandoffCaptureRaw(): unknown {
  return readShared<unknown>(HANDOFF_CAPTURE_KEY, null);
}

export function saveHandoffCaptureRaw(value: unknown): void {
  writeShared(HANDOFF_CAPTURE_KEY, value);
}
