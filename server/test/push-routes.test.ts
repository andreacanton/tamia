import type { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { Database as Sqlite } from "bun:sqlite";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db/index.ts";
import { loadMigrations, migrate } from "../src/db/migrate.ts";
import { MAX_DEVICES_PER_USER } from "../src/push/devices.ts";
import { pushEndpoint } from "../src/push/subscription.ts";
import { endpoint, RFC, subscription } from "./push-fixtures.ts";

const ALICE = { "Tailscale-User-Login": "alice@example.com" };
const BOB = { "Tailscale-User-Login": "bob@example.com" };

let db: Database;
let now: number;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  db = openDb(":memory:");
  now = Date.parse("2026-12-28T07:00:00Z"); // 8:00 in Rome
  app = createApp({ db, push: { timeZone: "Europe/Rome", now: () => now } });
});

const send = (method: string, body: unknown, headers: Record<string, string> = ALICE) =>
  app.request("/api/push/subscription", {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const body = (name: string, over: Record<string, unknown> = {}) => {
  const { endpoint, p256dh, auth } = subscription(name);
  return { endpoint, expirationTime: null, keys: { p256dh, auth }, ...over };
};
const rows = () =>
  db
    .query<{ endpoint: string; login: string; day: string | null }, []>(
      `SELECT d.endpoint, u.tailscale_login AS login, d.last_notified_on AS day
       FROM push_device d JOIN user u ON u.id = d.user_id ORDER BY d.id`,
    )
    .all();

test("the public key is made once and kept", async () => {
  const key = async () => ((await (await app.request("/api/push/key", { headers: ALICE })).json()) as { key: string }).key;
  const [a, b] = await Promise.all([key(), key()]);
  expect(a).toMatch(/^[\w-]{87}$/);
  expect(b).toBe(a);
  expect(await key()).toBe(a);
  expect(db.query<{ n: number }, []>("SELECT count(*) AS n FROM push_key").get()!.n).toBe(1);
});

test("identity and cross-site rules apply", async () => {
  expect((await app.request("/api/push/key")).status).toBe(401);
  for (const method of ["POST", "DELETE"]) {
    expect((await send(method, body("a"), { ...ALICE, "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
  }
  expect(rows()).toEqual([]);
});

test("subscribing again keeps the device and the day it was last dealt with", async () => {
  expect((await send("POST", body("a"))).status).toBe(204);
  expect(rows()).toEqual([{ endpoint: endpoint("a"), login: "alice@example.com", day: null }]);
  now += 3 * 3600_000; // after 9:00
  await send("POST", body("a"), BOB);
  await send("POST", body("b"));
  expect(rows()).toEqual([
    { endpoint: endpoint("a"), login: "bob@example.com", day: null },
    { endpoint: endpoint("b"), login: "alice@example.com", day: "2026-12-28" },
  ]);
  now += 24 * 3600_000;
  await send("POST", body("b"));
  expect(rows()[1]!.day).toBe("2026-12-28");
});

test("only one's own device can be removed", async () => {
  await send("POST", body("a"));
  expect((await send("DELETE", { endpoint: endpoint("a") }, BOB)).status).toBe(204);
  expect(rows()).toHaveLength(1);
  expect((await send("DELETE", {})).status).toBe(400);
  expect((await send("DELETE", { endpoint: endpoint("a") })).status).toBe(204);
  expect(rows()).toEqual([]);
});

test(`a user keeps at most ${MAX_DEVICES_PER_USER} devices, the oldest go first`, async () => {
  await send("POST", body("other"), BOB);
  for (let i = 0; i < MAX_DEVICES_PER_USER + 2; i++) await send("POST", body(`d${i}`));
  const mine = rows().filter((r) => r.login === "alice@example.com");
  expect(mine).toHaveLength(MAX_DEVICES_PER_USER);
  expect(mine[0]!.endpoint).toBe(endpoint("d2"));
  expect(rows()).toHaveLength(MAX_DEVICES_PER_USER + 1);
});

test("the known push services are accepted", () => {
  for (const url of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://db5p.notify.windows.com/w/?token=abc",
    "https://fcm.googleapis.com:443/fcm/send/abc",
  ]) {
    expect([url, pushEndpoint(url) !== null]).toEqual([url, true]);
  }
});

test("any other address is refused", async () => {
  for (const url of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilfcm.googleapis.com/x",
    "https://evilpush.apple.com/x",
    "https://push.apple.com/x",
    "https://notify.windows.com.evil.example/x",
    "https://evil.example/fcm.googleapis.com",
    "https://evil.example/?h=.push.apple.com",
    "https://fcm.googleapis.com@evil.example/x",
    "https://user:secret@fcm.googleapis.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com./x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://localhost/x",
    "file:///etc/passwd",
    "not a url",
    `https://fcm.googleapis.com/${"a".repeat(2048)}`,
  ]) {
    expect([url, pushEndpoint(url)]).toEqual([url, null]);
    expect((await send("POST", body("a", { endpoint: url }))).status).toBe(400);
  }
  expect(rows()).toEqual([]);
});

test("malformed subscriptions and keys are refused", async () => {
  const offCurve = Buffer.from([4, ...new Uint8Array(63), 1]).toString("base64url");
  const compressed = Buffer.from([2, ...new Uint8Array(64)]).toString("base64url");
  for (const bad of [
    null,
    {},
    body("a", { keys: null }),
    body("a", { keys: { p256dh: offCurve, auth: RFC.auth } }),
    body("a", { keys: { p256dh: compressed, auth: RFC.auth } }),
    body("a", { keys: { p256dh: RFC.uaPublic.slice(0, -2), auth: RFC.auth } }),
    body("a", { keys: { p256dh: RFC.uaPublic, auth: "c2hvcnQ" } }),
    body("a", { keys: { p256dh: RFC.uaPublic, auth: `${RFC.auth.slice(0, -1)}!` } }),
    body("a", { keys: { p256dh: RFC.uaPublic, auth: 16 } }),
  ]) {
    expect((await send("POST", bad)).status).toBe(400);
  }
  expect(rows()).toEqual([]);
});

test("migration 003 adds the push tables to a version 2 database and keeps its data", () => {
  const old = new Sqlite(":memory:", { strict: true });
  migrate(old, loadMigrations().slice(0, 2));
  old.run("INSERT INTO user (tailscale_login, name) VALUES ('alice@example.com', 'Alice')");
  old.run(
    `INSERT INTO event (id, entity, entity_id, field, value, at, client_id, author_id)
     VALUES ('e1', 'item', 'i1', 'name', '"Latte"', 1, 'phone-1', 1)`,
  );
  expect(migrate(old, loadMigrations().slice(0, 3))).toBe(1);
  const count = (table: string) => old.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()!.n;
  expect([count("user"), count("event"), count("push_device"), count("push_key")]).toEqual([1, 1, 0, 0]);
  // The rollback in the README: an older image needs version 2 again, and coming back keeps the devices.
  old.run("INSERT INTO push_key (id, public_key, private_key) VALUES (1, 'p', 's')");
  old.run("PRAGMA user_version = 2");
  expect(migrate(old, loadMigrations().slice(0, 3))).toBe(1);
  expect(count("push_key")).toBe(1);
});

test("migration 004 gives the devices already there the time of 9:00", () => {
  const old = new Sqlite(":memory:", { strict: true });
  migrate(old, loadMigrations().slice(0, 3));
  old.run("INSERT INTO user (tailscale_login, name) VALUES ('alice@example.com', 'Alice')");
  old.run("INSERT INTO push_device (endpoint, p256dh, auth, user_id) VALUES ('e', 'p', 'a', 1)");
  expect(migrate(old)).toBe(1);
  expect(old.query<{ notify_at: number }, []>("SELECT notify_at FROM push_device").get()!.notify_at).toBe(540);
});

describe("the time of the notification", () => {
  const put = (time: unknown, name = "a", headers: Record<string, string> = ALICE) =>
    app.request("/api/push/time", {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: endpoint(name), time }),
    });
  const read = async (name = "a", headers: Record<string, string> = ALICE) => {
    const response = await app.request(`/api/push/time?endpoint=${encodeURIComponent(endpoint(name))}`, { headers });
    return [response.status, response.status === 200 ? ((await response.json()) as { time: string }).time : null];
  };

  test("a device starts at 9:00 and keeps the time it was given, also when it subscribes again", async () => {
    await send("POST", body("a"));
    expect(await read()).toEqual([200, "09:00"]);
    expect((await put("18:30")).status).toBe(204);
    expect(await read()).toEqual([200, "18:30"]);
    await send("POST", body("a"));
    expect(await read()).toEqual([200, "18:30"]);
  });

  test("only one's own device, and only a time of day", async () => {
    await send("POST", body("a"));
    expect((await put("18:30", "a", BOB)).status).toBe(404);
    expect(await read("a", BOB)).toEqual([404, null]);
    expect(await read("b")).toEqual([404, null]);
    for (const time of ["24:00", "9:00", "09:60", "", null, 900]) expect((await put(time)).status).toBe(400);
    expect(await read()).toEqual([200, "09:00"]);
    expect((await put("10:00", "a", { ...ALICE, "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
  });

  test("a time already past today starts tomorrow, a later one still notifies today", async () => {
    now = Date.parse("2026-12-28T10:00:00Z"); // 11:00 in Rome
    await send("POST", body("a")); // after 9:00: starts tomorrow
    await send("POST", body("b"), ALICE);
    await put("12:00", "a");
    await put("10:30", "b");
    expect(rows().map((r) => r.day)).toEqual(["2026-12-28", "2026-12-28"]);
    db.run("UPDATE push_device SET last_notified_on = NULL");
    await put("12:00", "a");
    await put("10:30", "b");
    expect(rows().map((r) => r.day)).toEqual([null, "2026-12-28"]);
  });
});
