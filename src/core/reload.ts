/** sessionStorage marker for "the page was just reloaded to recheck a zero cart count". */
export const ZERO_RELOAD_KEY = "psn-free-checkout-zero-reload";

/** A marker older than this is ignored (e.g. reload was blocked or the tab was restored). */
export const ZERO_RELOAD_MAX_AGE_MS = 60_000;

export function isFreshReloadMark(raw: string | null, now: number): boolean {
  if (!raw) return false;
  const ts = Number(raw);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  const age = now - ts;
  return age >= -5_000 && age <= ZERO_RELOAD_MAX_AGE_MS;
}
