import { expect, test } from "@playwright/test";
import { waitSynced } from "./helpers.ts";

test("pulling the list down syncs it; a short pull, a sideways one and one in a sheet do not", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Tiro di prova");
  await quickAdd.press("Enter");
  const row = page.getByRole("listitem").filter({ hasText: "Tiro di prova" });
  await expect(row).toBeVisible();
  await quickAdd.blur();
  await waitSynced(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(400);

  let pulls = 0;
  page.on("request", (r) => void (r.url().includes("/api/events?after=") && pulls++));
  const cdp = await context.newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const drag = async (dx: number, dy: number, y = 250) => {
    await send("touchStart", 195, y);
    for (let i = 1; i <= 10; i++) await send("touchMove", 195 + (dx * i) / 10, y + (dy * i) / 10);
  };
  const shell = page.locator(".app-shell");
  const logo = page.getByRole("img", { name: "Sincronizzazione in corso" });

  await drag(0, 60);
  await expect(page.getByText("Tira per aggiornare")).toBeVisible();
  await send("touchEnd");
  await expect(shell).not.toHaveClass(/is-pulling/);
  // From the first section title: on a row it would be a swipe.
  const title = (await page.getByRole("heading", { name: /Da comprare/ }).boundingBox())!;
  await drag(120, 40, title.y + title.height / 2);
  await expect(shell).not.toHaveClass(/is-pulling/);
  await send("touchEnd");
  await page.waitForTimeout(400);
  expect(pulls).toBe(0);
  await expect(row).toBeVisible();

  await drag(0, 200);
  await expect(page.getByText("Rilascia per aggiornare")).toBeVisible();
  await send("touchEnd");
  await expect(logo).toBeVisible();
  await expect.poll(() => pulls).toBe(1);
  await expect(shell).not.toHaveClass(/is-pulling/);
  await expect(logo).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await row.getByRole("button", { name: "Tiro di prova", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await drag(0, 200, 400);
  await expect(shell).not.toHaveClass(/is-pulling/);
  await send("touchEnd");
  await page.waitForTimeout(200);
  expect(pulls).toBe(1);
  await context.close();
});
