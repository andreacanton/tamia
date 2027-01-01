import type { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allEvents } from "../src/db/events.ts";
import { openDb } from "../src/db/index.ts";
import { encryptPush } from "../src/push/crypto.ts";
import { dailyStep, dailyPayload, dueNames, firstDay, runDaily, startDaily, type DailyOptions } from "../src/push/daily.ts";
import { localTime } from "../src/push/time.ts";
import { addDevice, addItem, endpoint, subscription } from "./push-fixtures.ts";

const ROME = "Europe/Rome";
const at = (iso: string) => Date.parse(iso);
// 28 December in Rome is UTC+1.
const NINE = at("2026-12-28T08:00:00Z");
const TODAY = "2026-12-28";

let db: Database;
let calls: { url: string; init: RequestInit }[];
let logs: string[];
let sleeps: number[];
beforeEach(() => {
  db = openDb(":memory:");
  calls = [];
  logs = [];
  sleeps = [];
});

type Answer = Response | "offline";
/** A push service that answers the calls of each device in turn, 201 once the list is over. */
function run(now: number, answers: Record<string, Answer[]> = {}, over: Partial<DailyOptions> = {}) {
  return runDaily({
    db,
    timeZone: ROME,
    now: () => now,
    sleep: async (ms) => void sleeps.push(ms),
    log: (m) => void logs.push(m),
    fetch: async (url, init) => {
      calls.push({ url, init });
      const answer = answers[url.split("/").at(-1)!]?.shift() ?? new Response(null, { status: 201 });
      if (answer === "offline") throw new TypeError(`cannot reach ${url}`);
      return answer;
    },
    ...over,
  });
}

const sentTo = () => calls.map((c) => c.url.split("/").at(-1));
const marks = () =>
  db.query<{ endpoint: string; day: string | null }, []>("SELECT endpoint, last_notified_on AS day FROM push_device ORDER BY id").all();
const day = () => marks()[0]!.day;
const due = () => addItem(db, "Pulire i filtri", { dueOn: TODAY });
const status = (code: number, headers?: Record<string, string>) => new Response(null, { status: code, headers });

