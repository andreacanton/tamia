import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import type { User } from "./db/users.ts";
import { firstDay } from "./push/daily.ts";
import { ownNotifyAt, removeOwnDevice, saveDevice, setOwnNotifyAt, vapidKeys } from "./push/devices.ts";
import { parseSubscription } from "./push/subscription.ts";
import { formatClock, localTime, parseClock } from "./push/time.ts";

export interface PushOptions {
  /** Zone of the daily notification. */
  timeZone: string;
  now?: () => number;
}

/** The server's public key, and the subscription of the calling device. */
export function pushRoutes(db: Database, { timeZone, now = Date.now }: PushOptions) {
  const app = new Hono<{ Variables: { user: User } }>();

  app.get("/push/key", async (c) => c.json({ key: (await vapidKeys(db)).publicKey }));

  app.post("/push/subscription", async (c) => {
    const subscription = await parseSubscription(await c.req.json().catch(() => null));
    if (!subscription) return c.json({ error: "invalid subscription" }, 400);
    saveDevice(db, c.get("user").id, subscription, firstDay(localTime(now(), timeZone)));
    return c.body(null, 204);
  });

  // The time of the notification of the calling device, "HH:MM" in the zone of the server.
  app.get("/push/time", (c) => {
    const notifyAt = ownNotifyAt(db, c.get("user").id, c.req.query("endpoint") ?? "");
    return notifyAt === null ? c.json({ error: "unknown device" }, 404) : c.json({ time: formatClock(notifyAt) });
  });

  app.put("/push/time", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown; time?: unknown } | null;
    const notifyAt = parseClock(body?.time);
    if (typeof body?.endpoint !== "string" || notifyAt === null) return c.json({ error: "endpoint and time are required" }, 400);
    const at = localTime(now(), timeZone);
    if (!setOwnNotifyAt(db, c.get("user").id, body.endpoint, notifyAt, { day: at.day, minutes: at.hour * 60 + at.minute })) {
      return c.json({ error: "unknown device" }, 404);
    }
    return c.body(null, 204);
  });

  app.delete("/push/subscription", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof body?.endpoint !== "string") return c.json({ error: "endpoint is required" }, 400);
    removeOwnDevice(db, c.get("user").id, body.endpoint);
    return c.body(null, 204);
  });

  return app;
}
