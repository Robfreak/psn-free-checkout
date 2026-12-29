export type Lang = "de" | "en";

const STRINGS = {
  de: {
    title: "PSN Gratis-Checkout",
    start: "Start",
    stop: "Stopp",
    status: "Status",
    interval: "Intervall (s)",
    maxPurchases: "Max. Käufe",
    completed: "Bestellungen",
    lastOrder: "Letzte Bestellung",
    lastTotal: "Letzte Summe",
    cartFrame: "Warenkorb-Fenster",
    log: "Protokoll",
    copyLog: "Log kopieren",
    copied: "Log kopiert",
    copyToken: "Token kopieren",
    tokenCopied: "pdccws_p in die Zwischenablage kopiert",
    tokenMissing: "pdccws_p nicht gefunden — bitte bei PlayStation eingeloggt sein",
    tokenHttpOnly:
      "Hinweis: pdccws_p ist meist httpOnly. Dafür brauchst du Tampermonkey Beta, oder füg den Wert aus den Entwicklertools ein.",
    tokenPastePrompt:
      "pdccws_p nicht lesbar. Wert aus DevTools (Application → Cookies → www.playstation.com → pdccws_p) einfügen:",
    tokenPasteCopied: "Eingefügten pdccws_p in die Zwischenablage kopiert",
    langToggle: "EN",
    idle: "Aus — Auto-Modus startet erst nach Start",
    running: "Läuft",
    paused: "Pausiert",
    stopped: "Gestoppt",
    empty: "Warenkorb leer — übersprungen",
    freeOk: "Warenkorb ist kostenlos",
    blocked: "Abbruch",
    limit: "Limit für diese Sitzung erreicht",
    password: "Passwort verlangt — bitte selbst fortfahren",
    payment: "Zahlung oder Karteneingabe verlangt — gestoppt",
    captcha: "CAPTCHA erkannt — gestoppt",
    iframeIdle: "—",
    iframeWaiting: "warte auf Meldung …",
    iframeOk: "gemeldet",
    iframeMissing:
      "Script läuft nicht im Warenkorb-Fenster – in Tampermonkey prüfen, ob checkout.playstation.com erlaubt ist",
    none: "—",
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
    copyLog: "Copy log",
    copied: "Log copied",
    copyToken: "Copy token",
    tokenCopied: "pdccws_p copied to clipboard",
    tokenMissing: "pdccws_p not found — please be signed in to PlayStation",
    tokenHttpOnly:
      "Note: pdccws_p is usually httpOnly. You need Tampermonkey Beta, or paste the value from DevTools.",
    tokenPastePrompt:
      "pdccws_p unreadable. Paste the value from DevTools (Application → Cookies → www.playstation.com → pdccws_p):",
    tokenPasteCopied: "Pasted pdccws_p copied to clipboard",
    langToggle: "DE",
    idle: "Off — auto mode stays off until Start",
    running: "Running",
    paused: "Paused",
    stopped: "Stopped",
    empty: "Cart empty — skipped",
    freeOk: "Cart is free",
    blocked: "Aborted",
    limit: "Session purchase limit reached",
    password: "Password required — continue yourself",
    payment: "Payment or card entry required — stopped",
    captcha: "CAPTCHA detected — stopped",
    iframeIdle: "—",
    iframeWaiting: "waiting for report…",
    iframeOk: "reported",
    iframeMissing:
      "Script is not running in the cart frame – check in Tampermonkey whether checkout.playstation.com is allowed",
    none: "—",
  },
} as const;

export type StringKey = keyof typeof STRINGS.de;

export function t(lang: Lang, key: StringKey): string {
  return STRINGS[lang][key];
}
