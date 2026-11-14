import { expect, test } from "bun:test";
import { appendEvents } from "../src/db/events.ts";
import { openDb } from "../src/db/index.ts";
import { upsertUser } from "../src/db/users.ts";
import { createHub } from "../src/hub.ts";
import { watchLog } from "../src/log-watch.ts";

test("notifies the hub when the log grows outside the process", async () => {
  const db = openDb(":memory:");
  const hub = createHub();
  let notified = 0;
  hub.subscribe(() => notified++);
  const stop = watchLog(db, hub, 10);
  await Bun.sleep(40);
  expect(notified).toBe(0);
  const user = upsertUser(db, "a@example.com", null);
  appendEvents(db, [{ id: crypto.randomUUID(), entity: "place", entityId: "p1", field: "name", value: "Store A", at: 1, clientId: "x" }], user.id);
  await Bun.sleep(50);
  stop();
  expect(notified).toBe(1);
});
