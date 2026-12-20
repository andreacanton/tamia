import { expect, test } from "@playwright/test";

test("add, check, undo, check again and restore from recently checked", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  const openRecent = page.getByRole("button", { name: "Spuntati di recente" });
  const recent = page.getByRole("dialog", { name: "Spuntati di recente" });

  await openRecent.click();
  await expect(recent.getByText("Nessun articolo spuntato di recente.")).toBeVisible();
  await recent.getByRole("button", { name: "Chiudi", exact: true }).click();

  await quickAdd.fill("Latte di prova");
  await quickAdd.press("Enter");
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  await needed.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
  await expect(needed.getByText("Latte di prova")).toBeHidden();
  await openRecent.click();
  await expect(recent.getByText("Latte di prova")).toBeVisible();
  await recent.getByRole("button", { name: "Chiudi", exact: true }).click();

  await page.getByRole("status").getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();
  await openRecent.click();
  await expect(recent.getByText("Latte di prova")).toBeHidden();
  await expect(recent.getByText("Nessun articolo spuntato di recente.")).toBeVisible();
  await recent.getByRole("button", { name: "Chiudi", exact: true }).click();

  await needed.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
  await expect(needed.getByText("Latte di prova")).toBeHidden();

  await openRecent.click();
  await recent.getByRole("button", { name: "Rimetti Latte di prova com'era", exact: true }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  // The state survives a reload: it is on the server, not only in this page.
  await page.reload();
  await expect(page.getByRole("region", { name: /Da comprare/ }).getByText("Latte di prova")).toBeVisible();
});

test("item sheet details: edit quantity persists and Archivia moves item to catalog with undo", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });

  await quickAdd.fill("Yogurt di prova");
  await quickAdd.press("Enter");
  await needed.getByRole("button", { name: "Yogurt di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Yogurt di prova/ });
  await sheet.getByRole("textbox", { name: "Quantità", exact: true }).fill("4 vasetti");
  await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();
  await expect(sheet).toBeHidden();

  await page.reload();
  await needed.getByRole("button", { name: "Yogurt di prova", exact: true }).click();
  await expect(sheet.getByRole("textbox", { name: "Quantità", exact: true })).toHaveValue("4 vasetti");

  // Archivia moves the item to catalog and offers an undo toast.
  await sheet.getByRole("button", { name: "Archivia", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(needed.getByText("Yogurt di prova")).toBeHidden();
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Yogurt di prova");
  await toast.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(needed.getByText("Yogurt di prova")).toBeVisible();

  // When an open item moves to catalog, Archivia becomes disabled.
  await needed.getByRole("button", { name: "Yogurt di prova", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Archivia" })).toBeEnabled();
  const otherContext = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { "Tailscale-User-Login": "luca@example.com" },
  });
  const otherPage = await otherContext.newPage();
  await otherPage.goto("/");
  await otherPage.getByRole("region", { name: /Da comprare/ }).getByRole("checkbox", { name: "Spunta Yogurt di prova" }).click();
  await expect(sheet.getByRole("button", { name: "Archivia" })).toBeDisabled({ timeout: 3000 });
  await otherContext.close();
});

test("mobile viewport 390x844 has no horizontal overflow and keeps quick-add visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await expect(quickAdd).toBeVisible();
  await quickAdd.fill("Pane mobile");
  await quickAdd.press("Enter");
  await expect(page.getByRole("region", { name: /Da comprare/ }).getByText("Pane mobile")).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);

  const box = (await quickAdd.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
});

test("mobile viewport 390x844 keeps full-width header rows and scrollable chips with multiple places", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await page.getByRole("link", { name: "Luoghi" }).click();
  for (const name of ["Al", "Bottega Alfa", "Mercato Beta", "Negozio Gamma", "Emporio Delta"]) {
    await page.getByRole("button", { name: "Aggiungi luogo", exact: true }).click();
    const place = page.getByRole("dialog", { name: "Nuovo luogo" });
    await place.getByLabel("Nome").fill(name);
    await place.getByRole("button", { name: "Salva", exact: true }).click();
  }
  await page.getByRole("link", { name: "Indietro" }).click();

  const headerTopBox = (await page.locator(".header-top").boundingBox())!;
  expect(headerTopBox.width).toBe(390);

  const chipsBox = (await page.getByRole("group", { name: "Modalità e luoghi" }).boundingBox())!;
  expect(chipsBox.width).toBe(390);

  const overflowHome = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflowHome).toBe(false);

  await page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Al", exact: true }).click();
  const bannerBox = (await page.getByTestId("store-context-banner").boundingBox())!;
  expect(bannerBox.width).toBe(390);

  const overflowStore = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflowStore).toBe(false);
});

