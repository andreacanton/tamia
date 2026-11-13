import { afterEach, describe, expect, test } from "bun:test";
import { api, ApiError } from "../src/api.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const stub = (fn: () => Promise<Response>) => {
  globalThis.fetch = fn as unknown as typeof fetch;
};

describe("api.me", () => {
  test("returns the parsed identity", async () => {
    stub(async () => Response.json({ login: "marta@example.com", name: "Marta" }));
    expect(await api.me()).toEqual({ login: "marta@example.com", name: "Marta" });
  });

  test("throws ApiError with the status on an error response", async () => {
    stub(async () => Response.json({ error: "unauthorized" }, { status: 401 }));
    const err = await api.me().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
  });

  test("throws ApiError with status 0 when the server is unreachable", async () => {
    stub(async () => {
      throw new TypeError("network");
    });
    const err = await api.me().catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(0);
  });
});
