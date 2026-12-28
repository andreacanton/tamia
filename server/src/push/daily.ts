// The daily notification: at 9:00 local time, one to each device when a dated memo is to do.

import type { Database } from "bun:sqlite";
import { memoView, project, type DomainEvent } from "@tamia/domain";
import { allEvents } from "../db/events.ts";
import { encryptPush, vapidAuthorization, type VapidKeys } from "./crypto.ts";
import { claimDay, deleteDevice, pendingDevices, vapidKeys, type Device } from "./devices.ts";
import { pushEndpoint } from "./subscription.ts";
import { localTime, type LocalTime } from "./time.ts";

export const NOTIFY_HOUR = 9;
/** A server that was off at 9:00 catches up only before this hour. */
export const LAST_HOUR = 21;

const TICK_MS = 60_000;
/** A phone that stays off all day does not get the notification the day after. */
const TTL_SECONDS = 12 * 3600;
const TIMEOUT_MS = 10_000;
const ATTEMPTS = 3;
const RETRY_MS = 2_000;
/** A push service asking to wait longer than this is given up on for the day. */
const MAX_RETRY_MS = 30_000;
const TITLE = "Da ricordare";
const NAMES = 3;
const MAX_NAME = 80;

/** The day a device subscribing now counts as dealt with: after 9:00 it starts from the next day. */
export const firstDay = ({ day, hour }: LocalTime): string | null => (hour >= NOTIFY_HOUR ? day : null);

export type Step = "wait" | "send" | "skip";

/** What to do now with a device: `skip` marks the day as done without sending. */
export function dailyStep({ day, hour }: LocalTime, lastNotifiedOn: string | null, hasDue: boolean): Step {
  if (hour < NOTIFY_HOUR || hour >= LAST_HOUR) return "wait";
  if (lastNotifiedOn !== null && lastNotifiedOn >= day) return "wait";
  return hasDue ? "send" : "skip";
}

/** Names of the dated memos to do on `today`, late ones first, then by date. Undated ones never notify. */
export function dueMemos(events: readonly DomainEvent[], today: string): string[] {
  return memoView(project(events), today)
    .due.map((r) => r.item)
    .filter((item) => item.dueOn !== null)
    .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!) || a.name.localeCompare(b.name, "it"))
    .map((item) => item.name);
}

const short = (name: string) => {
  const chars = [...name];
  return chars.length > MAX_NAME ? `${chars.slice(0, MAX_NAME - 1).join("")}…` : name;
};

export function memoPayload(names: readonly string[]): { title: string; body: string } {
  const rest = names.length - NAMES;
  const more = rest <= 0 ? "" : rest === 1 ? " e un altro" : ` e altri ${rest}`;
  return { title: TITLE, body: names.slice(0, NAMES).map(short).join(", ") + more };
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface DailyOptions {
  db: Database;
  timeZone: string;
  fetch?: Fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
  /** Never given an endpoint or a key. */
  log?: (message: string) => void;
}

type Deps = Required<DailyOptions>;

const withDefaults = (options: DailyOptions): Deps => ({
  fetch: (url, init) => fetch(url, init),
  now: Date.now,
  sleep: (ms) => Bun.sleep(ms),
  log: (message) => console.warn(message),
  ...options,
});

/** Milliseconds asked by `Retry-After`, as seconds or as a date. */
function retryAfter(response: Response, now: number): number | null {
  const value = response.headers.get("Retry-After");
  if (value === null) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isNaN(ms) ? null : Math.max(0, ms);
}

async function deliver(deps: Deps, device: Device, payload: Uint8Array, keys: VapidKeys): Promise<void> {
  const endpoint = pushEndpoint(device.endpoint);
  if (!endpoint) return deps.log("push skipped: a stored endpoint is not of a known push service");
  const body = await encryptPush(payload, device);
  for (let attempt = 1; ; attempt++) {
    let response: Response | null = null;
    try {
      response = await deps.fetch(endpoint.href, {
        method: "POST",
        headers: {
          Authorization: await vapidAuthorization(endpoint, keys, deps.now()),
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(TTL_SECONDS),
        },
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Network error or timeout; the error itself may name the endpoint, so it is not logged.
    }
    if (response?.ok) return;
    const status = response?.status;
    // The subscription is gone for good.
    if (status === 404 || status === 410) return deleteDevice(deps.db, device.id);
    const retryable = status === undefined || status === 429 || status >= 500;
    const wait = (response && retryAfter(response, deps.now())) ?? RETRY_MS;
    if (!retryable || attempt === ATTEMPTS || wait > MAX_RETRY_MS) {
      return deps.log(`push to ${endpoint.hostname} failed: ${status ?? "network error"}`);
    }
    await deps.sleep(wait);
  }
}

/** One check: deals with every device that is due now. */
export async function runDaily(options: DailyOptions): Promise<void> {
  const deps = withDefaults(options);
  const { db } = deps;
  const time = localTime(deps.now(), deps.timeZone);
  if (dailyStep(time, null, true) === "wait") return;
  const devices = pendingDevices(db, time.day);
  if (devices.length === 0) return;
  const names = dueMemos(allEvents(db), time.day);
  const message = names.length > 0 ? { payload: new TextEncoder().encode(JSON.stringify(memoPayload(names))), keys: await vapidKeys(db) } : null;
  await Promise.all(
    devices.map(async (device) => {
      try {
        // Written before sending: a crash or a restart can never send twice.
        if (!claimDay(db, device.id, time.day) || !message) return;
        await deliver(deps, device, message.payload, message.keys);
      } catch (error) {
        deps.log(`push to a device failed: ${(error as Error).name}`);
      }
    }),
  );
}

/** Checks now and then every minute, never two checks at once. Returns a function that stops it. */
export function startDaily(options: DailyOptions, intervalMs = TICK_MS): () => void {
  const { log } = withDefaults(options);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runDaily(options);
    } catch (error) {
      log(`daily notification failed: ${(error as Error).message}`);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  void tick();
  return () => clearInterval(timer);
}
