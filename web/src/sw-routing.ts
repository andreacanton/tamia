/** What the service worker does with a request. Kept apart from `sw.ts` so it can be tested. */
export type Route = "network" | "shell" | "cache";

/**
 * - `network`: not touched by the worker (API, other origins, writes).
 * - `shell`: a page navigation, answered with the cached app shell.
 * - `cache`: a static file, cache first.
 */
export function routeFor(request: { method: string; mode: string; url: string }, origin: string): Route {
  if (request.method !== "GET") return "network";
  const url = new URL(request.url);
  if (url.origin !== origin) return "network";
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return "network";
  return request.mode === "navigate" ? "shell" : "cache";
}
