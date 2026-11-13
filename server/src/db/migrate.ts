// Applies the numbered .sql files in migrations/ that are newer than the
// database's PRAGMA user_version, each in its own transaction.
//
//   bun run db:migrate   (from the repo root, reads DATABASE_PATH from .env)

import type { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS_DIR = join(import.meta.dir, "migrations");

export interface Migration {
  version: number;
  sql: string;
}

/** Migrations on disk, named `NNN_description.sql`, sorted by version. */
export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  const migrations = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => {
      const match = /^(\d+)_.+\.sql$/.exec(f);
      if (!match) throw new Error(`migration file without a numeric prefix: ${f}`);
      return { version: Number(match[1]), sql: readFileSync(join(dir, f), "utf8") };
    })
    .sort((a, b) => a.version - b.version);
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`migrations must be numbered 1, 2, 3…; found ${m.version} at position ${i + 1}`);
  });
  return migrations;
}

/** Returns the number of migrations applied. */
export function migrate(db: Database, migrations = loadMigrations()): number {
  const current = db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version;
  if (current > migrations.length) {
    throw new Error(`database is at version ${current}, newer than the ${migrations.length} known migrations`);
  }
  const pending = migrations.slice(current);
  for (const m of pending) {
    db.transaction(() => {
      db.run(m.sql);
      db.run(`PRAGMA user_version = ${m.version}`);
    })();
  }
  return pending.length;
}

if (import.meta.main) {
  const { openDb } = await import("./index.ts");
  const path = process.env.DATABASE_PATH;
  if (!path) throw new Error("DATABASE_PATH is not set");
  const db = openDb(path, { migrate: false });
  const applied = migrate(db);
  console.log(`${applied} migration(s) applied, database at version ${loadMigrations().length}`);
  db.close();
}
