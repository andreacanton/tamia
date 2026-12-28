import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitSynced } from "./helpers.ts";

const needed = (page: Page) => page.getByRole("region", { name: /Da comprare/ });
const pantry = (page: Page) => page.getByRole("region", { name: /Da consumare/ });
const row = (region: Locator, name: string) => region.getByRole("listitem").filter({ hasText: name });
const select = (page: Page, name: string) => pantry(page).getByRole("checkbox", { name: `Seleziona ${name}` });
const quickAdd = (page: Page) => page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
const toast = (page: Page) => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Annulla" }) });
const undo = (page: Page) => toast(page).getByRole("button", { name: "Annulla" }).click();

/** A new item with expired pieces at home, checked off the list: it shows in "Da consumare". */
async function expired(page: Page, name: string, stock: number) {
  await page.goto("/");
  await quickAdd(page).fill(name);
  await quickAdd(page).press("Enter");
  await needed(page).getByRole("button", { name, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: `Articolo ${name}` });
  await sheet.getByRole("tab", { name: "Dispensa" }).click();
  await sheet.getByRole("group", { name: "Cosa seguire" }).getByRole("button", { name: "Entrambe" }).click();
  await sheet.getByLabel("Quanti in casa", { exact: true }).fill(String(stock));
  await sheet.getByLabel("Scadenza", { exact: true }).fill("2020-01-01");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(sheet).toBeHidden();
  await needed(page).getByRole("checkbox", { name: `Spunta ${name}` }).click();
  await expect(row(needed(page), name)).toHaveCount(0);
}

async function toBuy(page: Page, name: string) {
  await quickAdd(page).fill(name);
  await quickAdd(page).press("Enter");
  await expect(row(needed(page), name)).toBeVisible();
}

/** Clear of the header, the toast and the bottom bar. */
async function swipe(page: Page, target: Locator, dx: number) {
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 10 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

test("on Home a selection takes the add bar, which comes back with its text; Consuma N and Annulla", async ({ page }) => {
  await expired(page, "Kefir alla pesca", 3);
  await quickAdd(page).fill("Cracker al farro");
  const suggestions = page.getByRole("region", { name: "Suggerimenti" });
  await expect(suggestions).toBeVisible();

  // With the keyboard, so no tap outside closes the suggestions first.
  await select(page, "Kefir alla pesca").press("Space");
  await expect(quickAdd(page)).toBeHidden();
  await expect(suggestions).toHaveCount(0);
  await page.getByRole("button", { name: "Deseleziona tutto" }).click();
  await expect(quickAdd(page)).toHaveValue("Cracker al farro");
  await expect(suggestions).toHaveCount(0);

  await select(page, "Kefir alla pesca").check();
  await row(pantry(page), "Kefir alla pesca").getByRole("button", { name: "Un pezzo in più di Kefir alla pesca" }).click();
  await page.getByRole("button", { name: "Consuma 2", exact: true }).click();
  await expect(toast(page)).toContainText("Consumato: Kefir alla pesca");
  await expect(quickAdd(page)).toHaveValue("Cracker al farro");
  // One piece left, its date gone: nothing more to consume.
  await expect(row(pantry(page), "Kefir alla pesca")).toHaveCount(1);
  await undo(page);
  await expect(row(pantry(page), "Kefir alla pesca")).toContainText("Ne restano 3");
  await waitSynced(page);
});

test("the same item to consume and to buy: each row acts on its own", async ({ page }) => {
  const name = "Tonno in vetro";
  await expired(page, name, 1);
  await toBuy(page, name);
  const eat = row(pantry(page), name);
  const buy = row(needed(page), name);
  await expect(buy).toContainText("Ne resta 1");
  await expect(eat).toContainText("In lista");

  // A swipe on the pantry row does nothing, either way.
  for (const dx of [250, -250]) {
    await swipe(page, eat, dx);
    await expect(eat).not.toHaveClass(/is-swiping/);
    await expect(eat).toBeVisible();
    await expect(buy).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }

  await swipe(page, buy, 250);
  await expect(buy).toHaveCount(0);
  await expect(toast(page)).toContainText(`Spuntato: ${name}`);
  await expect(eat).toContainText("Ne resta 1");
  await undo(page);
  await expect(buy).toBeVisible();

  await buy.getByRole("checkbox").click();
  await expect(buy).toHaveCount(0);
  await expect(eat).toContainText("Ne resta 1");
  await undo(page);

  await select(page, name).check();
  await page.getByRole("button", { name: "Consuma 1", exact: true }).click();
  await expect(buy).toContainText("Finito");
  await expect(eat).toHaveCount(0);
  await undo(page);
  await expect(buy).toContainText("Ne resta 1");
  await expect(eat).toBeVisible();
  await waitSynced(page);
});

test("the Dispensa link opens the pantry screen and back", async ({ page }) => {
  await expired(page, "Hummus di ceci neri", 1);
  await pantry(page).getByRole("link", { name: "Apri la dispensa" }).click();
  await expect(page.getByRole("heading", { name: "Dispensa", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(row(pantry(page), "Hummus di ceci neri")).toBeVisible();
  await waitSynced(page);
});
