/** Pure price parsing for PlayStation Store cart text. No DOM access. */

export type PriceKind = "amount" | "free-label";

export interface PriceOk {
  ok: true;
  /** Major currency units, e.g. 0 or 0.01. Free labels become 0. */
  amount: number;
  kind: PriceKind;
  raw: string;
}

export interface PriceFail {
  ok: false;
  reason: string;
  raw: string;
}

export type PriceParse = PriceOk | PriceFail;

const FREE_LABELS = new Set([
  "free",
  "kostenlos",
  "gratis",
  "inbegriffen",
  "enthalten",
  "included",
  "kostenfrei",
  "im paket enthalten",
]);

const CURRENCY_WORDS = new Set([
  "eur",
  "usd",
  "gbp",
  "chf",
  "pln",
  "czk",
  "sek",
  "nok",
  "dkk",
  "aud",
  "cad",
  "nzd",
  "jpy",
  "brl",
  "mxn",
  "hkd",
  "sgd",
  "try",
  "zar",
  "inr",
  "krw",
  "twd",
  "thb",
  "aed",
  "sar",
]);

const TAX_SUFFIXES = [
  "inkl. mwst.",
  "inkl. mwst",
  "inkl mwst",
  "incl. vat",
  "incl vat",
  "inc. vat",
  "vat included",
];

export function normalizePriceText(input: string): string {
  return input
    .replace(/[\u00a0\u202f\u2007\u2009\u2008]/g, " ")
    .replace(/[−–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTaxSuffix(text: string): string {
  let lower = text.toLowerCase();
  for (const suffix of TAX_SUFFIXES) {
    if (lower.endsWith(suffix)) {
      return text.slice(0, text.length - suffix.length).trim();
    }
  }
  return text;
}

function freeLabelOf(text: string): string | null {
  const cleaned = text
    .toLowerCase()
    .replace(/[€$£¥]/g, " ")
    .replace(/[^a-zäöüß\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (FREE_LABELS.has(cleaned)) return cleaned;
  return null;
}

function stripCurrencies(text: string): string {
  let out = text.replace(/[€$£¥]/g, " ");
  out = out.replace(/\b([A-Za-z]{3})\b/g, (word) =>
    CURRENCY_WORDS.has(word.toLowerCase()) ? " " : word,
  );
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Parse a displayed price. Succeeds only when the whole string is a free label
 * or a single currency amount. Anything ambiguous is rejected.
 */
export function parsePrice(input: string | null | undefined): PriceParse {
  const raw = input == null ? "" : String(input);
  if (input == null) {
    return { ok: false, reason: "missing price text", raw };
  }

  let text = stripTaxSuffix(normalizePriceText(raw));
  if (!text) {
    return { ok: false, reason: "empty price text", raw };
  }

  if (/^(ab|from|starting at)\b/i.test(text)) {
    return { ok: false, reason: "price is a range or starting price", raw };
  }

  const label = freeLabelOf(text);
  if (label) {
    return { ok: true, amount: 0, kind: "free-label", raw };
  }

  const negative =
    /^\s*-/.test(text) ||
    /-\s*[€$£¥]/.test(text) ||
    /(^|[\s(])-\s*\d/.test(text) ||
    /\d\s*-$/.test(text) ||
    /^\(.*\d.*\)$/.test(text);

  let numeric = stripCurrencies(text);
  numeric = numeric.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  numeric = numeric.replace(/^-+\s*/, "").replace(/\s*-+$/, "").trim();

  if (!numeric) {
    return { ok: false, reason: "no numeric amount", raw };
  }
  if (/[A-Za-zÄÖÜäöüß]/.test(numeric)) {
    return { ok: false, reason: "unrecognized price text", raw };
  }
  if (!/^\d[\d\s.,]*$/.test(numeric)) {
    return { ok: false, reason: "unrecognized price text", raw };
  }

  const compact = numeric.replace(/\s/g, "");
  const amount = parseAmountToken(compact);
  if (amount == null || !Number.isFinite(amount)) {
    return { ok: false, reason: "could not parse amount", raw };
  }

  const signed = negative ? -Math.abs(amount) : amount;
  return { ok: true, amount: signed, kind: "amount", raw };
}

function parseAmountToken(token: string): number | null {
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
      // 1,234 — thousands, no fraction
      normalized = parts[0] + parts[1];
    } else if (
      parts.length > 2 &&
      parts[parts.length - 1].length > 0 &&
      parts[parts.length - 1].length <= 2 &&
      parts.slice(1, -1).every((part) => part.length === 3)
    ) {
      const frac = parts.pop() as string;
      normalized = `${parts.join("")}.${frac}`;
    } else if (parts.length > 2 && parts.slice(1).every((part) => part.length === 3)) {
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
    } else if (
      parts.length > 2 &&
      parts[parts.length - 1].length > 0 &&
      parts[parts.length - 1].length <= 2 &&
      parts.slice(1, -1).every((part) => part.length === 3)
    ) {
      const frac = parts.pop() as string;
      normalized = `${parts.join("")}.${frac}`;
    } else if (parts.length > 2 && parts.every((p, i) => (i === 0 ? p.length > 0 : p.length === 3))) {
      normalized = parts.join("");
    } else {
      return null;
    }
  }

  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** True only for a confident parse of exactly zero (including free labels). */
export function isExactlyFree(parsed: PriceParse): boolean {
  if (!parsed.ok) return false;
  if (parsed.amount < 0) return false;
  return Math.round(parsed.amount * 100) === 0;
}

export function formatParsedAmount(parsed: PriceParse): string {
  if (!parsed.ok) return parsed.raw || "(unparsed)";
  if (parsed.kind === "free-label") return parsed.raw;
  return parsed.amount.toFixed(2);
}