test("mobile viewport 390x844 pins header during Home and Store scroll and lets bottom sheet overlay it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo", exact: true }).click();
  const place = page.getByRole("dialog", { name: "Nuovo luogo" });
  await place.getByLabel("Nome").fill("Store A");
  await place.getByRole("button", { name: "Salva", exact: true }).click();
  await page.getByRole("link", { name: "Indietro" }).click();

  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  for (let i = 0; i < 20; i++) {
    const letter = String.fromCharCode(65 + i);
    await quickAdd.fill(`Articolo ${letter}`);
    await quickAdd.press("Enter");
  }
  await expect(needed.getByText("Articolo T", { exact: true })).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 400));
  const homeScrollY = await page.evaluate(() => window.scrollY);
  expect(homeScrollY).toBeGreaterThan(0);

  const header = page.locator(".app-header");
  const homeHeaderBox = (await header.boundingBox())!;
  expect(homeHeaderBox.y).toBe(0);
  expect(homeHeaderBox.width).toBe(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // Header controls stay clickable while scrolled and the opened bottom sheet overlays the sticky header.
  await page.getByRole("button", { name: "Spuntati di recente", exact: true }).click();
  const recent = page.getByRole("dialog", { name: "Spuntati di recente" });
  await expect(recent).toBeVisible();
  const topHitOverlaysHeader = await page.evaluate(() => {
    const h = document.querySelector(".app-header");
    if (!h) return false;
    const rect = h.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit !== null && !h.contains(hit) && Boolean(hit.closest(".sheet-backdrop"));
  });
  expect(topHitOverlaysHeader).toBe(true);
  await recent.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(recent).toBeHidden();

  // Switch to Store mode from the sticky header and verify full header including banner stays pinned.
  await page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Store A", exact: true }).click();
  const banner = page.getByTestId("store-context-banner");
  await expect(banner).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 400));
  const storeScrollY = await page.evaluate(() => window.scrollY);
  expect(storeScrollY).toBeGreaterThan(0);

  const storeHeaderBox = (await header.boundingBox())!;
  expect(storeHeaderBox.y).toBe(0);
  expect(storeHeaderBox.width).toBe(390);

  const bannerBox = (await banner.boundingBox())!;
  expect(bannerBox.y).toBeGreaterThan(0);
  expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(storeHeaderBox.height + 1);
  expect(bannerBox.width).toBe(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test.describe("reminders order", () => {
  test.use({ geolocation: { latitude: 40.0, longitude: 5.0 }, permissions: ["geolocation"] });

  test("drag a reminder, undo it, and Store mode follows the same order without handles", async ({ page }) => {
    await page.goto("/");
    const modeChips = page.getByRole("group", { name: "Modalità e luoghi" });
    await modeChips.getByRole("button", { name: "Casa", exact: true }).click();

    await page.getByRole("link", { name: "Luoghi" }).click();
    await page.getByRole("button", { name: "Aggiungi luogo", exact: true }).click();
    const place = page.getByRole("dialog", { name: "Nuovo luogo" });
    await place.getByLabel("Nome").fill("Store R di prova");
    await place.getByLabel("Latitudine").fill("40");
    await place.getByLabel("Longitudine").fill("5");
    await place.getByLabel("Raggio (metri)").fill("150");
    await place.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("link", { name: "Indietro" }).click();

    const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
    for (const name of ["Ricordo A di prova", "Ricordo B di prova", "Ricordo C di prova"]) {
      await quickAdd.fill(name);
      await quickAdd.press("Enter");
      await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name, exact: true }).click();
      const sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
      await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Promemoria", exact: true }).click();
      // The first place added becomes the preferred one, where the reminder shows.
      await sheet.getByRole("tab", { name: /Luoghi/ }).click();
      await sheet.getByRole("button", { name: "+ Aggiungi luogo", exact: true }).click();
      const add = sheet.getByRole("group", { name: "Aggiungi luogo" });
      await add.locator('select[name="new-place"]').selectOption({ label: "Store R di prova" });
      await add.getByRole("button", { name: "Aggiungi", exact: true }).click();
      await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();
    }

    const reminders = page.getByRole("region", { name: /Promemoria/ });
    const names = () => reminders.locator("li .item-name").allTextContents();
    const initial = ["Ricordo A di prova", "Ricordo B di prova", "Ricordo C di prova"];
    await expect.poll(names).toEqual(initial);

    const handle = reminders.getByRole("button", { name: "Trascina Ricordo A di prova" });
    await handle.scrollIntoViewIfNeeded();
    const from = (await handle.boundingBox())!;
    const to = (await reminders.getByRole("listitem").filter({ hasText: "Ricordo B di prova" }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height - 2, { steps: 12 });
    await page.mouse.up();
    const moved = ["Ricordo B di prova", "Ricordo A di prova", "Ricordo C di prova"];
    await expect.poll(names).toEqual(moved);
    await expect(page.getByRole("status")).toContainText("Spostato: Ricordo A di prova");

    await page.getByRole("status").getByRole("button", { name: "Annulla", exact: true }).click();
    await expect.poll(names).toEqual(initial);

    // Move again, then check Store mode shows the same order and no handle.
    const again = (await reminders.getByRole("button", { name: "Trascina Ricordo A di prova" }).boundingBox())!;
    const target = (await reminders.getByRole("listitem").filter({ hasText: "Ricordo B di prova" }).boundingBox())!;
    await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + again.width / 2, target.y + target.height - 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(names).toEqual(moved);

    await page.reload();
    await expect(modeChips.getByRole("button", { name: "Store R di prova" })).toHaveAttribute("aria-pressed", "true");
    const storeReminders = page.getByRole("region", { name: /Promemoria/ });
    await expect.poll(() => storeReminders.locator("li .item-name").allTextContents()).toEqual(moved);
    await expect(storeReminders.getByRole("button", { name: /^Trascina / })).toHaveCount(0);
  });
});

