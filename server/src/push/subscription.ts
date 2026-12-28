import { fromBase64Url, importDeviceKey } from "./crypto.ts";

const MAX_ENDPOINT = 2048;

// The push services of the browsers. The server calls only these, so a subscription cannot be used to
// make it reach another address.
const HOSTS = ["fcm.googleapis.com"];
const DOMAINS = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

/** The URL of a push endpoint: https, default port, no credentials, a known push service. Else null. */
export function pushEndpoint(input: unknown): URL | null {
  if (typeof input !== "string" || input.length > MAX_ENDPOINT) return null;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return null;
  const host = url.hostname;
  return HOSTS.includes(host) || DOMAINS.some((domain) => host.endsWith(domain)) ? url : null;
}

export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** What a browser's `PushSubscription.toJSON()` gives, validated; null when anything is off. */
export async function parseSubscription(input: unknown): Promise<Subscription | null> {
  const { endpoint, keys } = (input ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null };
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (!pushEndpoint(endpoint) || typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (p256dh.length !== 87 || auth.length !== 22) return null;
  const point = fromBase64Url(p256dh);
  if (point?.length !== 65 || point[0] !== 4 || fromBase64Url(auth)?.length !== 16) return null;
  try {
    await importDeviceKey(point);
  } catch {
    return null;
  }
  return { endpoint: endpoint as string, p256dh, auth };
}
