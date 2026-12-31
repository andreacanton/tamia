import { expect, test, type Locator, type Page } from "@playwright/test";
import { archive, reloadSynced } from "./helpers.ts";

interface LoggedEvent {
  entity: string;
  entityId: string;
  field: string;
  value: unknown;
}

/**
 * The value the server last received for one field of the item named `name` (undefined when none),
 * read from its event log. Polling it before a reload waits for the sync instead of for a timer.
 */
async function serverField(page: Page, name: string, field: string): Promise<unknown> {
  const events: LoggedEvent[] = [];
  for (let after = 0, more = true; more; ) {
    const page_ = (await (await page.request.get(`/api/events?after=${after}`)).json()) as { events: LoggedEvent[]; seq: number; more: boolean };
    events.push(...page_.events);
    ({ seq: after, more } = page_);
  }
  const ids = new Set(events.filter((e) => e.entity === "item" && e.field === "name" && e.value === name).map((e) => e.entityId));
  return events.findLast((e) => e.entity === "item" && ids.has(e.entityId) && e.field === field)?.value;
}

test("add, archive and undo", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });

  await quickAdd.fill("Latte di prova");
  await quickAdd.press("Enter");
  await expect(needed.getByText("Latte di prova")).toBeVisible();
  await expect(needed.getByRole("checkbox")).toHaveCount(0);

  await archive(page, "Latte di prova");
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  // The state survives a reload: it is on the server, not only in this page.
  await reloadSynced(page);
  await expect(page.getByRole("region", { name: /Da comprare/ }).getByText("Latte di prova")).toBeVisible();
});

test("the quantity goes up and down on the row, and by adding the item again, with no toast", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const row = page.getByRole("region", { name: /Da comprare/ }).getByRole("listitem").filter({ hasText: "Orzo di prova" });
  const more = row.getByRole("button", { name: "Uno in più di Orzo di prova" });
  const less = row.getByRole("button", { name: "Uno in meno di Orzo di prova" });
  const count = row.locator(".row-count");
  await quickAdd.fill("Orzo di prova");
  await quickAdd.press("Enter");
  await expect(more).toBeVisible();
  await expect(less).toHaveCount(0);

  // "+" and the text stay where they are when "−" appears, so it can be tapped again and again.
  const before = [await more.boundingBox(), await row.boundingBox()];
  await more.click();
  await more.click();
  await expect(count).toHaveText("3");
  expect([await more.boundingBox(), await row.boundingBox()]).toEqual(before);
  await expect(page.getByRole("button", { name: "Annulla" })).toHaveCount(0);
  await expect.poll(() => serverField(page, "Orzo di prova", "quantity")).toBe("3");

  // Back at 1 only "+" is left, and a tap too many where "−" was does not open the item.
  const minus = (await less.boundingBox())!;
  await less.click();
  await less.click();
  await expect(less).toHaveCount(0);
  await expect(count).toHaveCount(0);
  await page.mouse.click(minus.x + minus.width / 2, minus.y + minus.height / 2);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await quickAdd.fill("orzo di prova");
  await quickAdd.press("Enter");
  await expect(count).toHaveText("2");
  await expect(page.getByRole("button", { name: "Annulla" })).toHaveCount(0);

  await quickAdd.fill("Orzo di prova 5");
  await quickAdd.press("Enter");
  await expect(count).toHaveText("5");
  await reloadSynced(page);
  await expect(count).toHaveText("5");
});

test("item sheet details: edit quantity persists and Catalogo takes the item off the list with undo", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });

  await quickAdd.fill("Yogurt di prova");
  await quickAdd.press("Enter");
  await needed.getByRole("button", { name: "Yogurt di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Yogurt di prova/ });
  await sheet.getByRole("textbox", { name: "Quantità", exact: true }).fill("4 vasetti");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(sheet).toBeHidden();

  await expect.poll(() => serverField(page, "Yogurt di prova", "quantity")).toBe("4 vasetti");
  await reloadSynced(page);
  await needed.getByRole("button", { name: "Yogurt di prova", exact: true }).click();
  await expect(sheet.getByRole("textbox", { name: "Quantità", exact: true })).toHaveValue("4 vasetti");

  // Catalogo, saved, takes the item off the list and offers one undo for the whole save.
  await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Catalogo" }).click();
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(needed.getByText("Yogurt di prova")).toBeHidden();
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Modificato: Yogurt di prova");
  await toast.getByRole("button", { name: "Annulla" }).click();
  await expect(needed.getByText("Yogurt di prova")).toBeVisible();
  await expect(needed.getByRole("listitem").filter({ hasText: "Yogurt di prova" })).toContainText("4 vasetti");
});

