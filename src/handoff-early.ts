import { saveHandoffCaptureRaw, loadHandoffCaptureRaw } from "./storage";

/**
 * Capture a psfree handoff as early as possible.
 * The store is a SPA and can rewrite the URL after load, so this runs at document-start
 * and copies the fragment (or query fallback) into GM storage before the app boots.
 */

export const HANDOFF_EVENT = "cc-psfree-handoff";
export const HANDOFF_ATTR = "data-cc-psfree";
export const PSFREE_HOSTS = new Set(["psfree.consolecheat.com"]);

export interface HandoffCapture {
  hash: string;
  search: string;
  href: string;
  at: number;
  source: "fragment" | "query" | "psfree-page";
  payload?: string;
}

function looksLikeHandoff(value: string): boolean {
  return value.includes("cc-psfree=");
}

export function captureHandoffEarly(): void {
  try {
    const host = location.hostname;
    if (PSFREE_HOSTS.has(host)) {
      installPsfreeCapture();
      return;
    }
    if (host !== "store.playstation.com") return;
    const hash = location.hash || "";
    const search = location.search || "";
    if (looksLikeHandoff(hash)) {
      saveHandoffCaptureRaw({
        hash,
        search,
        href: location.href,
        at: Date.now(),
        source: "fragment",
      } satisfies HandoffCapture);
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
        source: "query",
      } satisfies HandoffCapture);
    }
  } catch {
    /* never break the page */
  }
}

function installPsfreeCapture(): void {
  const save = (payload: string, source: "psfree-page") => {
    if (!payload || typeof payload !== "string") return;
    saveHandoffCaptureRaw({
      hash: "",
      search: "",
      href: location.href,
      at: Date.now(),
      source,
      payload,
    } satisfies HandoffCapture);
  };
  const readAttr = () => {
    const value = document.documentElement?.getAttribute(HANDOFF_ATTR);
    if (value) save(value, "psfree-page");
  };
  window.addEventListener(HANDOFF_EVENT, (event) => {
    const detail = (event as CustomEvent).detail;
    if (typeof detail === "string" && detail) save(detail, "psfree-page");
    else readAttr();
  });
  document.addEventListener(HANDOFF_EVENT, (event) => {
    const detail = (event as CustomEvent).detail;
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

export function loadHandoffCapture(): HandoffCapture | null {
  const raw = loadHandoffCaptureRaw();
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<HandoffCapture>;
  if (typeof value.at !== "number") return null;
  return {
    hash: typeof value.hash === "string" ? value.hash : "",
    search: typeof value.search === "string" ? value.search : "",
    href: typeof value.href === "string" ? value.href : "",
    at: value.at,
    source: value.source === "query" || value.source === "psfree-page" ? value.source : "fragment",
    payload: typeof value.payload === "string" ? value.payload : undefined,
  };
}