describe("when to send", () => {
  test("the decision", () => {
    const time = (hour: number, minute = 0) => ({ day: TODAY, hour, minute });
    expect(dailyStep(time(8), null, true)).toBe("wait");
    expect(dailyStep(time(9), null, true)).toBe("send");
    expect(dailyStep(time(9), null, false)).toBe("skip");
    expect(dailyStep(time(20), "2026-12-27", true)).toBe("send");
    expect(dailyStep(time(21), "2026-12-27", true)).toBe("wait");
    expect(dailyStep(time(10), TODAY, true)).toBe("wait");
    // A clock or zone moved back does not send a second time.
    expect(dailyStep(time(10), "2026-12-29", true)).toBe("wait");
    expect(firstDay(time(8))).toBeNull();
    expect(firstDay(time(9))).toBe(TODAY);
  });

  test("the decision at another time", () => {
    const time = (hour: number, minute = 0) => ({ day: TODAY, hour, minute });
    const at = 18 * 60 + 30;
    expect(dailyStep(time(18, 29), null, true, at)).toBe("wait");
    expect(dailyStep(time(18, 30), null, true, at)).toBe("send");
    expect(dailyStep(time(20, 59), null, true, at)).toBe("send");
    expect(dailyStep(time(21, 30), null, true, at)).toBe("wait");
    // After 20:00 a time has an hour to catch up.
    expect(dailyStep(time(22, 29), null, true, 21 * 60 + 30)).toBe("send");
    expect(dailyStep(time(22, 30), null, true, 21 * 60 + 30)).toBe("wait");
    expect(firstDay(time(18, 29), at)).toBeNull();
    expect(firstDay(time(18, 30), at)).toBe(TODAY);
  });

  test("each device is notified at its own time", async () => {
    due();
    addDevice(db, "early");
    addDevice(db, "late");
    db.run(`UPDATE push_device SET notify_at = ${18 * 60} WHERE endpoint LIKE '%late'`);
    await run(NINE);
    expect(sentTo()).toEqual(["early"]);
    await run(at("2026-12-28T17:00:00Z")); // 18:00
    expect(sentTo()).toEqual(["early", "late"]);
  });

  test("nothing before 9:00, then one notification, once", async () => {
    due();
    addDevice(db, "a");
    await run(NINE - 60_000);
    expect(calls).toHaveLength(0);
    expect(day()).toBeNull();
    await run(NINE);
    await run(NINE + 60_000);
    await run(NINE + 6 * 3600_000);
    expect(sentTo()).toEqual(["a"]);
    expect(day()).toBe(TODAY);
    await run(NINE + 24 * 3600_000);
    expect(calls).toHaveLength(2);
  });

  test("the request: encrypted body, VAPID, TTL, no redirects, a timeout", async () => {
    due();
    addDevice(db, "a");
    await run(NINE);
    const { url, init } = calls[0]!;
    expect(url).toBe(endpoint("a"));
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.TTL).toBe("43200");
    expect(headers.Authorization).toMatch(/^vapid t=[\w.-]+, k=[\w-]{87}$/);
    expect((init.body as Uint8Array).length).toBeLessThan(4096);
    expect(new TextDecoder().decode(init.body as Uint8Array)).not.toContain("filtri");
  });

  test("an undated memo, a future one and a thing to buy never notify; the day is marked", async () => {
    addItem(db, "Chiamare l'idraulico", {});
    addItem(db, "Cambiare gomme", { dueOn: "2026-12-30", noticeDays: 1 });
    addItem(db, "Latte", { state: "needed", dueOn: TODAY });
    addDevice(db, "a");
    await run(NINE);
    expect(calls).toHaveLength(0);
    expect(day()).toBe(TODAY);
    // A memo added after 9:00 does not notify that day.
    due();
    await run(NINE + 3600_000);
    expect(calls).toHaveLength(0);
  });

  test("a memo in its notice days and a late one do notify", async () => {
    for (const fields of [{ dueOn: "2026-12-30", noticeDays: 2 }, { dueOn: "2026-12-01" }]) {
      db = openDb(":memory:");
      calls = [];
      addItem(db, "Cambiare gomme", fields);
      addDevice(db, "a");
      await run(NINE);
      expect(calls).toHaveLength(1);
    }
  });

  test("a server that was off catches up until 21:00", async () => {
    due();
    addDevice(db, "a");
    await run(at("2026-12-28T20:00:00Z")); // 21:00 in Rome
    expect(calls).toHaveLength(0);
    await run(at("2026-12-28T19:59:00Z"));
    expect(calls).toHaveLength(1);
  });

  test("a device that subscribed after 9:00 starts the next day", async () => {
    due();
    addDevice(db, "a", firstDay(localTime(NINE + 1, ROME)));
    await run(NINE + 60_000);
    expect(calls).toHaveLength(0);
    await run(NINE + 24 * 3600_000);
    expect(calls).toHaveLength(1);
  });

  test("9:00 is that of the zone, across the DST changes and in zones far from this machine's", async () => {
    const cases: [string, string, string][] = [
      // zone, the last minute before 9:00, the day there
      [ROME, "2026-03-28T07:59:00Z", "2026-03-28"],
      [ROME, "2026-03-29T06:59:00Z", "2026-03-29"],
      [ROME, "2026-10-25T07:59:00Z", "2026-10-25"],
      ["America/New_York", "2026-12-28T13:59:00Z", TODAY],
      ["Pacific/Auckland", "2026-12-27T19:59:00Z", TODAY],
      ["Asia/Kolkata", "2026-12-28T03:29:00Z", TODAY],
    ];
    for (const [timeZone, before, local] of cases) {
      db = openDb(":memory:");
      calls = [];
      addItem(db, "Pulire i filtri", { dueOn: local });
      addDevice(db, "a");
      await run(at(before), {}, { timeZone });
      expect([timeZone, before, calls.length]).toEqual([timeZone, before, 0]);
      await run(at(before) + 60_000, {}, { timeZone });
      expect([timeZone, before, calls.length]).toEqual([timeZone, before, 1]);
      expect(day()).toBe(local);
    }
  });
});

