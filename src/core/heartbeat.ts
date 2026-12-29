export const IFRAME_HEARTBEAT_TIMEOUT_MS = 10_000;

export type IframeReportState = "idle" | "waiting" | "ok" | "missing";

/**
 * After the cart overlay opens, the iframe script must write a heartbeat.
 * A heartbeat counts only when it is at least as new as the cart-open time.
 */
export function iframeReportState(
  cartOpen: boolean,
  cartOpenedAt: number | null,
  heartbeatAt: number | null,
  now: number,
  timeoutMs: number = IFRAME_HEARTBEAT_TIMEOUT_MS,
): IframeReportState {
  if (!cartOpen || cartOpenedAt == null) return "idle";
  if (heartbeatAt != null && heartbeatAt >= cartOpenedAt) return "ok";
  if (now - cartOpenedAt < timeoutMs) return "waiting";
  return "missing";
}
