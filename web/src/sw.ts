// Service worker: keeps the app shell available offline. Hand-written, no domain code.
// `__PRECACHE__` is replaced at build time (vite.config.ts) with the files of the build.
import { notificationFor, openScreen, type Clients } from "./sw-push.ts";
import { routeFor } from "./sw-routing.ts";

declare const __PRECACHE__: { version: string; files: string[] };

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response> | Response): void;
}
interface PushMessageEvent extends ExtendableEvent {
  readonly data: { text(): string } | null;
}
interface NotificationClickEvent extends ExtendableEvent {
  readonly notification: { close(): void; readonly data?: { open?: unknown } | null };
}
interface WorkerScope {
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
  addEventListener(type: "message", listener: (event: { data?: { type?: string } }) => void): void;
  addEventListener(type: "push", listener: (event: PushMessageEvent) => void): void;
  addEventListener(type: "notificationclick", listener: (event: NotificationClickEvent) => void): void;
  skipWaiting(): Promise<void>;
  clients: Clients & { claim(): Promise<void> };
  registration: { showNotification(title: string, options: object): Promise<void> };
  location: Location;
}

const sw = self as unknown as WorkerScope;
const PREFIX = "tamia-shell-";
const CACHE = PREFIX + __PRECACHE__.version;

// No automatic skipWaiting: a new version waits until the user taps "Aggiorna" in the page (which sends
// SKIP_WAITING) or the app is closed and reopened.
sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(__PRECACHE__.files.map((f) => new Request(f, { cache: "reload" })))),
  );
});

sw.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener("fetch", (event) => {
  const route = routeFor(event.request, sw.location.origin);
  if (route === "network") return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(route === "shell" ? "/" : event.request);
      return hit ?? fetch(event.request);
    })(),
  );
});

// Always shows something: a push that shows nothing costs the permission on some phones.
sw.addEventListener("push", (event) => {
  const { title, options } = notificationFor(event.data?.text());
  event.waitUntil(sw.registration.showNotification(title, options));
});

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openScreen(sw.clients, event.notification.data?.open));
});
