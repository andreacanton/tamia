// The daily notification: at the time of each device (9:00 until changed), one to each device when a dated memo is to do
// or something in the pantry is to consume.

import type { Database } from "bun:sqlite";
import { memoView, pantryView, project, type DomainEvent } from "@tamia/domain";
import { allEvents } from "../db/events.ts";
import { encryptPush, vapidAuthorization, type VapidKeys } from "./crypto.ts";
import { claimDay, deleteDevice, pendingDevices, vapidKeys, type Device } from "./devices.ts";
import { pushEndpoint } from "./subscription.ts";
import { localTime, type LocalTime } from "./time.ts";

/** Minutes after midnight: 9:00, until a device asks for another time. */
export const NOTIFY_AT = 9 * 60;
/** A server that was off at the time catches up only before 21:00, or an hour after a later time. */
export const LAST_AT = 21 * 60;

const TICK_MS = 60_000;
/** A phone that stays off all day does not get the notification the day after. */
const TTL_SECONDS = 12 * 3600;
const TIMEOUT_MS = 10_000;
const ATTEMPTS = 3;
const RETRY_MS = 2_000;
/** A push service asking to wait longer than this is given up on for the day. */
const MAX_RETRY_MS = 30_000;
const MEMOS = "Da ricordare";
const EXPIRING = "Da consumare";
const BOTH = "Da ricordare e da consumare";
const NAMES = 3;
const MAX_NAME = 80;

const minutesOf = ({ hour, minute }: LocalTime) => hour * 60 + minute;

/** The day a device subscribing now counts as dealt with: after its time it starts from the next day. */
export const firstDay = (time: LocalTime, notifyAt = NOTIFY_AT): string | null => (minutesOf(time) >= notifyAt ? time.day : null);

export type Step = "wait" | "send" | "skip";

/** What to do now with a device: `skip` marks the day as done without sending. */
export function dailyStep(time: LocalTime, lastNotifiedOn: string | null, hasDue: boolean, notifyAt = NOTIFY_AT): Step {
  const { day } = time;
  const minutes = minutesOf(time);
  if (minutes < notifyAt || minutes >= Math.max(LAST_AT, notifyAt + 60)) return "wait";
  if (lastNotifiedOn !== null && lastNotifiedOn >= day) return "wait";
  return hasDue ? "send" : "skip";
}

/** What the notification of a day names, each list in the order it is named. */
export interface Due {
  memos: string[];
  expiring: string[];
}

/**
 * The dated memos to do on `today`, late ones first, then by date (undated ones never notify), and what is
 * to consume, as the screens show it, earliest date first.
 */
export function dueNames(events: readonly DomainEvent[], today: string): Due {
  const state = project(events);
  return {
    memos: memoView(state, today)
      .due.map((r) => r.item)
      .filter((item) => item.dueOn !== null)
      .sort((a, b) => a.dueOn!.localeCompare(b.dueOn!) || a.name.localeCompare(b.name, "it"))
      .map((item) => item.name),
    // An item with several dates is named once, at its first.
    expiring: [...new Set(pantryView(state, today).toConsume.map((r) => r.item))].map((item) => item.name),
  };
}

const short = (name: string) => {
  const chars = [...name];
  return chars.length > MAX_NAME ? `${chars.slice(0, MAX_NAME - 1).join("")}…` : name;
};

const list = (names: readonly string[]) => {
  const rest = names.length - NAMES;
  const more = rest <= 0 ? "" : rest === 1 ? " e un altro" : ` e altri ${rest}`;
  return names.slice(0, NAMES).map(short).join(", ") + more;
};

/** `open` is the screen a tap leads to: a word the service worker knows, never a URL. */
export interface Payload {
  title: string;
  body: string;
  open: "memo" | "pantry" | "home";
}

/** The message of the day; null when there is nothing to say. */
export function dailyPayload({ memos, expiring }: Due): Payload | null {
  if (memos.length > 0 && expiring.length > 0) {
    return { title: BOTH, body: `${MEMOS}: ${list(memos)}\n${EXPIRING}: ${list(expiring)}`, open: "home" };
  }
  if (expiring.length > 0) return { title: EXPIRING, body: list(expiring), open: "pantry" };
  return memos.length > 0 ? { title: MEMOS, body: list(memos), open: "memo" } : null;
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
  const devices = pendingDevices(db, time.day).filter((device) => dailyStep(time, null, true, device.notifyAt) !== "wait");
  if (devices.length === 0) return;
  const content = dailyPayload(dueNames(allEvents(db), time.day));
  const message = content ? { payload: new TextEncoder().encode(JSON.stringify(content)), keys: await vapidKeys(db) } : null;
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
