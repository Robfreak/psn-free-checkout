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

/**
 * Free labels of the PlayStation Store in all supported store languages.
 * Compared after lower-casing, NFKC normalisation and stripping punctuation.
 */
export const FREE_LABELS = new Set([
  // German
  "kostenlos",
  "gratis",
  "kostenfrei",
  "inbegriffen",
  "enthalten",
  "im paket enthalten",
  // English
  "free",
  "included",
  "free of charge",
  // French
  "gratuit",
  "gratuite",
  "inclus",
  "incluse",
  // Spanish / Italian / Portuguese / Romanian
  "gratuito",
  "gratuita",
  "grátis",
  "incluido",
  "incluida",
  "incluso",
  "inclusa",
  "incluído",
  "incluída",
  "gratuită",
  // Polish
  "darmowe",
  "darmowy",
  "darmowa",
  "bezpłatne",
  "bezpłatny",
  "bezplatne",
  "bezpłatnie",
  // Russian / Ukrainian
  "бесплатно",
  "бесплатный",
  "безкоштовно",
  // Japanese / Chinese / Korean
  "無料",
  "免費",
  "免费",
  "무료",
  // Turkish
  "ücretsiz",
  // Czech / Slovak
  "zdarma",
  "zadarmo",
  // Hungarian
  "ingyenes",
  // Dutch
  "kosteloos",
  // Nordic
  "ilmainen",
  "maksuton",
  "kostnadsfri",
  "kostnadsfritt",
  // Greek
  "δωρεάν",
  // Arabic
  "مجاني",
  "مجانا",
  "مجانًا",
  "مجاناً",
  // Thai / Vietnamese / Hebrew / Indonesian
  "ฟรี",
  "miễn phí",
  "חינם",
]);

const CURRENCY_WORDS = [
  "eur", "usd", "gbp", "chf", "pln", "czk", "sek", "nok", "dkk", "isk", "aud", "cad", "nzd",
  "jpy", "brl", "mxn", "hkd", "sgd", "twd", "krw", "cny", "rmb", "inr", "try", "zar", "thb",
  "aed", "sar", "ils", "rub", "uah", "ron", "huf", "bgn", "hrk", "rsd", "myr", "idr", "php",
  "vnd", "clp", "cop", "pen", "ars", "qar", "kwd", "bhd", "omr", "jod", "lbp", "egp", "mad",
  "kzt", "pkr", "bdt", "lkr", "npr",
  // local abbreviations
  "zl", "zł", "kč", "kc", "ft", "lei", "kr", "rp", "rm", "tl", "dh", "sr", "qr", "bd", "kd",
];

const CURRENCY_SYMBOLS = "€$£¥₩₹₺₽₴₪₫฿₱₦₲₵₡₭₮¢﷼";

/** Prefixed dollar variants, longest first. */
const DOLLAR_PREFIXES = ["NT", "HK", "US", "NZ", "SG", "MX", "CA", "AU", "AR", "CL", "CO", "RD", "TT", "BZ", "R", "S", "A", "C", "Z"];

const TAX_SUFFIXES = [
  "inkl. mwst.",
  "inkl. mwst",
  "inkl mwst",
  "incl. vat",
  "incl vat",
  "inc. vat",
  "vat included",
  "incl. tax",
  "tax included",
  "ttc",
  "iva incl.",
  "iva incluida",
  "iva incluso",
  "iva incluído",
  "税込",
  "含稅",
  "含税",
  "부가세 포함",
];

/** Map Arabic-Indic, Eastern Arabic and full-width digits to ASCII. */
function asciiDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0xff10) return String(code - 0xff10);
    if (code >= 0x06f0) return String(code - 0x06f0);
    return String(code - 0x0660);
  });
}

export function normalizePriceText(input: string): string {
  return asciiDigits(input.normalize("NFKC"))
    .replace(/[\u00a0\u202f\u2007\u2009\u2008]/g, " ")
    .replace(/[−–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTaxSuffix(text: string): string {
  const lower = text.toLowerCase();
  for (const suffix of TAX_SUFFIXES) {
    if (lower.endsWith(suffix) && lower.length > suffix.length) {
      return text.slice(0, text.length - suffix.length).trim();
    }
  }
  return text;
}

function freeLabelOf(text: string): string | null {
  const cleaned = text
    .toLowerCase()
    .replace(/[\p{P}\p{S}\p{Sc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (FREE_LABELS.has(cleaned)) return cleaned;
  return null;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const WORD_RE = new RegExp(
  `(^|[^\\p{L}])(${CURRENCY_WORDS.map(escapeRe).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}])`,
  "giu",
);
const SYMBOL_RE = new RegExp(`[${CURRENCY_SYMBOLS.replace(/[-\]\\^]/g, "\\$&")}]`, "g");
const DOLLAR_PREFIX_RE = new RegExp(`(^|[^A-Za-z])(${DOLLAR_PREFIXES.join("|")})\\s?\\$`, "gi");

function stripCurrencies(text: string): string {
  let out = text.replace(DOLLAR_PREFIX_RE, "$1 ");
  out = out.replace(SYMBOL_RE, " ");
  out = out.replace(/[円圓원元]/g, " ");
  out = out.replace(WORD_RE, "$1 ");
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

  if (/^(ab|from|starting at|à partir de|a partir de|desde|da|od|от|vanaf|från|fra)\b/i.test(text)) {
    return { ok: false, reason: "price is a range or starting price", raw };
  }

  const label = freeLabelOf(text);
  if (label) {
    return { ok: true, amount: 0, kind: "free-label", raw };
  }

  const negative =
    /^\s*-/.test(text) ||
    new RegExp(`-\\s*[${CURRENCY_SYMBOLS}]`).test(text) ||
    /(^|[\s(])-\s*\d/.test(text) ||
    /\d\s*-$/.test(text) ||
    /^\(.*\d.*\)$/.test(text);

  let numeric = stripCurrencies(text);
  numeric = numeric.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  numeric = numeric.replace(/^-+s*/, "").replace(/\s*-+$/, "").trim();

  if (!numeric) {
    return { ok: false, reason: "no numeric amount", raw };
  }
  if (/\p{L}/u.test(numeric)) {
    return { ok: false, reason: "unrecognized price text", raw };
  }
  if (!/^\d[\d\s.,'’]*$/.test(numeric)) {
    return { ok: false, reason: "unrecognized price text", raw };
  }

  // Apostrophes are Swiss thousands separators (1'234.50).
  const compact = numeric.replace(/[\s'’]/g, "");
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
    } else if (parts.length > 2 && parts.slice(1).every((part) => part.length === 2 || part.length === 3)) {
      // Indian grouping 1,00,000 — thousands only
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
