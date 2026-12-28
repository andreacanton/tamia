/** Message the page sends so the waiting worker takes over (see sw.ts). */
export const SKIP_WAITING = "SKIP_WAITING";

/** Messages the service worker sends when a notification is tapped (see sw-push.ts). */
const OPEN_MEMO = "OPEN_MEMO";
const OPEN_SCREEN = "OPEN_SCREEN";

const SCREENS = new Map<unknown, string>([
  ["pantry", "#/dispensa"],
  ["home", "#/"],
]);

/** Shows the screen the worker asks for: the memos when it names none that is known. */
export function listenForNotificationTap(
  container: Pick<ServiceWorkerContainer, "addEventListener" | "startMessages">,
  page: { hash: string },
): void {
  container.addEventListener("message", (event) => {
    const { data } = event as MessageEvent<{ type?: string; screen?: unknown }>;
    if (data?.type === OPEN_MEMO) page.hash = "#/memo";
    else if (data?.type === OPEN_SCREEN) page.hash = SCREENS.get(data.screen) ?? "#/memo";
  });
  container.startMessages();
}

/** Calls `home` when a tapped notification asks for Home, whose address is also that of Store mode. Returns a function that stops it. */
export function onHomeAsked(container: Pick<ServiceWorkerContainer, "addEventListener" | "removeEventListener">, home: () => void): () => void {
  const listener = (event: Event) => {
    const { data } = event as MessageEvent<{ type?: string; screen?: unknown }>;
    if (data?.type === OPEN_SCREEN && data.screen === "home") home();
  };
  container.addEventListener("message", listener);
  return () => container.removeEventListener("message", listener);
}

let check = () => {};

/** Looks for a new version of the app; if there is one, `onUpdate` offers it as usual. */
export const checkForUpdate = () => check();

/**
 * Registers the service worker; production builds only, so the dev server is never cached.
 * `onUpdate` is called with a function when a new version is installed and waiting while a page is open:
 * the page shows a banner and calls it when the user taps "Aggiorna", which activates the new worker and
 * reloads once. Nothing reloads by itself, so unsent changes (safe in IndexedDB anyway) are never interrupted.
 */
export function registerServiceWorker(onUpdate: (apply: () => void) => void): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  let tapped = false;
  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      tapped = true;
      worker.postMessage({ type: SKIP_WAITING });
    });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (tapped) location.reload();
  });

  const start = () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        // Only an update: on the very first visit there is no controller yet and nothing to refresh.
        if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker);
          });
        });
        check = () => void registration.update().catch(() => undefined);
        // An installed PWA can stay suspended for days: look for a new version whenever it comes back.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") check();
        });
      })
      .catch((error) => console.warn("Service worker non registrato", error));
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
