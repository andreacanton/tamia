// Service worker: keeps the app shell available offline. Hand-written, no domain code.
// `__PRECACHE__` is replaced at build time (vite.config.ts) with the files of the build.
import { routeFor } from "./sw-routing.ts";

declare const __PRECACHE__: { version: string; files: string[] };

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response> | Response): void;
}
interface WorkerScope {
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
  clients: { claim(): Promise<void> };
  location: Location;
}

const sw = self as unknown as WorkerScope;
const PREFIX = "tamia-shell-";
const CACHE = PREFIX + __PRECACHE__.version;

// No skipWaiting: a new version waits until the app is closed and takes over on the next open.
sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(__PRECACHE__.files.map((f) => new Request(f, { cache: "reload" })))),
  );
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
