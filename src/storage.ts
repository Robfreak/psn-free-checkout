import {
  DEFAULT_INTERVAL_SEC,
  DEFAULT_MAX_PURCHASES,
  clampIntervalSec,
  clampMaxPurchases,
} from "./core/timing";
import type { Lang } from "./i18n";

export const STORAGE_KEY = "psn-free-checkout-v1";
export const SESSION_KEY = "psn-free-checkout-session-v1";

export interface Settings {
  lang: Lang;
  intervalSec: number;
  maxPurchases: number;
  running: boolean;
  notifications: boolean;
}

export interface SessionState {
  purchases: number;
  pausedReason: string | null;
  lastTotal: string | null;
  log: string[];
  consecutiveErrors: number;
  awaitingThankYou: boolean;
}

declare function GM_getValue<T>(key: string, fallback: T): T;
declare function GM_setValue(key: string, value: unknown): void;
declare const GM:
  | {
      getValue?: <T>(key: string, fallback: T) => Promise<T> | T;
      setValue?: (key: string, value: unknown) => Promise<void> | void;
    }
  | undefined;

export const DEFAULT_SETTINGS: Settings = {
  lang: "de",
  intervalSec: DEFAULT_INTERVAL_SEC,
  maxPurchases: DEFAULT_MAX_PURCHASES,
  running: false,
  notifications: true,
};

export const DEFAULT_SESSION: SessionState = {
  purchases: 0,
  pausedReason: null,
  lastTotal: null,
  log: [],
  consecutiveErrors: 0,
  awaitingThankYou: false,
};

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
    /* ignore quota / private mode */
  }
}

export function loadSettings(): Settings {
  let stored: Partial<Settings> = {};
  try {
    if (typeof GM_getValue === "function") {
      stored = GM_getValue(STORAGE_KEY, {}) as Partial<Settings>;
    } else {
      stored = readLocal(STORAGE_KEY, {});
    }
  } catch {
    stored = readLocal(STORAGE_KEY, {});
  }
  return normalizeSettings(stored);
}

export function saveSettings(settings: Settings): void {
  const normalized = normalizeSettings(settings);
  try {
    if (typeof GM_setValue === "function") {
      GM_setValue(STORAGE_KEY, normalized);
    }
  } catch {
    /* fall through to localStorage */
  }
  writeLocal(STORAGE_KEY, normalized);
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
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return { ...DEFAULT_SESSION, log: [] };
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    return {
      purchases: Number(parsed.purchases) || 0,
      pausedReason: parsed.pausedReason ?? null,
      lastTotal: parsed.lastTotal ?? null,
      log: Array.isArray(parsed.log) ? parsed.log.slice(-20) : [],
      consecutiveErrors: Number(parsed.consecutiveErrors) || 0,
      awaitingThankYou: parsed.awaitingThankYou === true,
    };
  } catch {
    return { ...DEFAULT_SESSION, log: [] };
  }
}

export function saveSession(session: SessionState): void {
  try {
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ ...session, log: session.log.slice(-20) }),
    );
  } catch {
    /* ignore */
  }
}

export function pushLog(session: SessionState, message: string): SessionState {
  const stamp = new Date().toLocaleTimeString();
  const log = [...session.log, `${stamp} ${message}`].slice(-20);
  return { ...session, log };
}
