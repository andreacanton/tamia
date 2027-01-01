/**
 * The daily notification of this device: whether it is on, switching it on and off, and telling the server
 * again at app start. Per device, never synced. The browser is injected, so this runs in tests.
 */

export type PushState =
  | "on"
  | "off"
  /** Permission refused: only the phone's settings can give it back. */
  | "denied"
  | "unsupported"
  /** iPhone or iPad in the browser: push works only for the app on the Home Screen. */
  | "ios-install";

export interface SubscriptionLike {
  endpoint: string;
  options?: { applicationServerKey: ArrayBuffer | null };
  toJSON(): unknown;
  unsubscribe(): Promise<boolean>;
}

export interface PushManagerLike {
  getSubscription(): Promise<SubscriptionLike | null>;
  subscribe(options: { userVisibleOnly: true; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<SubscriptionLike>;
}

export interface PushEnv {
  iosBrowser(): boolean;
  supported(): boolean;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  /** Of the registered service worker; null when there is none (development). */
  pushManager(): Promise<PushManagerLike | null>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
}

const TIMEOUT_MS = 10_000;

const decodeKey = (key: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Whether the subscription was made with the server's current key. A browser that does not say is trusted. */
function sameKey(subscription: SubscriptionLike, key: Uint8Array): boolean {
  const used = subscription.options?.applicationServerKey;
  if (!used) return true;
  const bytes = new Uint8Array(used);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

export function createPush(env: PushEnv) {
  // One change at a time: the resend at app start must not undo a tap made meanwhile.
  let queue: Promise<unknown> = Promise.resolve();
  const queued = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  };

  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await env.fetch(path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response;
  }
  const send = (method: "POST" | "DELETE", body: unknown) =>
    call("/api/push/subscription", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const serverKey = async () => decodeKey(((await (await call("/api/push/key")).json()) as { key: string }).key);

  /** The subscription for the server's current key, made if there is none. */
  async function subscription(manager: PushManagerLike, key: Uint8Array<ArrayBuffer>): Promise<SubscriptionLike> {
    const current = await manager.getSubscription();
    if (current && sameKey(current, key)) return current;
    await current?.unsubscribe();
    return manager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }

  return {
    async state(): Promise<PushState> {
      if (env.iosBrowser()) return "ios-install";
      if (!env.supported()) return "unsupported";
      if (env.permission() === "denied") return "denied";
      const manager = await env.pushManager();
      if (!manager) return "unsupported";
      return env.permission() === "granted" && (await manager.getSubscription()) ? "on" : "off";
    },

    /** Call it from the tap itself. Rejects, staying off, when the device or the server could not do it. */
    enable(): Promise<PushState> {
      // Before anything is awaited: iOS asks only in response to the tap.
      const asked = env.requestPermission();
      return queued(async () => {
        const permission = await asked;
        if (permission !== "granted") return permission === "denied" ? "denied" : "off";
        const manager = await env.pushManager();
        if (!manager) return "unsupported";
        const made = await subscription(manager, await serverKey());
        try {
          await send("POST", made.toJSON());
        } catch (error) {
          await made.unsubscribe();
          throw error;
        }
        return "on";
      });
    },

    /** The time of this device's notification, "HH:MM"; null when there is none to read. */
    async time(): Promise<string | null> {
      try {
        const current = await (await env.pushManager())?.getSubscription();
        if (!current) return null;
        const answer = await call(`/api/push/time?endpoint=${encodeURIComponent(current.endpoint)}`);
        const { time } = (await answer.json()) as { time?: unknown };
        return typeof time === "string" ? time : null;
      } catch {
        return null;
      }
    },

    /** Rejects when the server could not be told. */
    setTime(time: string): Promise<void> {
      return queued(async () => {
        const current = await (await env.pushManager())?.getSubscription();
        if (!current) throw new Error("no subscription");
        await call("/api/push/time", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: current.endpoint, time }),
        });
      });
    },

    disable(): Promise<PushState> {
      return queued<PushState>(async () => {
        const current = await (await env.pushManager())?.getSubscription();
        if (current) {
          // Offline, or refused: the server drops it when the push service says it is gone.
          await send("DELETE", { endpoint: current.endpoint }).catch(() => undefined);
          await current.unsubscribe();
        }
        return "off";
      });
    },

    /**
     * At app start: sends an existing subscription again, so a restored or cleaned database finds it, and
     * subscribes anew if the server's key changed. Quiet: nothing to show when it fails.
     */
    resync(): Promise<void> {
      return queued(async () => {
        if (env.iosBrowser() || !env.supported() || env.permission() !== "granted") return;
        const manager = await env.pushManager();
        if (!manager || !(await manager.getSubscription())) return;
        await send("POST", (await subscription(manager, await serverKey())).toJSON());
      }).catch(() => undefined);
    },
  };
}

export type Push = ReturnType<typeof createPush>;

/** iPadOS asks for desktop pages as a Mac, told apart by its touch screen. */
export const isIos = ({ userAgent, platform, maxTouchPoints }: { userAgent: string; platform: string; maxTouchPoints: number }) =>
  /iPad|iPhone|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);

const browser: PushEnv = {
  iosBrowser: () =>
    isIos(navigator) &&
    !matchMedia("(display-mode: standalone)").matches &&
    (navigator as { standalone?: boolean }).standalone !== true,
  supported: () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  permission: () => Notification.permission,
  requestPermission: () => Notification.requestPermission(),
  async pushManager() {
    if (!import.meta.env.PROD) return null;
    // `ready` never settles when the registration failed.
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS)),
    ]);
    return registration?.pushManager ?? null;
  },
  fetch: (url, init) => fetch(url, init),
};

export const push = createPush(browser);
