import { formatParsedAmount, isExactlyFree, parsePrice, type PriceParse } from "./price";

export type CartAction = "checkout" | "skip" | "abort";

export interface CartSnapshot {
  empty: boolean;
  totalText: string | null;
  itemPriceTexts: string[];
  /** Visible cart text used only to detect subscriptions. */
  cartText?: string;
}

export interface CartDecision {
  action: CartAction;
  reason: string;
  pause: boolean;
  total: PriceParse | null;
  items: PriceParse[];
}

const SUBSCRIPTION_RE =
  /\b(playstation\s*plus|ps\s*plus|abonnement|subscription|subscribe|abonnieren)\b/i;

export function decideFreeCart(snapshot: CartSnapshot): CartDecision {
  if (snapshot.empty) {
    return {
      action: "skip",
      reason: "cart is empty",
      pause: false,
      total: null,
      items: [],
    };
  }

  if (snapshot.cartText && SUBSCRIPTION_RE.test(snapshot.cartText)) {
    return {
      action: "abort",
      reason: "cart mentions a subscription",
      pause: true,
      total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
      items: snapshot.itemPriceTexts.map((text) => parsePrice(text)),
    };
  }

  if (!snapshot.itemPriceTexts.length) {
    return {
      action: "abort",
      reason: "no line-item prices found",
      pause: true,
      total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
      items: [],
    };
  }

  const items = snapshot.itemPriceTexts.map((text) => parsePrice(text));
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item.ok) {
      return {
        action: "abort",
        reason: `line item ${i + 1} price could not be parsed: ${item.reason}`,
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items,
      };
    }
    if (item.amount < 0) {
      return {
        action: "abort",
        reason: `line item ${i + 1} is negative (${formatParsedAmount(item)})`,
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items,
      };
    }
    if (!isExactlyFree(item)) {
      return {
        action: "abort",
        reason: `line item ${i + 1} is not free (${formatParsedAmount(item)})`,
        pause: true,
        total: snapshot.totalText ? parsePrice(snapshot.totalText) : null,
        items,
      };
    }
  }

  if (snapshot.totalText == null || !String(snapshot.totalText).trim()) {
    // Total not shown in this cart layout: every line item was checked as free above.
    return {
      action: "checkout",
      reason: "no total shown; every line item is free",
      pause: false,
      total: null,
      items,
    };
  }

  const total = parsePrice(snapshot.totalText);
  if (!total.ok) {
    return {
      action: "abort",
      reason: `order total could not be parsed: ${total.reason}`,
      pause: true,
      total,
      items,
    };
  }
  if (total.amount < 0) {
    return {
      action: "abort",
      reason: `order total is negative (${formatParsedAmount(total)})`,
      pause: true,
      total,
      items,
    };
  }
  if (!isExactlyFree(total)) {
    return {
      action: "abort",
      reason: `order total is not zero (${formatParsedAmount(total)})`,
      pause: true,
      total,
      items,
    };
  }

  return {
    action: "checkout",
    reason: "total is zero and every line item is free",
    pause: false,
    total,
    items,
  };
}
