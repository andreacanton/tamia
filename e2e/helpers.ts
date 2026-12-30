import { expect, type Locator, type Page } from "@playwright/test";

/** Waits until the header says the last sync is done and nothing is pending (`data-sync="synced"`). */
export async function waitSynced(page: Page) {
  await expect(page.locator("header.app-header")).toHaveAttribute("data-sync", "synced");
}

/** Reloads once every change is on the server: a reload right after a save can cut the save off. */
export async function reloadSynced(page: Page) {
  await waitSynced(page);
  await page.reload();
}

/** Swipes a row by `dx` px, slowly enough not to be a flick, clear of the header, the toast and the bottom bar. */
export async function swipe(page: Page, row: Locator, dx: number) {
  await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await row.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 10 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

/** Takes an item off the list of Home, which is not a purchase. */
export async function archive(page: Page, name: string) {
  const row = page
    .getByRole("region", { name: /Da comprare/ })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
  await swipe(page, row, -250);
  await expect(row).toHaveCount(0);
}

/** Buys an item: checks it in Store mode, in a place of its own with no position, and goes back to Home. */
export async function buyInStore(page: Page, name: string) {
  const chips = page.getByRole("group", { name: "Modalità e luoghi" });
  const shop = chips.getByRole("button", { name: "Store Spesa" });
  if ((await shop.count()) === 0) {
    const fields = [["name", "Store Spesa"], ["position", null], ["radius", 150], ["favorite", false]];
    const res = await page.request.post("/api/events", {
      data: {
        events: fields.map(([field, value], i) => ({
          id: crypto.randomUUID(),
          entity: "place",
          entityId: "e2e-shop",
          field,
          value,
          at: Date.now() + i,
          clientId: "e2e-seed",
        })),
      },
    });
    expect(res.ok()).toBe(true);
  }
  await shop.click();
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("checkbox", { name: `Spunta ${name}`, exact: true }).click();
  await expect(needed.getByRole("button", { name, exact: true })).toHaveCount(0);
  await chips.getByRole("button", { name: "Casa" }).click();
}
