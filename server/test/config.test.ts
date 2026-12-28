import { describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config.ts";

const base = { DATABASE_PATH: "tamia.db" };

describe("loadConfig", () => {
  test("PORT defaults to 3200", () => {
    expect(loadConfig(base)).toEqual({ databasePath: "tamia.db", port: 3200, devUser: undefined, timeZone: "Europe/Rome" });
  });

  test("PORT is read from the environment", () => {
    expect(loadConfig({ ...base, PORT: "8080" }).port).toBe(8080);
  });

  test("an invalid PORT is refused", () => {
    for (const port of ["0", "65536", "-1", "32.5", "abc"]) {
      expect(() => loadConfig({ ...base, PORT: port })).toThrow(/PORT/);
    }
  });

  test("DATABASE_PATH is required", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_PATH/);
  });

  test("TZ sets the zone of the notification, and an unknown one is refused", () => {
    expect(loadConfig({ ...base, TZ: "America/New_York" }).timeZone).toBe("America/New_York");
    expect(loadConfig({ ...base, TZ: " " }).timeZone).toBe("Europe/Rome");
    for (const zone of ["Europe/Roma", "Rome", "CEST-2"]) {
      expect(() => loadConfig({ ...base, TZ: zone })).toThrow(/TZ/);
    }
  });

  test("DEV_USER is accepted in development", () => {
    expect(loadConfig({ ...base, DEV_USER: "alice@example.com" }).devUser).toBe("alice@example.com");
  });

  test("DEV_USER that is not a valid login is refused", () => {
    expect(() => loadConfig({ ...base, DEV_USER: "Alice Rossi" })).toThrow(/DEV_USER/);
  });

  test("DEV_USER is refused in production", () => {
    const env = { ...base, DEV_USER: "alice@example.com", NODE_ENV: "production" };
    expect(() => loadConfig(env)).toThrow(/DEV_USER/);
    expect(loadConfig({ ...base, NODE_ENV: "production" }).devUser).toBeUndefined();
  });
});