test("item sheet: another phone's change to a field left alone survives the save", async ({ page }) => {
  await page.goto("/");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" }).fill("Kefir di prova");
  await page.keyboard.press("Enter");
  await expect.poll(() => serverField(page, "Kefir di prova", "state")).toBe("needed");
  await needed.getByRole("button", { name: "Kefir di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Kefir di prova/ });
  await sheet.getByLabel("Nota").fill("Magro");

  const all = (await (await page.request.get("/api/events?after=0")).json()) as { events: LoggedEvent[] };
  const entityId = all.events.find((e) => e.field === "name" && e.value === "Kefir di prova")!.entityId;
  const res = await page.request.post("/api/events", {
    data: { events: [{ id: crypto.randomUUID(), entity: "item", entityId, field: "quantity", value: "6", at: Date.now(), clientId: "e2e-other" }] },
  });
  expect(res.ok()).toBe(true);
  await expect(needed.getByRole("listitem").filter({ hasText: "Kefir di prova" }).locator(".row-count")).toHaveText("6");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect.poll(() => serverField(page, "Kefir di prova", "note")).toBe("Magro");
  expect(await serverField(page, "Kefir di prova", "quantity")).toBe("6");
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
    await page.getByRole("button", { name: "Aggiungi luogo" }).click();
    const place = page.getByRole("dialog", { name: "Nuovo luogo" });
    await place.getByLabel("Nome").fill(name);
    await place.getByRole("button", { name: "Salva" }).click();
  }
  await page.getByRole("link", { name: "Torna a Casa" }).click();

  const headerTopBox = (await page.locator(".header-top").boundingBox())!;
  expect(headerTopBox.width).toBe(390);

  const chipsBox = (await page.getByRole("group", { name: "Modalità e luoghi" }).boundingBox())!;
  expect(chipsBox.width).toBe(390);

  const overflowHome = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflowHome).toBe(false);

  await page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Al", exact: true }).click();
  await expect(page.locator(".app-header")).toHaveClass(/is-store/);
  const storeHeaderBox = (await page.locator(".app-header").boundingBox())!;
  expect(storeHeaderBox.width).toBe(390);

  const overflowStore = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflowStore).toBe(false);
});

