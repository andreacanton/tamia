import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: "no-preference" } });

/** Clear of the header, the toast and the bottom bar, which cover the rows at the edges of a long list. */
const centre = (row: Locator) => row.evaluate((el) => el.scrollIntoView({ block: "center" }));

/** Swipes a row by `dx` px, slowly enough not to be a flick. */
async function swipe(page: Page, row: Locator, dx: number) {
  await centre(row);
  const box = (await row.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 10 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

test("swiping a row right checks it, left archives it, and a short swipe does nothing", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  for (const name of ["Swipe uno di prova", "Swipe due di prova"]) {
    await quickAdd.fill(name);
    await quickAdd.press("Enter");
    await expect(needed.getByText(name)).toBeVisible();
  }
  const row = (name: string) => needed.getByRole("listitem").filter({ hasText: name });
  await page.waitForTimeout(400);

  await swipe(page, row("Swipe uno di prova"), 60);
  await expect(row("Swipe uno di prova")).not.toHaveClass(/is-swiping/);
  await expect(row("Swipe uno di prova")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await swipe(page, row("Swipe uno di prova"), 200);
  await expect(row("Swipe uno di prova")).toHaveCount(0);
  await expect(page.getByText("Spuntato: Swipe uno di prova")).toBeVisible();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(row("Swipe uno di prova")).toBeVisible();
  await page.waitForTimeout(400);

  await swipe(page, row("Swipe due di prova"), -200);
  await expect(row("Swipe due di prova")).toHaveCount(0);
  await expect(page.getByText("Archiviato: Swipe due di prova")).toBeVisible();
  await expect(page.locator(".row-ghost")).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(row("Swipe due di prova")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // On the watchlist a check records the purchase and the row goes back to its place; archiving removes it.
  await row("Swipe due di prova").getByRole("button", { name: "Swipe due di prova", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Watchlist" }).click();
  await sheet.getByRole("button", { name: "Salva" }).click();
  const watched = page.getByRole("region", { name: /Da tenere d'occhio/ }).getByRole("listitem").filter({ hasText: "Swipe due di prova" });
  await expect(watched).toBeVisible();
  await page.waitForTimeout(400);
  await swipe(page, watched, 200);
  await expect(page.getByText("Spuntato: Swipe due di prova")).toBeVisible();
  await expect(watched).not.toHaveClass(/is-swiping/);
  await swipe(page, watched, -200);
  await expect(watched).toHaveCount(0);

  await row("Swipe uno di prova").getByRole("checkbox").click();
  await expect(row("Swipe uno di prova")).toHaveCount(0);
});

test("with a finger: sideways swipes the row, up and down scrolls the page", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 600 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const row = (n: string) => page.getByRole("listitem").filter({ hasText: `Tocco ${n} di prova` });
  for (const n of ["alfa", "beta", "gamma", "delta", "epsilon", "zeta", "eta"]) {
    await quickAdd.fill(`Tocco ${n} di prova`);
    await quickAdd.press("Enter");
    await expect(row(n)).toBeVisible();
  }
  await quickAdd.blur();

  const cdp = await context.newCDPSession(page);
  const drag = async (target: Locator, dx: number, dy: number) => {
    await centre(target);
    await page.waitForTimeout(400);
    const box = (await target.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 10, y: y + (dy * i) / 10 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  await centre(row("beta"));
  const before = await page.evaluate(() => scrollY);
  await drag(row("beta"), 0, -120);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before + 20);
  await expect(row("beta")).toBeVisible();

  await drag(row("beta"), 200, 0);
  await expect(row("beta")).toHaveCount(0);
  await expect(page.getByText("Spuntato: Tocco beta di prova")).toBeVisible();
  await drag(row("gamma"), -220, 0);
  await expect(row("gamma")).toHaveCount(0);
  await expect(page.getByText("Archiviato: Tocco gamma di prova")).toBeVisible();
  await context.close();
});
