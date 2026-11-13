import { describe, expect, test } from "bun:test";
import { homeView, recentlyChecked } from "@tamia/domain";
import { createMemoryPersistence, createMemoryServer, createStore, type Transport } from "../src/store/index.ts";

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

const needed = (s: ReturnType<typeof createStore>) => homeView(s.getState().domain).needed.map((r) => r.item.name);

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

  test("undoLast after a check restores the previous state and syncs as new events", async () => {
    const server = createMemoryServer();
    const { store } = makeStore(server);
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain).needed[0]!.item.id;
    store.dispatch({ type: "check", itemId: id });
    expect(needed(store)).toEqual([]);
    expect(store.getState().canUndo).toBe(true);
    const before = store.getState().log.length;
    store.undoLast();
    expect(needed(store)).toEqual(["Latte"]);
    expect(store.getState().log.length).toBe(before + 1);
    expect(store.getState().canUndo).toBe(false);
    await store.sync();
    expect(server.events).toHaveLength(before + 1);
    expect(recentlyChecked(store.getState().log, 30)).toEqual([]);
  });

  test("undo wins even when the clock does not advance", () => {
    const server = createMemoryServer();
    const store = createStore({ clientId: "a", transport: server.connect(), now: () => 5_000, newId: counter() });
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain).needed[0]!.item.id;
    store.dispatch({ type: "check", itemId: id });
    store.undoLast();
    expect(needed(store)).toEqual(["Latte"]);
  });

  test("quick add of an existing name in another case reactivates it, no duplicate", () => {
    const server = createMemoryServer();
    const { store } = makeStore(server);
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain).needed[0]!.item.id;
    store.dispatch({ type: "check", itemId: id });
    store.dispatch({ type: "add", text: "lATTE" });
    expect(store.getState().domain.items.size).toBe(1);
    expect(needed(store)).toEqual(["Latte"]);
  });

  test("dispatch with no change returns no events and does not notify", () => {
    const { store } = makeStore(createMemoryServer());
    store.dispatch({ type: "add", text: "Latte" });
    const id = homeView(store.getState().domain).needed[0]!.item.id;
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
});
