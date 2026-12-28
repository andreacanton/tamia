import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Hono, type Context } from "hono";
import { serveStatic } from "@hono/bun";
import { eventRoutes } from "./events-routes.ts";
import { createHub, type Hub } from "./hub.ts";
import { upsertUser, type User } from "./db/users.ts";
import { identityFrom } from "./identity.ts";
import { pushRoutes, type PushOptions } from "./push-routes.ts";
import { DEFAULT_TIME_ZONE } from "./config.ts";

export interface Env {
  Variables: { user: User };
}

export interface AppOptions {
  db: Database;
  /** Simulated Tailscale login, development only. */
  devUser?: string;
  /** Folder with the built client (web/dist). Served for non-API paths; ignored if it has no index.html. */
  staticRoot?: string;
  /** Wakes the open event streams when events are stored; tests pass their own to stay isolated. */
  hub?: Hub;
  push?: PushOptions;
}

// Hashed files under /assets never change; everything else (index.html, manifest)
// must be revalidated, or a deploy would not reach devices running the old shell.
const IMMUTABLE = "public, max-age=31536000, immutable";
const REVALIDATE = "no-cache";
const staticHeaders = (_path: string, c: Context) => {
  c.header("Cache-Control", c.req.path.startsWith("/assets/") ? IMMUTABLE : REVALIDATE);
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const isApiPath = (path: string) => path === "/api" || path.startsWith("/api/");

export function createApp({ db, devUser, staticRoot, hub = createHub(), push = { timeZone: DEFAULT_TIME_ZONE } }: AppOptions) {
  const app = new Hono<Env>();
  // Users are never deleted, so the DB is only touched for a new login or a changed name.
  const users = new Map<string, User>();

  app.use("/api/*", async (c, next) => {
    // Tailscale adds the identity to every request from a tailnet device, including
    // ones a malicious page in that device's browser could trigger: refuse writes
    // that the browser reports as coming from another site.
    const site = c.req.header("Sec-Fetch-Site");
    if (!SAFE_METHODS.has(c.req.method) && site && site !== "same-origin" && site !== "none") {
      return c.json({ error: "cross-site request refused" }, 403);
    }

    const identity = identityFrom(c.req.raw.headers, devUser);
    if (!identity) return c.json({ error: "no Tailscale identity" }, 401);
    let user = users.get(identity.login);
    if (!user || (identity.name !== null && identity.name !== user.name)) {
      user = upsertUser(db, identity.login, identity.name);
      users.set(identity.login, user);
    }
    c.set("user", user);
    await next();
  });

  app.get("/api/me", (c) => {
    const { login, name } = c.get("user");
    return c.json({ login, name });
  });

  app.route("/api", eventRoutes(db, hub));
  app.route("/api", pushRoutes(db, push));

  // The built client: real files first, then index.html for any other GET outside /api,
  // so deep links do not 404.
  if (staticRoot && existsSync(join(staticRoot, "index.html"))) {
    app.use("*", async (c, next) => {
      if (isApiPath(c.req.path)) return next();
      return serveStatic({ root: staticRoot, onFound: staticHeaders })(c, next);
    });
    app.get("*", async (c, next) => {
      if (isApiPath(c.req.path)) return next();
      return serveStatic({ root: staticRoot, path: "index.html", onFound: staticHeaders })(c, next);
    });
  }

  app.notFound((c) => c.json({ error: "not found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
