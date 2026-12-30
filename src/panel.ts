import { t, type Lang } from "./i18n";
import type { SessionState, Settings } from "./storage";

export interface PanelHandlers {
  onStart: () => void;
  onStop: () => void;
  onLang: () => void;
  onCopyLog: () => void;
  onCopyToken: () => void;
  onInterval: (value: number) => void;
  onMaxPurchases: (value: number) => void;
  onQueuePause: () => void;
  onQueueResume: () => void;
  onQueueCancel: () => void;
}

export interface QueuePanelInfo {
  active: boolean;
  paused: boolean;
  text: string;
}

const HOST_ID = "psn-free-checkout-host";

export function ensurePanel(handlers: PanelHandlers): ShadowRoot {
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.all = "initial";
    host.style.position = "fixed";
    host.style.zIndex = "2147483646";
    host.style.right = "12px";
    host.style.bottom = "12px";
    (document.documentElement || document.body).appendChild(host);
  }
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  if (!shadow.getElementById("pfc-panel")) {
    shadow.innerHTML = panelMarkup();
    bindPanel(shadow, handlers);
  }
  return shadow;
}

export function renderPanel(
  shadow: ShadowRoot,
  settings: Settings,
  session: SessionState,
  status: string,
  iframeStatus: string,
  iframeMissing: boolean,
  queue?: QueuePanelInfo,
): void {
  const lang = settings.lang;
  setText(shadow, "pfc-title", t(lang, "title"));
  setText(shadow, "pfc-start", t(lang, "start"));
  setText(shadow, "pfc-stop", t(lang, "stop"));
  setText(shadow, "pfc-lang", t(lang, "langToggle"));
  setText(shadow, "pfc-copy", t(lang, "copyLog"));
  setText(shadow, "pfc-token", t(lang, "copyToken"));
  setText(shadow, "pfc-status-label", t(lang, "status"));
  setText(shadow, "pfc-interval-label", t(lang, "interval"));
  setText(shadow, "pfc-max-label", t(lang, "maxPurchases"));
  setText(shadow, "pfc-count-label", t(lang, "completed"));
  setText(shadow, "pfc-order-label", t(lang, "lastOrder"));
  setText(shadow, "pfc-total-label", t(lang, "lastTotal"));
  setText(shadow, "pfc-frame-label", t(lang, "cartFrame"));
  setText(shadow, "pfc-log-label", t(lang, "log"));
  setText(shadow, "pfc-status", status);
  setText(shadow, "pfc-count", String(session.purchases));
  setText(shadow, "pfc-order", session.lastOrderNumber || t(lang, "none"));
  setText(shadow, "pfc-total", session.lastTotal || t(lang, "none"));
  setText(shadow, "pfc-frame", iframeStatus);

  const frame = shadow.getElementById("pfc-frame");
  if (frame) frame.classList.toggle("warn", iframeMissing);

  const interval = shadow.getElementById("pfc-interval") as HTMLInputElement | null;
  if (interval && document.activeElement !== interval) interval.value = String(settings.intervalSec);
  const max = shadow.getElementById("pfc-max") as HTMLInputElement | null;
  if (max && document.activeElement !== max) max.value = String(settings.maxPurchases);

  const log = shadow.getElementById("pfc-log");
  if (log) {
    log.textContent = session.log.length ? session.log.join("\n") : t(lang, "none");
  }

  const start = shadow.getElementById("pfc-start") as HTMLButtonElement | null;
  const stop = shadow.getElementById("pfc-stop") as HTMLButtonElement | null;
  if (start) start.disabled = settings.running && !session.pausedReason;
  if (stop) stop.disabled = !settings.running && !session.pausedReason;

  const queueRow = shadow.getElementById("pfc-queue");
  if (queueRow) {
    const active = Boolean(queue?.active);
    queueRow.hidden = !active;
    if (active && queue) {
      setText(shadow, "pfc-queue-label", t(lang, "queueLabel"));
      setText(shadow, "pfc-queue-text", queue.text);
      setText(shadow, "pfc-queue-pause", queue.paused ? t(lang, "queueResume") : t(lang, "queuePause"));
      shadow.getElementById("pfc-queue-pause")?.setAttribute("data-paused", String(queue.paused));
      setText(shadow, "pfc-queue-cancel", t(lang, "queueCancel"));
    }
  }
}

function setText(shadow: ShadowRoot, id: string, value: string): void {
  const el = shadow.getElementById(id);
  if (el) el.textContent = value;
}

function bindPanel(shadow: ShadowRoot, handlers: PanelHandlers): void {
  shadow.getElementById("pfc-start")?.addEventListener("click", () => handlers.onStart());
  shadow.getElementById("pfc-stop")?.addEventListener("click", () => handlers.onStop());
  shadow.getElementById("pfc-lang")?.addEventListener("click", () => handlers.onLang());
  shadow.getElementById("pfc-copy")?.addEventListener("click", () => handlers.onCopyLog());
  shadow.getElementById("pfc-token")?.addEventListener("click", () => handlers.onCopyToken());
  shadow.getElementById("pfc-queue-pause")?.addEventListener("click", () => {
    const btn = shadow.getElementById("pfc-queue-pause");
    if (btn?.getAttribute("data-paused") === "true") handlers.onQueueResume();
    else handlers.onQueuePause();
  });
  shadow.getElementById("pfc-queue-cancel")?.addEventListener("click", () => handlers.onQueueCancel());
  shadow.getElementById("pfc-interval")?.addEventListener("change", (event) => {
    const value = Number((event.target as HTMLInputElement).value);
    handlers.onInterval(value);
  });
  shadow.getElementById("pfc-max")?.addEventListener("change", (event) => {
    const value = Number((event.target as HTMLInputElement).value);
    handlers.onMaxPurchases(value);
  });
}

function panelMarkup(): string {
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

export function panelLang(settings: Settings): Lang {
  return settings.lang;
}