test("Home order: drag on Da comprare and on the watchlist, each section on its own; watchlist rows show max X € without badges", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  const watch = page.getByRole("region", { name: /Da tenere d'occhio/ });
  const neededNames = () => needed.locator("li .item-name").allTextContents();
  const watchNames = () => watch.locator("li .item-name").allTextContents();

  for (const text of ["Pane di prova", "Burro di prova", "Mele di prova", "Olio di prova max 9 €/l", "Aceto di prova"]) {
    await quickAdd.fill(text);
    await quickAdd.press("Enter");
  }
  for (const name of ["Olio di prova", "Aceto di prova"]) {
    await needed.getByRole("button", { name, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
    await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Watchlist", exact: true }).click();
    await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();
  }
  await expect.poll(neededNames).toEqual(["Burro di prova", "Mele di prova", "Pane di prova"]);
  await expect.poll(watchNames).toEqual(["Aceto di prova", "Olio di prova"]);

  // Drag Pane above Burro.
  const handle = needed.getByRole("button", { name: "Trascina Pane di prova" });
  await handle.scrollIntoViewIfNeeded();
  const from = (await handle.boundingBox())!;
  const to = (await needed.getByRole("listitem").filter({ hasText: "Burro di prova" }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 2, { steps: 12 });
  await page.mouse.up();
  const neededMoved = ["Pane di prova", "Burro di prova", "Mele di prova"];
  await expect.poll(neededNames).toEqual(neededMoved);
  await expect(page.getByRole("status")).toContainText("Spostato: Pane di prova");

  // Arrow keys on a watchlist handle; the needed order does not change.
  await watch.getByRole("button", { name: "Trascina Olio di prova" }).focus();
  await page.keyboard.press("ArrowUp");
  const watchMoved = ["Olio di prova", "Aceto di prova"];
  await expect.poll(watchNames).toEqual(watchMoved);
  await expect(watch.getByRole("button", { name: "Trascina Olio di prova" })).toBeFocused();
  await expect.poll(neededNames).toEqual(neededMoved);

  // The threshold is plain "max X €": no below-threshold or offer badge on Home.
  const olio = watch.getByRole("listitem").filter({ hasText: "Olio di prova" });
  await expect(olio).toContainText("max 9,00 €");
  await expect(olio).not.toContainText("Sotto soglia");

  // One order for the household: it is on the server, so it survives a reload.
  await page.reload();
  await expect.poll(() => page.getByRole("region", { name: /Da comprare/ }).locator("li .item-name").allTextContents()).toEqual(neededMoved);
  await expect.poll(() => page.getByRole("region", { name: /Da tenere d'occhio/ }).locator("li .item-name").allTextContents()).toEqual(watchMoved);
});
