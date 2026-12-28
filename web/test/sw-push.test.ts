import { expect, test } from "bun:test";
import { listenForOpenMemo } from "../src/pwa.ts";
import { notificationFor, openMemo, OPEN_MEMO, type Clients } from "../src/sw-push.ts";

test("the payload becomes the notification, with a fixed tag", () => {
  expect(notificationFor(JSON.stringify({ title: "Da ricordare", body: "Pulire i filtri" }))).toEqual({
    title: "Da ricordare",
    options: { body: "Pulire i filtri", tag: "tamia-memo", renotify: true, icon: "/icon.svg" },
  });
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
        postMessage: (m: unknown) => void done.push(`${(m as { type: string }).type} ${i}`),
      })),
    openWindow: async (url) => void done.push(`open ${url}`),
  };
  return { list, done };
}

test("a tap focuses an open window and asks it for the memos, else opens one there", async () => {
  const open = clients([{}, { focused: true }]);
  await openMemo(open.list);
  expect(open.done).toEqual([`${OPEN_MEMO} 1`, "focus 1"]);
  const none = clients([]);
  await openMemo(none.list);
  expect(none.done).toEqual(["open /#/memo"]);
  const stuck = clients([{ fails: true }]);
  await openMemo(stuck.list);
  expect(stuck.done).toEqual([`${OPEN_MEMO} 0`, "open /#/memo"]);
});

test("the page goes to the Memo screen on the worker's message only", () => {
  let listener = (_: { data?: unknown }) => {};
  const page = { hash: "" };
  listenForOpenMemo(
    { addEventListener: (_: string, l: unknown) => (listener = l as typeof listener), startMessages: () => {} },
    page,
  );
  listener({ data: { type: "OTHER" } });
  listener({});
  expect(page.hash).toBe("");
  listener({ data: { type: OPEN_MEMO } });
  expect(page.hash).toBe("#/memo");
});
