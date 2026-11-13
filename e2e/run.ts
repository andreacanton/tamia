// Builds the client, starts a throwaway server (temporary database, free port, simulated
// identity) and runs the Playwright suite against it. Nothing is left behind afterwards.
// The real data/ and the root .env are never touched: the server is started with
// --no-env-file and its own DATABASE_PATH.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const DEV_USER = "marta@example.com";

async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = probe.port as number;
  await probe.stop(true);
  return port;
}

async function waitReady(url: string, server: Bun.Subprocess): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("test server exited before becoming ready");
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await Bun.sleep(100);
  }
  throw new Error("test server did not become ready");
}

const build = Bun.spawnSync(["bun", "run", "build"], { cwd: root, stdout: "inherit", stderr: "inherit" });
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);

const dir = mkdtempSync(join(tmpdir(), "tamia-e2e-"));
const port = await freePort();
const baseURL = `http://127.0.0.1:${port}`;

// Start from a clean environment: no inherited database path, dev user or production flag.
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) {
  if (v !== undefined && !/^(DATABASE_PATH|DEV_USER|NODE_ENV|PORT)$/.test(k)) env[k] = v;
}
Object.assign(env, { DATABASE_PATH: join(dir, "e2e.db"), DEV_USER, PORT: String(port) });

const server = Bun.spawn(["bun", "--no-env-file", "server/src/index.ts"], {
  cwd: root,
  env,
  stdout: "ignore",
  stderr: "inherit",
});

let code = 1;
for (const [signal, exit] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  process.on(signal, () => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
    process.exit(exit);
  });
}

try {
  await waitReady(`${baseURL}/api/me`, server);
  const tests = Bun.spawn(["bunx", "playwright", "test", "-c", "e2e/playwright.config.ts", ...process.argv.slice(2)], {
    cwd: root,
    env: { ...env, E2E_BASE_URL: baseURL },
    stdout: "inherit",
    stderr: "inherit",
  });
  code = await tests.exited;
} finally {
  server.kill();
  await server.exited;
  rmSync(dir, { recursive: true, force: true });
}
process.exit(code);
