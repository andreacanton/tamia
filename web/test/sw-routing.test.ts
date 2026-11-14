import { expect, test } from "bun:test";
import { routeFor } from "../src/sw-routing.ts";

const origin = "https://tamia.example";
const get = (path: string, mode = "cors") => routeFor({ method: "GET", mode, url: origin + path }, origin);

test("API requests are never answered by the worker", () => {
  expect(get("/api/events?after=0")).toBe("network");
  expect(get("/api/stream")).toBe("network");
  expect(get("/api/me", "navigate")).toBe("network");
  expect(routeFor({ method: "POST", mode: "cors", url: origin + "/api/events" }, origin)).toBe("network");
});

test("navigations get the shell, static files the cache, other origins pass through", () => {
  expect(get("/", "navigate")).toBe("shell");
  expect(get("/assets/index-abc.js")).toBe("cache");
  expect(routeFor({ method: "GET", mode: "cors", url: "https://other.example/x.js" }, origin)).toBe("network");
});
