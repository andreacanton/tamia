import type { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db/index.ts";

const MARTA = { "Tailscale-User-Login": "marta@example.com", "Tailscale-User-Name": "Marta" };

function distDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "tamia-dist-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  return dir;
}

let db: Database;
const userCount = () => db.query<{ n: number }, []>("SELECT count(*) AS n FROM user").get()!.n;

beforeEach(() => {
  db = openDb(":memory:");
});

describe("GET /api/me", () => {
  test("returns the Tailscale user and creates it only once", async () => {
    const app = createApp({ db });
    const first = await app.request("/api/me", { headers: MARTA });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ login: "marta@example.com", name: "Marta" });
    expect((await app.request("/api/me", { headers: MARTA })).status).toBe(200);
    expect(userCount()).toBe(1);
  });

  test("without identity and without DEV_USER is refused", async () => {
    const res = await createApp({ db }).request("/api/me");
    expect(res.status).toBe(401);
    expect(userCount()).toBe(0);
  });

  test("DEV_USER stands in for the identity", async () => {
    const res = await createApp({ db, devUser: "luca@example.com" }).request("/api/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ login: "luca@example.com" });
  });
});

describe("cross-site check", () => {
  test("a write marked cross-site is refused", async () => {
    const res = await createApp({ db }).request("/api/me", {
      method: "POST",
      headers: { ...MARTA, "Sec-Fetch-Site": "cross-site" },
    });
    expect(res.status).toBe(403);
  });

  test("a same-origin write passes the check", async () => {
    const res = await createApp({ db }).request("/api/me", {
      method: "POST",
      headers: { ...MARTA, "Sec-Fetch-Site": "same-origin" },
    });
    expect(res.status).toBe(404);
  });

  test("a cross-site read is not blocked", async () => {
    const res = await createApp({ db }).request("/api/me", { headers: { ...MARTA, "Sec-Fetch-Site": "cross-site" } });
    expect(res.status).toBe(200);
  });
});

describe("static client", () => {
  const staticRoot = distDir();

  test("serves index.html at / and files from the folder", async () => {
    const app = createApp({ db, staticRoot });
    expect(await (await app.request("/")).text()).toContain("<title>app</title>");
    expect(await (await app.request("/assets/app.js")).text()).toBe("console.log(1)");
  });

  test("client routes fall back to index.html", async () => {
    const res = await createApp({ db, staticRoot }).request("/lists/spesa");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<title>app</title>");
  });

  test("unknown /api paths answer JSON 404", async () => {
    const res = await createApp({ db, staticRoot }).request("/api/unknown", { headers: MARTA });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found" });
  });

  test("a missing dist does not break the API", async () => {
    const app = createApp({ db, staticRoot: join(tmpdir(), "tamia-no-such-dist") });
    expect((await app.request("/")).status).toBe(404);
    expect((await app.request("/api/me", { headers: MARTA })).status).toBe(200);
  });
});
