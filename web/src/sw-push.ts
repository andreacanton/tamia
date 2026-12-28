/** What the service worker does with a push and a tap on it. Kept apart from `sw.ts` so it can be tested. */

/** Fixed, so there is never more than one notification. */
const TAG = "tamia-memo";
/** Message that asks an open page to show the memos; `pwa.ts` listens for the same. */
export const OPEN_MEMO = "OPEN_MEMO";

const FALLBACK = { title: "Da ricordare", body: "C'è qualcosa da fare." };

/** The notification for the text of a push; something is shown even when it cannot be read. */
export function notificationFor(data: string | undefined) {
  let payload: { title?: unknown; body?: unknown } = {};
  try {
    payload = (JSON.parse(data ?? "") ?? {}) as typeof payload;
  } catch {
    // Shown with the fallback words.
  }
  const text = (value: unknown, fallback: string) => (typeof value === "string" && value !== "" ? value : fallback);
  return {
    title: text(payload.title, FALLBACK.title),
    // `renotify`: with a fixed tag, a new day's notification must still be announced.
    options: { body: text(payload.body, FALLBACK.body), tag: TAG, renotify: true, icon: "/icon.svg" },
  };
}

interface Window {
  focused?: boolean;
  focus(): Promise<unknown>;
  postMessage(message: unknown): void;
}
export interface Clients {
  matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<readonly Window[]>;
  openWindow(url: string): Promise<unknown>;
}

/**
 * Brings an open window to the memos, else opens one there. The page is asked with a message because
 * `WindowClient.navigate` may be missing on iOS.
 */
export async function openMemo(clients: Clients): Promise<void> {
  const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = windows.find((w) => w.focused) ?? windows[0];
  if (open) {
    try {
      // First: a page that cannot be brought to the front still shows the memos when it is next seen.
      open.postMessage({ type: OPEN_MEMO });
      await open.focus();
      return;
    } catch {
      // Could not be focused: open a window instead.
    }
  }
  await clients.openWindow("/#/memo");
}