test("mobile viewport 390x844 pins header during Home and Store scroll and lets bottom sheet overlay it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const place = page.getByRole("dialog", { name: "Nuovo luogo" });
  await place.getByLabel("Nome").fill("Store A");
  await place.getByRole("button", { name: "Salva" }).click();
  await page.getByRole("link", { name: "Torna a Casa" }).click();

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

  // The opened bottom sheet overlays the sticky header.
  await needed.getByRole("button", { name: "Articolo A", exact: true }).click();
  const itemSheet = page.getByRole("dialog");
  await expect(itemSheet).toBeVisible();
  const topHitOverlaysHeader = await page.evaluate(() => {
    const h = document.querySelector(".app-header");
    if (!h) return false;
    const rect = h.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit !== null && !h.contains(hit) && Boolean(hit.closest(".sheet-backdrop"));
  });
  expect(topHitOverlaysHeader).toBe(true);
  await itemSheet.getByRole("button", { name: "Chiudi" }).click();
  await expect(itemSheet).toBeHidden();

  // Switch to Store mode from the sticky header and verify the blue header stays pinned.
  await page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Store A", exact: true }).click();
  await expect(header).toHaveClass(/is-store/);

  await page.evaluate(() => window.scrollTo(0, 400));
  const storeScrollY = await page.evaluate(() => window.scrollY);
  expect(storeScrollY).toBeGreaterThan(0);

  const storeHeaderBox = (await header.boundingBox())!;
  expect(storeHeaderBox.y).toBe(0);
  expect(storeHeaderBox.width).toBe(390);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test.describe("reminders order", () => {
  test.use({ geolocation: { latitude: 40.0, longitude: 5.0 }, permissions: ["geolocation"] });

  test("drag a reminder, undo it, and Store mode follows the same order without handles", async ({ page }) => {
    await page.goto("/");
    const modeChips = page.getByRole("group", { name: "Modalità e luoghi" });
    await modeChips.getByRole("button", { name: "Casa" }).click();

    // Seeded through the API with a position: the editor sets one only from the map or the device.
    const placeId = crypto.randomUUID();
    const field = (f: string, value: unknown) => ({ id: crypto.randomUUID(), entity: "place", entityId: placeId, field: f, value, at: Date.now(), clientId: "e2e-seed" });
    const seeded = await page.request.post("/api/events", {
      data: { events: [field("name", "Store R di prova"), field("position", { lat: 40, lon: 5 }), field("radius", 150), field("favorite", false)] },
    });
    expect(seeded.ok()).toBe(true);
    await page.getByRole("link", { name: "Luoghi" }).click();
    await expect(page.getByRole("button", { name: "Store R di prova" })).toBeVisible();
    await page.getByRole("link", { name: "Torna a Casa" }).click();

    const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
    for (const name of ["Ricordo A di prova", "Ricordo B di prova", "Ricordo C di prova"]) {
      await quickAdd.fill(name);
      await quickAdd.press("Enter");
      await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name, exact: true }).click();
      const sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
      await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Memo", exact: true }).click();
      // The first place added becomes the preferred one, where the reminder shows.
      await sheet.getByRole("tab", { name: /Luoghi/ }).click();
      await sheet.getByRole("button", { name: "Collega un luogo" }).click();
      const add = sheet.getByRole("group", { name: "Collega un luogo" });
      await add.locator('select[name="new-place"]').selectOption({ label: "Store R di prova" });
      await add.getByRole("button", { name: "Collega", exact: true }).click();
      await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    }

    const reminders = page.getByRole("region", { name: /Da ricordare/ });
    const names = () => reminders.locator("li .item-main").allTextContents();
    const initial = ["Ricordo A di prova", "Ricordo B di prova", "Ricordo C di prova"];
    await expect.poll(names).toEqual(initial);
    // Memos come before the pantry (empty here, so just its button) and the shopping list.
    const titles = await page.getByRole("heading", { level: 2 }).allTextContents();
    expect(titles).toEqual(["Da ricordare", "Dispensa", "Da comprare"]);

    const handle = reminders.getByRole("button", { name: "Trascina Ricordo A di prova" });
    // In the middle of the screen: at the bottom edge the undo toast of the last save would cover it.
    await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = (await handle.boundingBox())!;
    const to = (await reminders.getByRole("listitem").filter({ hasText: "Ricordo B di prova" }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height - 2, { steps: 12 });
    await page.mouse.up();
    const moved = ["Ricordo B di prova", "Ricordo A di prova", "Ricordo C di prova"];
    await expect.poll(names).toEqual(moved);
    await expect(page.getByRole("status")).toContainText("Spostato: Ricordo A di prova");

    await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
    await expect.poll(names).toEqual(initial);

    // Move again, then check Store mode shows the same order and no handle.
    const again = (await reminders.getByRole("button", { name: "Trascina Ricordo A di prova" }).boundingBox())!;
    const target = (await reminders.getByRole("listitem").filter({ hasText: "Ricordo B di prova" }).boundingBox())!;
    await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + again.width / 2, target.y + target.height - 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(names).toEqual(moved);

    // Reload only once the move is on the server (the undo before it wrote a null order).
    await expect.poll(() => serverField(page, "Ricordo A di prova", "homeOrder")).toEqual(expect.any(Number));
    await reloadSynced(page);
    await expect(modeChips.getByRole("button", { name: "Store R di prova" })).toHaveAttribute("aria-pressed", "true");
    const storeReminders = page.getByRole("region", { name: /Memo/ });
    await expect.poll(() => storeReminders.locator("li .item-main").allTextContents()).toEqual(moved);
    await expect(storeReminders.getByRole("button", { name: /^Trascina / })).toHaveCount(0);
  });
});