describe("delivery", () => {
  beforeEach(() => {
    due();
    addDevice(db, "a");
  });

  test("the day is written before sending, so a restart cannot send twice", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tamia-push-"));
    const path = join(dir, "tamia.db");
    db = openDb(path);
    due();
    addDevice(db, "a");
    const { promise: started, resolve } = Promise.withResolvers<void>();
    let atSend: string | null = null;
    // The process stops while the request is in flight: it never gets an answer.
    void run(NINE, {}, {
      fetch: () => {
        atSend = day();
        resolve();
        return new Promise<Response>(() => {});
      },
    });
    await started;
    expect(atSend as string | null).toBe(TODAY);
    db.close();
    db = openDb(path);
    await run(NINE + 60_000);
    expect(calls).toHaveLength(0);
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  test("network errors, 429 and 5xx are retried a few times, then given up for the day", async () => {
    await run(NINE, { a: ["offline", status(503, { "Retry-After": "5" }), status(429)] });
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([2000, 5000]);
    expect(logs).toEqual(["push to fcm.googleapis.com failed: 429"]);
    await run(NINE + 60_000);
    expect(calls).toHaveLength(3);
    expect(marks()).toHaveLength(1);
  });

  test("a retry that succeeds is the last", async () => {
    await run(NINE, { a: ["offline"] });
    expect(calls).toHaveLength(2);
    expect(logs).toEqual([]);
  });

  test("a long Retry-After, as seconds or as a date, ends the day", async () => {
    for (const value of ["3600", new Date(NINE + 120_000).toUTCString()]) {
      db = openDb(":memory:");
      calls = [];
      due();
      addDevice(db, "a");
      await run(NINE, { a: [status(429, { "Retry-After": value })] });
      expect(calls).toHaveLength(1);
      expect(sleeps).toEqual([]);
    }
  });

  test("404 and 410 delete the device", async () => {
    for (const code of [404, 410]) {
      addDevice(db, "a");
      await run(NINE, { a: [status(code)] });
      expect(marks()).toEqual([]);
    }
  });

  test("other failures, redirects included, keep the device and log neither endpoint nor key", async () => {
    for (const [i, code] of [301, 400, 403].entries()) {
      await run(NINE + i * 24 * 3600_000, { a: [status(code, { Location: "https://evil.example/" })] });
    }
    expect(calls).toHaveLength(3);
    expect(marks()).toHaveLength(1);
    expect(logs).toEqual([301, 400, 403].map((code) => `push to fcm.googleapis.com failed: ${code}`));
  });

  test("a failing device does not stop the others", async () => {
    addDevice(db, "b", null, "bob@example.com");
    addDevice(db, "c");
    // A broken stored key makes the encryption itself throw.
    db.run("UPDATE push_device SET p256dh = 'AAAA' WHERE endpoint LIKE '%/b'");
    await run(NINE, { a: ["offline", "offline", "offline"] });
    expect(sentTo().filter((d) => d === "c")).toHaveLength(1);
    expect(logs).toHaveLength(2);
    expect(logs.join()).not.toContain("/fcm/");
    expect(marks().map((m) => m.day)).toEqual([TODAY, TODAY, TODAY]);
  });

  test("a stored endpoint outside the allow list is never called", async () => {
    db.run("UPDATE push_device SET endpoint = 'https://fcm.googleapis.com.evil.example/x'");
    await run(NINE);
    expect(calls).toHaveLength(0);
    expect(logs).toHaveLength(1);
  });
});

const names = (memos: string[], expiring: string[] = []) => dailyPayload({ memos, expiring })!;

test("the payload names up to three memos, or up to three things to consume, or both", () => {
  expect(names(["Pulire i filtri"])).toEqual({ title: "Da ricordare", body: "Pulire i filtri", open: "memo" });
  expect(names(["A", "B", "C"]).body).toBe("A, B, C");
  expect(names(["A", "B", "C", "D"]).body).toBe("A, B, C e un altro");
  expect(names(["A", "B", "C", "D", "E"]).body).toBe("A, B, C e altri 2");
  expect(names([], ["A", "B", "C", "D"])).toEqual({ title: "Da consumare", body: "A, B, C e un altro", open: "pantry" });
  expect(names(["A", "B", "C", "D", "E"], ["F", "G"])).toEqual({
    title: "Da ricordare e da consumare",
    body: "Da ricordare: A, B, C e altri 2\nDa consumare: F, G",
    open: "home",
  });
  expect(dailyPayload({ memos: [], expiring: [] })).toBeNull();
});

test("the longest payload fits in one push", async () => {
  // Four bytes a character, and control characters, which JSON writes in six.
  for (const char of ["🌱", "\u0001"]) {
    const long = names(Array(1000).fill(char.repeat(500)), Array(1000).fill(char.repeat(500)));
    const bytes = new TextEncoder().encode(JSON.stringify(long));
    // A push service takes 4096 bytes at most.
    expect((await encryptPush(bytes, subscription("a"))).length).toBeLessThanOrEqual(4096);
    expect(long.body).toContain("…");
    expect(long.body).not.toContain("\ufffd");
  }
  const whole = "🌱".repeat(80);
  expect(names([whole]).body).toBe(whole);
});

/** A tracked item of the catalog: what the pantry holds. */
const pantryItem = (name: string, lots: Record<string, number>, fields: Record<string, unknown> = {}) =>
  addItem(db, name, { state: "catalog", track: "expiry", ...fields }, lots);

describe("expiry dates", () => {
  beforeEach(() => addDevice(db, "a"));

  test("something to consume notifies on its own, and again each day until consumed", async () => {
    pantryItem("Yogurt", { "2026-12-01": 1 });
    await run(NINE);
    await run(NINE + 60_000);
    expect(calls).toHaveLength(1);
    await run(NINE + 24 * 3600_000);
    expect(calls).toHaveLength(2);
  });

  test("memos and expiry dates make one notification a day", async () => {
    due();
    pantryItem("Yogurt", { [TODAY]: 1 });
    await run(NINE);
    await run(NINE + 3600_000);
    expect(calls).toHaveLength(1);
  });

  test("it notifies from the first day of the notice, 3 days unless changed", async () => {
    pantryItem("Yogurt", { "2027-01-01": 1 });
    pantryItem("Pesto", { "2026-12-30": 1 }, { expiryNoticeDays: 0 });
    await run(NINE);
    expect(calls).toHaveLength(0);
    expect(day()).toBe(TODAY);
    await run(NINE + 24 * 3600_000);
    expect(calls).toHaveLength(1);
    expect(dueNames(allEvents(db), "2026-12-29").expiring).toEqual(["Yogurt"]);
  });

  test("a count, a threshold, a purchase to put away and what is used up never notify", async () => {
    pantryItem("Caffè", {}, { track: "count", stockMin: 2 });
    pantryItem("Ricotta", { [TODAY]: 0 }, { track: "both" });
    pantryItem("Burro", { [TODAY]: 1 }, { track: "none" });
    pantryItem("Latte", {}, { boughtAt: NINE - 3600_000 });
    await run(NINE);
    expect(calls).toHaveLength(0);
    expect(day()).toBe(TODAY);
  });

  test("earliest date first, then by name, once each, apart from the memos", () => {
    pantryItem("Yogurt", { [TODAY]: 1 });
    pantryItem("Pesto", { "2026-12-01": 1, [TODAY]: 1, "": 1 }, { track: "both", state: "needed" });
    pantryItem("Burro", { [TODAY]: 1 });
    addItem(db, "Pulire i filtri", { dueOn: TODAY });
    expect(dueNames(allEvents(db), TODAY)).toEqual({ memos: ["Pulire i filtri"], expiring: ["Pesto", "Burro", "Yogurt"] });
  });
});

test("the timer checks at once, never overlaps, never throws and stops", async () => {
  due();
  addDevice(db, "a");
  addDevice(db, "b");
  let clock = 0;
  let release = () => {};
  const stop = startDaily(
    {
      db,
      timeZone: ROME,
      now: () => (clock++, NINE),
      log: (m) => void logs.push(m),
      fetch: () => new Promise<Response>((resolve) => (release = () => resolve(status(201)))),
    },
    5,
  );
  await Bun.sleep(40);
  // One check is still waiting on its answers: no other one started.
  const during = clock;
  await Bun.sleep(30);
  expect(clock).toBe(during);
  release();
  stop();

  const failing = startDaily({ db, timeZone: "Nowhere/Nothing", log: (m) => void logs.push(m) }, 5);
  await Bun.sleep(30);
  failing();
  expect(logs.length).toBeGreaterThan(1);
  expect(logs[0]).toContain("daily notification failed");
  const after = logs.length;
  await Bun.sleep(30);
  expect(logs).toHaveLength(after);
});
