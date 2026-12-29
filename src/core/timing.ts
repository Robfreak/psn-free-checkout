export const MIN_INTERVAL_SEC = 15;
export const DEFAULT_INTERVAL_SEC = 20;
export const MAX_INTERVAL_SEC = 300;
export const DEFAULT_MAX_PURCHASES = 1500;
export const BACKOFF_CAP_MS = 5 * 60 * 1000;

export function clampIntervalSec(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_INTERVAL_SEC;
  return Math.min(MAX_INTERVAL_SEC, Math.max(MIN_INTERVAL_SEC, Math.round(value)));
}

export function clampMaxPurchases(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_PURCHASES;
  return Math.min(1500, Math.max(1, Math.round(value)));
}

/**
 * Delay around the configured interval.
 * For the default 20 s this yields 17–25 s.
 */
export function jitteredDelayMs(intervalSec: number, rng: () => number = Math.random): number {
  const base = clampIntervalSec(intervalSec);
  const minSec = Math.max(MIN_INTERVAL_SEC, base - 3);
  const maxSec = base + 5;
  const unit = Math.min(1, Math.max(0, rng()));
  const seconds = minSec + unit * (maxSec - minSec);
  return Math.round(seconds * 1000);
}

/** Exponential back-off: base * 2^errors, capped. errors <= 0 returns base. */
export function backoffDelayMs(
  baseMs: number,
  consecutiveErrors: number,
  capMs: number = BACKOFF_CAP_MS,
): number {
  const base = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : MIN_INTERVAL_SEC * 1000;
  const errors = Number.isFinite(consecutiveErrors) ? Math.max(0, Math.floor(consecutiveErrors)) : 0;
  if (errors === 0) return Math.round(base);
  const factor = Math.pow(2, Math.min(errors, 8));
  return Math.min(capMs, Math.round(base * factor));
}

export function nextWaitMs(
  intervalSec: number,
  consecutiveErrors: number,
  rng: () => number = Math.random,
): number {
  const jittered = jitteredDelayMs(intervalSec, rng);
  if (consecutiveErrors <= 0) return jittered;
  return backoffDelayMs(jittered, consecutiveErrors);
}
