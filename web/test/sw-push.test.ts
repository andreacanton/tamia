import { expect, test } from "bun:test";
import { listenForNotificationTap } from "../src/pwa.ts";
import { notificationFor, openScreen, OPEN_MEMO, OPEN_SCREEN, type Clients } from "../src/sw-push.ts";

test("the payload becomes the notification, with a fixed tag", () => {
  expect(notificationFor(JSON.stringify({ title: "Da ricordare", body: "Pulire i filtri" }))).toEqual({
    title: "Da ricordare",
    options: { body: "Pulire i filtri", tag: "tamia-memo", renotify: true, icon: "/icon.svg", data: { open: "memo" } },
  });
});

test("the notification keeps the screen of the payload, the memos for an unknown or missing one", () => {
  const open = (payload: object) => notificationFor(JSON.stringify(payload)).options.data.open;
  expect(["memo", "pantry", "home"].map((word) => open({ open: word }))).toEqual(["memo", "pantry", "home"]);
  for (const word of [undefined, null, "luoghi", "constructor", "https://evil.example/", 7]) {
    expect(open({ open: word })).toBe("memo");
  }
});

test("a malformed or missing payload still shows something", () => {
  for (const data of [undefined, "", "not json", "null", "7", '{"title":3,"body":""}']) {
    const { title, options } = notificationFor(data);
    expect([data, title, options.body]).toEqual([data, "Da ricordare", "C'è qualcosa da fare."]);
  }
});

function clients(windows: { focused?: boolean; fails?: boolean }[]) {
  const done: string[] = [];
  const list: Clients = {
    matchAll: async () =>
      windows.map((w, i) => ({
        focused: w.focused,
        focus: async () => {
          if (w.fails) throw new Error("no");
          done.push(`focus ${i}`);
        },
        postMessage: (m: unknown) => {
          const { type, screen } = m as { type: string; screen?: string };
          done.push(`${screen ? `${type} ${screen}` : type} ${i}`);
        },
      })),
    openWindow: async (url) => void done.push(`open ${url}`),
  };
  return { list, done };
}

test("a tap focuses an open window and asks it for the screen, else opens one there", async () => {
  for (const [screen, message, url] of [
    ["memo", OPEN_MEMO, "/#/memo"],
    ["pantry", `${OPEN_SCREEN} pantry`, "/#/dispensa"],
    ["home", `${OPEN_SCREEN} home`, "/#/"],
    // A notification of an older worker carries no screen.
    [undefined, OPEN_MEMO, "/#/memo"],
    ["https://evil.example/", OPEN_MEMO, "/#/memo"],
  ] as const) {
    const open = clients([{}, { focused: true }]);
    await openScreen(open.list, screen);
    expect(open.done).toEqual([`${message} 1`, "focus 1"]);
    const none = clients([]);
    await openScreen(none.list, screen);
    expect(none.done).toEqual([`open ${url}`]);
    const stuck = clients([{ fails: true }]);
    await openScreen(stuck.list, screen);
    expect(stuck.done).toEqual([`${message} 0`, `open ${url}`]);
  }
});

test("the page goes to the screen of the worker's message only", () => {
  let listener = (_: { data?: unknown }) => {};
  const page = { hash: "" };
  listenForNotificationTap(
    { addEventListener: (_: string, l: unknown) => (listener = l as typeof listener), startMessages: () => {} },
    page,
  );
  listener({ data: { type: "OTHER" } });
  listener({});
  expect(page.hash).toBe("");
  for (const [data, hash] of [
    [{ type: OPEN_MEMO }, "#/memo"],
    [{ type: OPEN_SCREEN, screen: "pantry" }, "#/dispensa"],
    [{ type: OPEN_SCREEN, screen: "home" }, "#/"],
    [{ type: OPEN_SCREEN, screen: "luoghi" }, "#/memo"],
    [{ type: OPEN_SCREEN }, "#/memo"],
  ] as const) {
    page.hash = "";
    listener({ data });
    expect(page.hash).toBe(hash);
  }
});
