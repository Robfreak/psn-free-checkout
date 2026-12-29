declare function GM_notification(details: { title: string; text: string; timeout?: number }): void;
declare const GM: { notification?: (details: { title: string; text: string }) => void } | undefined;

export function notifyUser(title: string, text: string, enabled: boolean): void {
  if (!enabled) return;
  try {
    if (typeof GM_notification === "function") {
      GM_notification({ title, text, timeout: 8000 });
      return;
    }
  } catch {
    /* ignore */
  }
  try {
    GM?.notification?.({ title, text });
  } catch {
    /* optional */
  }
}
