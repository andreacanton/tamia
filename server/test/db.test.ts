import { describe, expect, test } from "bun:test";
import { openDb } from "../src/db/index.ts";
import { loadMigrations, migrate } from "../src/db/migrate.ts";
import { upsertUser } from "../src/db/users.ts";

const version = (db: ReturnType<typeof openDb>) =>
  db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version;

describe("migrations", () => {
  test("a new database gets the user table and user_version 1", () => {
    const db = openDb(":memory:");
    expect(version(db)).toBe(loadMigrations().length);
    expect(version(db)).toBe(1);
    const table = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'user'").get();
    expect(table).not.toBeNull();
  });

  test("running again applies nothing", () => {
    const db = openDb(":memory:");
    expect(migrate(db)).toBe(0);
    expect(version(db)).toBe(1);
  });

  test("a database newer than the known migrations is refused", () => {
    const db = openDb(":memory:");
    db.run("PRAGMA user_version = 99");
    expect(() => migrate(db)).toThrow();
  });
});

describe("upsertUser", () => {
  test("creates a user named after the login, then reuses it", () => {
    const db = openDb(":memory:");
    const first = upsertUser(db, "marta@example.com", null);
    expect(first.name).toBe("marta@example.com");
    const second = upsertUser(db, "marta@example.com", null);
    expect(second.id).toBe(first.id);
    expect(db.query<{ n: number }, []>("SELECT count(*) AS n FROM user").get()!.n).toBe(1);
  });

  test("refreshes the name when one is given", () => {
    const db = openDb(":memory:");
    upsertUser(db, "marta@example.com", null);
    expect(upsertUser(db, "marta@example.com", "Marta").name).toBe("Marta");
  });
});
