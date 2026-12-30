import { expect, test } from "bun:test";
import { priceKey, project } from "@tamia/domain";
import { join } from "node:path";
import { createApp } from "../src/app.ts";
import { allEvents } from "../src/db/events.ts";
import { openDb } from "../src/db/index.ts";

const SEED = join(import.meta.dir, "../../scripts/staging-seed.ts");

test("the staging seed fills an empty log and leaves any other alone", async () => {
  const db = openDb(":memory:");
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: createApp({ db }).fetch });
  // From standard input, as scripts/staging.sh runs it in the container.
  const seed = async () => {
    const run = Bun.spawn(["bun", "--no-env-file", "run", "-"], {
      env: { PATH: process.env.PATH ?? "", PORT: String(server.port) },
      stdin: Bun.file(SEED),
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await run.exited, await new Response(run.stderr).text()).toBe(0);
  };
  try {
    await seed();
    const first = allEvents(db);
    const state = project(first);
    expect(state.items.size).toBe(11);
    expect(state.places.size).toBe(3);
    expect(first.some((e) => e.entityId === priceKey("item-2", "store-a", "Marca Uno"))).toBe(true);

    await seed();
    expect(allEvents(db)).toHaveLength(first.length);
  } finally {
    await server.stop(true);
    db.close();
  }
});