test("Home order: watchlist rows last in Da comprare and not counted, each kind dragged among its own; max X € without badges", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  const watch = needed.locator("li.item-card--watchlist");
  // The database is shared by the tests: look only at the items of this one.
  const mine = new Set(["Pane di prova", "Burro di prova", "Mele di prova", "Olio di prova", "Aceto di prova"]);
  const namesIn = (rows: Locator) => async () => (await rows.locator(".item-main").allTextContents()).filter((n) => mine.has(n));
  const neededNames = namesIn(needed.locator("li.item-card:not(.item-card--watchlist)"));
  const watchNames = namesIn(watch);

  for (const text of ["Pane di prova", "Burro di prova", "Mele di prova", "Olio di prova max 9 €/l", "Aceto di prova"]) {
    await quickAdd.fill(text);
    await quickAdd.press("Enter");
  }
  for (const name of ["Olio di prova", "Aceto di prova"]) {
    await needed.getByRole("button", { name, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
    await sheet.getByRole("checkbox", { name: "Da tenere d'occhio" }).check();
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  }
  await expect.poll(neededNames).toEqual(["Burro di prova", "Mele di prova", "Pane di prova"]);
  await expect.poll(watchNames).toEqual(["Aceto di prova", "Olio di prova"]);
  await expect(page.getByRole("heading", { name: /Da tenere d'occhio/ })).toHaveCount(0);
  const neededCount = await needed.locator("li.item-card:not(.item-card--watchlist)").count();
  await expect(needed.locator(".section-count")).toHaveText(String(neededCount));
  const kinds = await needed.locator("li").evaluateAll((rows) => rows.map((r) => r.classList.contains("item-card--watchlist")));
  expect(kinds).toEqual([...kinds].sort((a, b) => Number(a) - Number(b)));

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
  await needed.getByRole("button", { name: "Trascina Olio di prova" }).focus();
  await page.keyboard.press("ArrowUp");
  const watchMoved = ["Olio di prova", "Aceto di prova"];
  await expect.poll(watchNames).toEqual(watchMoved);
  await expect(needed.getByRole("button", { name: "Trascina Olio di prova" })).toBeFocused();
  await expect.poll(neededNames).toEqual(neededMoved);

  // The threshold is plain "max X €": no below-threshold badge.
  const olio = watch.filter({ hasText: "Olio di prova" });
  await expect(olio).toContainText("max 9,00 €");
  await expect(olio).not.toContainText("Sotto soglia");

  // One order for the household: it is on the server, so it survives a reload.
  for (const name of ["Pane di prova", "Olio di prova"]) await expect.poll(() => serverField(page, name, "homeOrder")).toEqual(expect.any(Number));
  await reloadSynced(page);
  await expect.poll(neededNames).toEqual(neededMoved);
  await expect.poll(watchNames).toEqual(watchMoved);
});

test("Home: dragging a row across the dashed line changes its state, in both directions, and one undo puts it back", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  const watch = needed.locator("li.item-card--watchlist");
  const mine = new Set(["Riso X di prova", "Tonno X di prova", "Sale X di prova"]);
  const namesIn = (rows: Locator) => async () => (await rows.locator(".item-main").allTextContents()).filter((n) => mine.has(n));
  const neededNames = namesIn(needed.locator("li.item-card:not(.item-card--watchlist)"));
  const watchNames = namesIn(watch);

  for (const text of ["Riso X di prova", "Tonno X di prova", "Sale X di prova"]) {
    await quickAdd.fill(text);
    await quickAdd.press("Enter");
  }
  await needed.getByRole("button", { name: "Sale X di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Sale X di prova/ });
  await sheet.getByRole("checkbox", { name: "Da tenere d'occhio" }).check();
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect.poll(watchNames).toEqual(["Sale X di prova"]);
  await expect(needed.locator("li.drop-line")).toHaveCount(1);

  const drag = async (name: string, targetName: string, edge: "top" | "bottom") => {
    const handle = needed.getByRole("button", { name: `Trascina ${name}` });
    await handle.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = (await handle.boundingBox())!;
    const target = (await needed.getByRole("listitem").filter({ hasText: targetName }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, edge === "top" ? target.y + 2 : target.y + target.height - 2, { steps: 12 });
    await page.mouse.up();
  };

  // Down across the line: Riso, dropped onto Sale, is watched and lands after it.
  await drag("Riso X di prova", "Sale X di prova", "bottom");
  await expect.poll(neededNames).not.toContain("Riso X di prova");
  await expect.poll(watchNames).toEqual(["Sale X di prova", "Riso X di prova"]);
  await expect(page.getByRole("status")).toContainText("Spostato: Riso X di prova");

  // One undo puts it back where it was.
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect.poll(watchNames).toEqual(["Sale X di prova"]);
  await expect.poll(neededNames).toContain("Riso X di prova");

  // Only the line is passed, no row of the other group: that is enough.
  const line = needed.locator("li.drop-line");
  const riso = needed.getByRole("button", { name: "Trascina Riso X di prova" });
  await riso.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const rFrom = (await riso.boundingBox())!;
  const lineBox = (await line.boundingBox())!;
  await page.mouse.move(rFrom.x + rFrom.width / 2, rFrom.y + rFrom.height / 2);
  await page.mouse.down();
  await page.mouse.move(rFrom.x + rFrom.width / 2, lineBox.y + lineBox.height / 2 + 6, { steps: 12 });
  await page.mouse.up();
  await expect.poll(watchNames).toEqual(["Riso X di prova", "Sale X di prova"]);
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect.poll(watchNames).toEqual(["Sale X di prova"]);

  // Up across the line: Sale, dropped onto Tonno, is to buy again and lands before it.
  await drag("Sale X di prova", "Tonno X di prova", "top");
  await expect.poll(watchNames).toEqual([]);
  const order = await neededNames();
  expect(order.indexOf("Sale X di prova")).toBe(order.indexOf("Tonno X di prova") - 1);
});
