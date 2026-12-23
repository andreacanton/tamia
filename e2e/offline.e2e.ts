import { expect, test, type Browser } from "@playwright/test";
import { reloadSynced, waitSynced } from "./helpers.ts";

async function userPage(browser: Browser, baseURL: string, login: string) {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "Tailscale-User-Login": login } });
  return { context, page: await context.newPage() };
}

test("a check made in one context appears in the other within 3 s", async ({ browser, baseURL }) => {
  const a = await userPage(browser, baseURL!, "alice@example.com");
  const b = await userPage(browser, baseURL!, "luca@example.com");
  await a.page.goto("/");
  await b.page.goto("/");

  const quickAdd = a.page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Biscotti live");
  await quickAdd.press("Enter");
  const neededB = b.page.getByRole("region", { name: /Da comprare/ });
  await expect(neededB.getByText("Biscotti live")).toBeVisible({ timeout: 3000 });

  await a.page.getByRole("region", { name: /Da comprare/ }).getByRole("checkbox", { name: "Spunta Biscotti live" }).click();
  await expect(neededB.getByText("Biscotti live")).toBeHidden({ timeout: 3000 });
  await a.context.close();
  await b.context.close();
});

test("offline, the app reloads from the service worker, checks apply at once and sync when back online", async ({ browser, baseURL }) => {
  const a = await userPage(browser, baseURL!, "alice@example.com");
  const b = await userPage(browser, baseURL!, "luca@example.com");
  await a.page.goto("/");
  await b.page.goto("/");

  const quickAdd = a.page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Pasta offline");
  await quickAdd.press("Enter");
  const neededA = a.page.getByRole("region", { name: /Da comprare/ });
  const neededB = b.page.getByRole("region", { name: /Da comprare/ });
  await expect(neededB.getByText("Pasta offline")).toBeVisible({ timeout: 3000 });

  // Wait until the worker controls the page and holds the shell.
  await a.page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await reloadSynced(a.page);
  await expect.poll(() => a.page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  // Offline there is nothing to wait for: the reload comes from the service worker.
  await a.context.setOffline(true);
  await a.page.reload();
  await expect(neededA.getByText("Pasta offline")).toBeVisible();

  await neededA.getByRole("checkbox", { name: "Spunta Pasta offline" }).click();
  await expect(neededA.getByText("Pasta offline")).toBeHidden();
  await expect(a.page.getByRole("img", { name: "Offline" })).toBeVisible();
  await expect(neededB.getByText("Pasta offline")).toBeVisible();

  await a.context.setOffline(false);
  await expect(neededB.getByText("Pasta offline")).toBeHidden({ timeout: 10_000 });
  await expect(a.page.getByRole("img", { name: "Offline" })).toBeHidden();
  await waitSynced(a.page);
  await a.context.close();
  await b.context.close();
});

test("API responses are not kept in the service worker cache", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.evaluate(() => fetch("/api/events?after=0"));
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) urls.push(new URL(r.url).pathname);
    return urls;
  });
  expect(cached.length).toBeGreaterThan(0);
  expect(cached.filter((u) => u.startsWith("/api"))).toEqual([]);
});

test("the offline icon follows the connection, also with nothing to send", async ({ page, context }) => {
  await page.goto("/");
  await waitSynced(page);
  const icon = page.getByRole("img", { name: "Offline" });
  await expect(icon).toBeHidden();
  await context.setOffline(true);
  await expect(icon).toBeVisible();
  await context.setOffline(false);
  await expect(icon).toBeHidden();
  await waitSynced(page);
});
