import { describe, expect, test } from "bun:test";
import { precacheVersion } from "../precache.ts";
import { homeView } from "@tamia/domain";
import { createMemoryPersistence, createMemoryServer, createStore, type Persistence, type Transport } from "../src/store/index.ts";

function counter(prefix = "id") {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function makeStore(server: ReturnType<typeof createMemoryServer>, clientId = "a", transport?: Transport) {
  const conn = server.connect();
  let t = 1_000;
  const store = createStore({ clientId, transport: transport ?? conn, now: () => (t += 10), newId: counter(clientId) });
  return { store, conn };
}

const needed = (s: ReturnType<typeof createStore>) => homeView(s.getState().domain, "2026-03-10").needed.map((r) => r.item.name);

describe("store", () => {
  test("dispatch updates the state before the transport answers", async () => {
    const server = createMemoryServer();
    const conn = server.connect();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: Transport = { push: async (e) => (await gate, conn.push(e)), pull: (a) => conn.pull(a) };
    const { store } = makeStore(server, "a", slow);
    store.dispatch({ type: "add", text: "Latte" });
    expect(needed(store)).toEqual(["Latte"]);
    expect(store.status).toBe("syncing");
    expect(server.events).toHaveLength(0);
    release();
    await store.sync();
    expect(server.events.length).toBeGreaterThan(0);
    expect(store.status).toBe("idle");
    expect(store.getState().pending).toBe(0);
  });

  test("loading lasts until there are items, or until the first sync ends without any", async () => {
    const server = createMemoryServer();
    const conn = server.connect();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: Transport = { push: (e) => conn.push(e), pull: async (a) => (await gate, conn.pull(a)) };
    const { store } = makeStore(server, "a", slow);
    const started = store.start();
    await Promise.resolve();
    expect(store.getState().loading).toBe(true);
    release();
    await started;
    expect(store.getState().loading).toBe(false);
    store.stop();

    const { store: offline, conn: down } = makeStore(server, "b");
    down.offline = true;
    await offline.start();
    expect(offline.getState().loading).toBe(false);
    offline.stop();

    const { store: early } = makeStore(server, "c", slow);
    early.dispatch({ type: "add", text: "Latte" });
    expect(early.getState().loading).toBe(false);
  });

  test("a failed send stays pending and a later sync delivers it once", async () => {
    const server = createMemoryServer();
    const { store, conn } = makeStore(server);
    conn.offline = true;
    store.dispatch({ type: "add", text: "Pane" });
    await store.sync();
    expect(store.status).toBe("error");
    expect(store.getState().pending).toBeGreaterThan(0);
    expect(server.events).toHaveLength(0);
    conn.offline = false;
    await store.sync();
    await store.sync();
    expect(store.status).toBe("idle");
    expect(store.getState().pending).toBe(0);
    const ids = server.events.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(store.getState().log.length);
  });

  test("two stores sharing a server converge after sync", async () => {
    const server = createMemoryServer(2);
    const a = makeStore(server, "a").store;
    const b = makeStore(server, "b").store;
    a.dispatch({ type: "add", text: "Latte" });
    b.dispatch({ type: "add", text: "Pane" });
    await a.sync();
    await b.sync();
    await a.sync();
    expect(needed(a)).toEqual(needed(b));
    expect(needed(a).sort()).toEqual(["Latte", "Pane"]);
  });

  test("undo after a check restores the previous state and syncs as new events", async () => {
    const server = createMemoryServer();
    const { store } = makeStore(server);
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain, "2026-03-10").needed[0]!.item.id;
    const checked = store.dispatch({ type: "check", itemId: id });
    expect(needed(store)).toEqual([]);
    const before = store.getState().log.length;
    store.undo(checked);
    expect(needed(store)).toEqual(["Latte"]);
    expect(store.getState().log.length).toBe(before + checked.length);
    await store.sync();
    expect(server.events).toHaveLength(before + checked.length);
  });

  test("undo wins even when the clock does not advance", () => {
    const server = createMemoryServer();
    const store = createStore({ clientId: "a", transport: server.connect(), now: () => 5_000, newId: counter() });
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain, "2026-03-10").needed[0]!.item.id;
    store.undo(store.dispatch({ type: "check", itemId: id }));
    expect(needed(store)).toEqual(["Latte"]);
  });

  test("quick add of an existing name in another case reactivates it, no duplicate", () => {
    const server = createMemoryServer();
    const { store } = makeStore(server);
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain, "2026-03-10").needed[0]!.item.id;
    store.dispatch({ type: "check", itemId: id });
    store.dispatch({ type: "add", text: "lATTE" });
    expect(store.getState().domain.items.size).toBe(1);
    expect(needed(store)).toEqual(["Latte"]);
  });

  test("dispatch with no change returns no events and does not notify", () => {
    const { store } = makeStore(createMemoryServer());
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain, "2026-03-10").needed[0]!.item.id;
    let calls = 0;
    store.subscribe(() => calls++);
    expect(store.dispatch({ type: "setState", itemId: id, state: "needed" })).toEqual([]);
    expect(calls).toBe(0);
  });

  test("start restores the saved log, including pending events", async () => {
    const server = createMemoryServer();
    const persistence = createMemoryPersistence();
    const conn = server.connect();
    conn.offline = true;
    const first = createStore({ clientId: "a", transport: conn, persistence, newId: counter() });
    first.dispatch({ type: "add", text: "Latte" });
    await first.sync();
    const second = createStore({ clientId: "a", transport: server.connect(), persistence, newId: counter("x") });
    conn.offline = false;
    await second.start();
    expect(needed(second)).toEqual(["Latte"]);
    expect(server.events.length).toBeGreaterThan(0);
  });

  test("a store restarted after dispatching offline restores the pending events and sends them once", async () => {
    const server = createMemoryServer();
    const persistence = createMemoryPersistence();
    const offline = server.connect();
    offline.offline = true;
    const first = createStore({ clientId: "a", transport: offline, persistence, newId: counter() });
    first.dispatch({ type: "add", text: "Latte" });
    await first.sync();
    await Promise.resolve();

    const conn = server.connect();
    conn.offline = true;
    const second = createStore({ clientId: "a", transport: conn, persistence, newId: counter("x") });
    await second.start();
    expect(needed(second)).toEqual(["Latte"]);
    expect(second.getState().pending).toBeGreaterThan(0);
    expect(server.events).toHaveLength(0);

    conn.offline = false;
    await second.sync();
    second.stop();
    expect(second.getState().pending).toBe(0);
    const ids = server.events.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(second.getState().log.length);
  });

  test("two stores on a live stream see each other's changes without sync()", async () => {
    const server = createMemoryServer();
    const a = makeStore(server, "a").store;
    const b = makeStore(server, "b").store;
    await a.start();
    await b.start();
    a.dispatch({ type: "add", text: "Latte" });
    await new Promise((r) => setTimeout(r, 20));
    expect(needed(b)).toEqual(["Latte"]);
    a.stop();
    b.stop();
  });

  test("while the stream is down a periodic sync keeps the store up to date", async () => {
    const server = createMemoryServer();
    const a = makeStore(server, "a").store;
    const conn = server.connect();
    const noStream: Transport = { push: conn.push, pull: conn.pull };
    const b = createStore({ clientId: "b", transport: noStream, pollMs: 10, newId: counter("b") });
    await b.start();
    a.dispatch({ type: "add", text: "Pane" });
    await a.sync();
    await new Promise((r) => setTimeout(r, 60));
    expect(needed(b)).toEqual(["Pane"]);
    b.stop();
  });

  test("events the server rejects as invalid are dropped, counted and the rest is sent", async () => {
    const server = createMemoryServer(100, { reject: (e) => e.field === "name" && e.value === "Rotto" });
    const { store } = makeStore(server);
    store.dispatch({ type: "add", text: "Rotto" });
    store.dispatch({ type: "add", text: "Latte" });
    await store.sync();
    expect(store.status).toBe("idle");
    expect(store.getState().pending).toBe(0);
    expect(needed(store)).toEqual(["Latte"]);
    expect(server.events.length).toBeGreaterThan(0);
    expect(store.getState().discarded).toBeGreaterThan(0);
    store.dismissDiscarded();
    expect(store.getState().discarded).toBe(0);
  });

  test("two tabs sharing one storage: the other tab's activity never removes a pending event", async () => {
    const server = createMemoryServer();
    const persistence = createMemoryPersistence();
    const offline = server.connect();
    offline.offline = true;
    const a = createStore({ clientId: "a", transport: offline, persistence, newId: counter("a") });
    const b = createStore({ clientId: "b", transport: server.connect(), persistence, newId: counter("b") });
    await a.start();
    await b.start();
    a.dispatch({ type: "add", text: "Latte" });
    await a.sync();
    const mine = a.getState().log.map((e) => e.id);
    b.dispatch({ type: "add", text: "Pane" });
    await b.sync();
    const saved = await persistence.load();
    for (const id of mine) {
      expect(saved.events.map((e) => e.id)).toContain(id);
      expect(saved.pending).toContain(id);
    }
    a.stop();
    b.stop();
  });

  test("dispatching before the load finishes keeps the previously persisted pending events", async () => {
    const server = createMemoryServer();
    const persistence = createMemoryPersistence();
    const offline = server.connect();
    offline.offline = true;
    const first = createStore({ clientId: "a", transport: offline, persistence, newId: counter("old") });
    first.dispatch({ type: "add", text: "Latte" });
    await first.sync();
    const oldIds = first.getState().log.map((e) => e.id);

    const conn = server.connect();
    conn.offline = true;
    const second = createStore({ clientId: "a", transport: conn, persistence, newId: counter("new") });
    second.dispatch({ type: "add", text: "Pane" });
    await second.start();
    expect(needed(second).sort()).toEqual(["Latte", "Pane"]);
    expect(second.getState().pending).toBe(second.getState().log.length);
    const saved = await persistence.load();
    for (const id of oldIds) expect(saved.pending).toContain(id);
    expect(saved.pending).toHaveLength(second.getState().log.length);
    second.stop();
  });

  test("a failed append is retried on the next change", async () => {
    const inner = createMemoryPersistence();
    let fail = true;
    const flaky: Persistence = {
      ...inner,
      append: async (events, options) => {
        if (fail) throw new Error("quota");
        return inner.append(events, options);
      },
    };
    const store = createStore({ clientId: "a", transport: createMemoryServer().connect(), persistence: flaky, newId: counter() });
    store.dispatch({ type: "add", text: "Latte" });
    await store.sync();
    expect((await inner.load()).events).toHaveLength(0);
    fail = false;
    store.dispatch({ type: "add", text: "Pane" });
    await store.sync();
    const saved = await inner.load();
    expect(saved.events.map((e) => e.id).sort()).toEqual(store.getState().log.map((e) => e.id).sort());
  });

  test("a clock corrected after events were dated far in the future does not get new events rejected", () => {
    let t = 10_000_000_000;
    const store = createStore({ clientId: "a", transport: createMemoryServer().connect(), now: () => t, newId: counter() });
    store.dispatch({ type: "add", text: "Latte" });
    t = 1_000_000;
    const events = store.dispatch({ type: "add", text: "Pane" });
    expect(events.every((e) => e.at < 1_100_000)).toBe(true);
  });
});

