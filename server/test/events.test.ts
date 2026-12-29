import type { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { Database as Sqlite } from "bun:sqlite";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db/index.ts";
import { loadMigrations, migrate } from "../src/db/migrate.ts";
import { createHub } from "../src/hub.ts";

const ALICE = { "Tailscale-User-Login": "alice@example.com" };
const BOB = { "Tailscale-User-Login": "bob@example.com" };

let db: Database;
let app: ReturnType<typeof createApp>;
beforeEach(() => {
  db = openDb(":memory:");
  app = createApp({ db, hub: createHub() });
});

let n = 0;
const ev = (over: Record<string, unknown> = {}) => ({
  id: `e${++n}`,
  entity: "item",
  entityId: "milk",
  field: "name",
  value: "Latte",
  at: 1_700_000_000_000 + n,
  clientId: "phone-1",
  ...over,
});

const post = (events: unknown[], headers: Record<string, string> = ALICE, extra: Record<string, unknown> = {}) =>
  app.request("/api/events", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ events, ...extra }),
  });
const count = () => db.query<{ n: number }, []>("SELECT count(*) AS n FROM event").get()!.n;

describe("migration 002", () => {
  test("a new database is at the latest version", () => {
    expect(db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version).toBe(loadMigrations().length);
  });

  test("a version 1 database keeps its users", () => {
    const old = new Sqlite(":memory:", { strict: true });
    migrate(old, loadMigrations().slice(0, 1));
    old.run("INSERT INTO user (tailscale_login, name) VALUES ('alice@example.com', 'Alice')");
    expect(migrate(old, loadMigrations().slice(0, 2))).toBe(1);
    expect(old.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version).toBe(2);
    expect(old.query<{ n: number }, []>("SELECT count(*) AS n FROM user").get()!.n).toBe(1);
  });
});

describe("POST /api/events", () => {
  test("posting the same batch twice stores it once with the same seq", async () => {
    const batch = [ev(), ev({ field: "unit", value: "kg" })];
    const a = await (await post(batch)).json();
    const b = await (await post(batch)).json();
    expect(a).toEqual({ seq: 2 });
    expect(b).toEqual(a);
    expect(count()).toBe(2);
  });

  test("an invalid event gives 400 with its index and stores nothing", async () => {
    const res = await post([ev(), ev({ value: "" })]);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ index: 1 });
    expect(count()).toBe(0);
  });

  test("the pantry fields are stored, and refused when out of range", async () => {
    const fields = { track: "both", expiryNoticeDays: 3, stockMin: 1, shelfDays: 10, putAwayAt: 1_700_000_000_000 };
    expect((await post(Object.entries(fields).map(([field, value]) => ev({ field, value })))).status).toBe(200);
    const lot = { entity: "lot", field: "pieces" };
    expect((await post(["milk|2026-03-20", "milk|"].map((entityId) => ev({ ...lot, entityId, value: 2 })))).status).toBe(200);
    expect((await post([ev({ ...lot, entityId: "milk|", value: -1 })])).status).toBe(400);
    expect((await post([ev({ ...lot, entityId: "milk", value: 1 })])).status).toBe(400);
    expect(count()).toBe(7);
  });

  test("an event more than 24 h in the future is refused", async () => {
    const res = await post([ev({ at: Date.now() + 25 * 3600 * 1000 })]);
    expect(res.status).toBe(400);
    expect(count()).toBe(0);
  });

  test("batch size must be 1 to 500", async () => {
    expect((await post([])).status).toBe(400);
    expect((await post(Array.from({ length: 501 }, () => ev()))).status).toBe(400);
    expect((await post(Array.from({ length: 500 }, () => ev()))).status).toBe(200);
  });

  test("the author comes from the identity, not from the body", async () => {
    await post([ev({ author: "bob@example.com" })], ALICE);
    await post([ev()], BOB);
    const res = await app.request("/api/events", { headers: ALICE });
    const { events } = (await res.json()) as { events: { author: string }[] };
    expect(events.map((e) => e.author)).toEqual(["alice@example.com", "bob@example.com"]);
  });

  test("a cross-site post is refused", async () => {
    const res = await post([ev()], { ...ALICE, "Sec-Fetch-Site": "cross-site" });
    expect(res.status).toBe(403);
    expect(count()).toBe(0);
  });

  test("prev survives a round trip, including null", async () => {
    await post([ev({ field: "brand", value: "Fresco", prev: null }), ev({ field: "note", value: "x" })]);
    const { events } = (await (await app.request("/api/events", { headers: ALICE })).json()) as {
      events: Record<string, unknown>[];
    };
    expect(events[0]).toMatchObject({ value: "Fresco", prev: null, seq: 1 });
    expect("prev" in events[1]!).toBe(false);
  });
});

describe("GET /api/events", () => {
  test("returns events after a seq, in order, and pages with more", async () => {
    await post(Array.from({ length: 5 }, () => ev()));
    const get = async (q: string) =>
      (await (await app.request(`/api/events?${q}`, { headers: ALICE })).json()) as {
        events: { seq: number }[];
        seq: number;
        more: boolean;
      };
    const first = await get("after=0&limit=2");
    expect(first.events.map((e) => e.seq)).toEqual([1, 2]);
    expect(first).toMatchObject({ seq: 2, more: true });
    const rest = await get(`after=${first.seq}`);
    expect(rest.events.map((e) => e.seq)).toEqual([3, 4, 5]);
    expect(rest).toMatchObject({ seq: 5, more: false });
    expect(await get("after=9")).toEqual({ events: [], seq: 9, more: false });
  });
});

describe("GET /api/stream", () => {
  /** Reads SSE frames from a response until `want` frames with data arrived. */
  async function frames(res: Response, want: number) {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const out: { id?: string; event?: string; data?: string }[] = [];
    while (out.length < want) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value);
      let i: number;
      while ((i = buffer.indexOf("\n\n")) >= 0) {
        const raw = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        const f: Record<string, string> = {};
        for (const line of raw.split("\n")) {
          const m = /^(\w+): ?(.*)$/.exec(line);
          if (m) f[m[1]!] = m[2]!;
        }
        if (f.data) out.push(f);
      }
    }
    await reader.cancel();
    return out;
  }

  test("sends the backlog, then events posted by another user", async () => {
    await post([ev({ id: "old" })]);
    const res = await app.request("/api/stream", { headers: BOB });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reading = frames(res, 2);
    await post([ev({ id: "new" })], ALICE);
    const got = await reading;
    expect(got.map((f) => [f.event, f.id])).toEqual([
      ["events", "1"],
      ["events", "2"],
    ]);
    expect(JSON.parse(got[1]!.data!)).toMatchObject([{ id: "new", seq: 2, author: "alice@example.com" }]);
  });

  test("Last-Event-ID resumes without gaps", async () => {
    await post([ev(), ev(), ev()]);
    const res = await app.request("/api/stream", { headers: { ...ALICE, "Last-Event-ID": "1" } });
    const [frame] = await frames(res, 1);
    expect(frame!.id).toBe("3");
    expect((JSON.parse(frame!.data!) as { seq: number }[]).map((e) => e.seq)).toEqual([2, 3]);
  });

  test("?after= works like Last-Event-ID", async () => {
    await post([ev(), ev()]);
    const res = await app.request("/api/stream?after=1", { headers: ALICE });
    const [frame] = await frames(res, 1);
    expect(frame!.id).toBe("2");
  });
});
