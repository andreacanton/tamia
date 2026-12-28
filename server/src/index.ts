import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDb } from "./db/index.ts";
import { createHub } from "./hub.ts";
import { watchLog } from "./log-watch.ts";
import { startDaily } from "./push/daily.ts";

// Localhost only: the Tailscale proxy must be the sole entry point, since the
// identity headers are trusted (see identity.ts). Not configurable on purpose.
const HOSTNAME = "127.0.0.1";

const config = loadConfig(process.env);
const db = openDb(config.databasePath);
const staticRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
const hub = createHub();
const app = createApp({ db, devUser: config.devUser, staticRoot, hub, push: { timeZone: config.timeZone } });
// Events written by another process (the Keep import) do not pass through the hub.
const stopWatching = watchLog(db, hub);
const stopDaily = startDaily({ db, timeZone: config.timeZone });

const server = Bun.serve({ hostname: HOSTNAME, port: config.port, fetch: app.fetch,
  // The default (10 s) would close idle event streams before the keepalive; 0 disables it.
  idleTimeout: 0,
});
console.log(`tamia listening on http://${server.hostname}:${server.port}${config.devUser ? ` (DEV_USER=${config.devUser})` : ""}`);

// As PID 1 in a container, Bun gets no default SIGTERM handling: stop cleanly instead of waiting for SIGKILL.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    stopWatching();
    stopDaily();
    void server.stop();
    db.close();
    process.exit(0);
  });
}