describe("undo of given events", () => {
  test("undoes exactly the events passed, not the last dispatch", () => {
    const { store } = makeStore(createMemoryServer());
    store.dispatch({ type: "add", text: "Latte" });
    store.dispatch({ type: "add", text: "Pane" });
    const [latte, pane] = homeView(store.getState().domain, "2026-03-10").needed.map((r) => r.item.id);
    const checkedLatte = store.dispatch({ type: "check", itemId: latte! });
    store.dispatch({ type: "check", itemId: pane! });
    store.undo(checkedLatte);
    expect(needed(store)).toEqual(["Latte"]);
  });

  test("every dispatch and undo moves dispatchCount, a no-op does not", () => {
    const { store } = makeStore(createMemoryServer());
    const start = store.getState().dispatchCount;
    const events = store.dispatch({ type: "add", text: "Latte" });
    expect(store.getState().dispatchCount).toBe(start + 1);
    expect(store.undo([])).toEqual([]);
    expect(store.getState().dispatchCount).toBe(start + 1);
    store.undo(events);
    expect(store.getState().dispatchCount).toBe(start + 2);
  });
});

describe("unusable local storage", () => {
  const broken = (): Persistence => ({
    load: () => new Promise(() => undefined),
    append: () => new Promise(() => undefined),
    acknowledge: () => new Promise(() => undefined),
    discard: () => new Promise(() => undefined),
    setSeq: () => new Promise(() => undefined),
  });

  test("start does not hang, falls back to memory, flags it and keeps syncing", async () => {
    const server = createMemoryServer();
    const store = createStore({ clientId: "a", transport: server.connect(), persistence: broken(), loadTimeoutMs: 20, newId: counter() });
    store.dispatch({ type: "add", text: "Latte" });
    await store.start();
    store.stop();
    expect(store.getState().storageUnavailable).toBe(true);
    expect(needed(store)).toEqual(["Latte"]);
    store.dispatch({ type: "add", text: "Pane" });
    await store.sync();
    expect(store.getState().pending).toBe(0);
    expect(server.events.length).toBeGreaterThan(0);
  });

  test("a rejecting load also falls back", async () => {
    const p = { ...broken(), load: () => Promise.reject(new Error("blocked")) };
    const store = createStore({ clientId: "a", transport: createMemoryServer().connect(), persistence: p, newId: counter() });
    await store.start();
    store.stop();
    expect(store.getState().storageUnavailable).toBe(true);
  });
});

describe("precache version", () => {
  test("changes when the content of index.html changes, not only the names", () => {
    const base = { "/index.html": "<html>a</html>", "/assets/app-1.js": "x" };
    expect(precacheVersion(base)).toBe(precacheVersion({ ...base }));
    expect(precacheVersion({ ...base, "/index.html": "<html>b</html>" })).not.toBe(precacheVersion(base));
  });
});
