import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import type { User } from "./db/users.ts";
import { firstDay } from "./push/daily.ts";
import { removeOwnDevice, saveDevice, vapidKeys } from "./push/devices.ts";
import { parseSubscription } from "./push/subscription.ts";
import { localTime } from "./push/time.ts";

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

  app.delete("/push/subscription", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null;
    if (typeof body?.endpoint !== "string") return c.json({ error: "endpoint is required" }, 400);
    removeOwnDevice(db, c.get("user").id, body.endpoint);
    return c.body(null, 204);
  });

  return app;
}
