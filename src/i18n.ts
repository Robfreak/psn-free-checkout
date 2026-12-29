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
    log: "Protokoll",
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
    log: "Log",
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
    none: "—",
  },
} as const;

export type StringKey = keyof typeof STRINGS.de;

export function t(lang: Lang, key: StringKey): string {
  return STRINGS[lang][key];
}
