import { expect, test, type Page } from "@playwright/test";
import { lotKey } from "../domain/src/pantry.ts";
import { archive, waitSynced } from "./helpers.ts";

const needed = (page: Page) => page.getByRole("region", { name: /Da comprare/ });
const toast = (page: Page) => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Annulla" }) });
const undo = (page: Page) => toast(page).getByRole("button", { name: "Annulla" }).click();

const row = (page: Page, name: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: name });
const select = (page: Page, name: string) => page.getByRole("checkbox", { name: `Seleziona ${name}` });
const consume = (page: Page, pieces: number) => page.getByRole("button", { name: `Consuma ${pieces}`, exact: true });
const anyConsume = (page: Page) => page.getByRole("button", { name: /^Consuma \d/ });

/** A new item set up in the "In casa" card of its sheet, then taken off the list. */
/**
 * An item followed by its date alone, taken off the list, as putting a purchase away leaves it: the sheet counts
 * pieces, so it can no longer set this up. Written through the API.
 */
async function storedByDate(page: Page, name: string, expiresOn: string) {
  await page.goto("/");
  const id = crypto.randomUUID();
  const field = (f: string, value: unknown) => ({ id: crypto.randomUUID(), entity: "item", entityId: id, field: f, value, at: Date.now(), clientId: "e2e-seed" });
  const seeded = await page.request.post("/api/events", {
    data: {
      events: [
        field("name", name),
        field("unit", "piece"),
        field("state", "catalog"),
        field("threshold", null),
        field("note", ""),
        field("quantity", null),
        field("track", "expiry"),
        { id: crypto.randomUUID(), entity: "lot", entityId: lotKey(id, expiresOn), field: "pieces", value: 1, at: Date.now(), clientId: "e2e-seed" },
      ],
    },
  });
  expect(seeded.ok()).toBe(true);
  await page.reload();
  await waitSynced(page);
}

async function stored(page: Page, name: string, { stock, stockMin, expiresOn }: { stock?: number; stockMin?: number; expiresOn?: string }) {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(name);
  await quickAdd.press("Enter");
  await needed(page).getByRole("button", { name, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: `Articolo ${name}` });
  // Pieces are always counted; a date comes with them.
  if (expiresOn) await sheet.getByRole("button", { name: "+ Scadenza" }).click();
  if (stock !== undefined) await sheet.getByLabel("Quanti in casa", { exact: true }).fill(String(stock));
  if (stockMin !== undefined) await sheet.getByLabel("Proponi di ricomprare quando ne restano").fill(String(stockMin));
  if (expiresOn) await sheet.getByLabel("Scadenza", { exact: true }).fill(expiresOn);
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(sheet).toBeHidden();
  await archive(page, name);
}

async function openPantry(page: Page) {
  await page.goto("/#/dispensa");
  await expect(page.getByRole("heading", { name: "Dispensa", exact: true })).toBeVisible();
}

const inList = async (page: Page, name: string, expected: boolean) => {
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(needed(page).getByRole("button", { name, exact: true })).toHaveCount(expected ? 1 : 0);
  await openPantry(page);
};

/** The pantry header has no sync state: Home's says when every change is on the server. */
async function synced(page: Page) {
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await waitSynced(page);
}

test("several items are consumed together with chosen pieces, and Annulla brings all back", async ({ page }) => {
  await stored(page, "Yogurt di capra", { stock: 6, expiresOn: "2020-01-01" });
  await storedByDate(page, "Pesto in vasetto", "2020-01-02");
  await openPantry(page);
  const yogurt = row(page, "Yogurt di capra");
  const pesto = row(page, "Pesto in vasetto");
  await expect(yogurt).toContainText(/Da \d+ giorni/);
  await expect(anyConsume(page)).toHaveCount(0);

  await select(page, "Yogurt di capra").check();
  await select(page, "Pesto in vasetto").check();
  await expect(consume(page, 2)).toBeVisible();
  await expect(pesto.getByRole("button", { name: /Un pezzo/ })).toHaveCount(0);
  const more = yogurt.getByRole("button", { name: "Un pezzo in più di Yogurt di capra" });
  await more.click();
  await more.click();
  await expect(consume(page, 4)).toBeVisible();

  await page.getByRole("button", { name: "Deseleziona tutto" }).click();
  await expect(anyConsume(page)).toHaveCount(0);
  await expect(select(page, "Yogurt di capra")).not.toBeChecked();

  await select(page, "Yogurt di capra").check();
  await select(page, "Pesto in vasetto").check();
  await more.click();
  await more.click();
  await consume(page, 4).click();
  await expect(toast(page)).toContainText("Consumati 2 articoli");
  await expect(yogurt).toContainText("Ne restano 3");
  await expect(pesto).toHaveCount(0);
  await expect(anyConsume(page)).toHaveCount(0);

  await undo(page);
  await expect(yogurt).toContainText("Ne restano 6");
  await expect(pesto).toBeVisible();
  await expect(anyConsume(page)).toHaveCount(0);
  await synced(page);
});

test("one tap on the checkbox or on the row consumes nothing", async ({ page }) => {
  await stored(page, "Burro salato", { stock: 2, expiresOn: "2020-01-01" });
  await openPantry(page);
  const butter = row(page, "Burro salato");
  await select(page, "Burro salato").click();
  await expect(butter).toContainText("Ne restano 2");
  await select(page, "Burro salato").click();
  await expect(anyConsume(page)).toHaveCount(0);

  await butter.getByRole("button", { name: "Burro salato", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Articolo Burro salato" });
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(butter).toContainText("Ne restano 2");

  // A selection outlives a save from the sheet, which caps its pieces.
  await select(page, "Burro salato").check();
  await butter.getByRole("button", { name: "Un pezzo in più di Burro salato" }).click();
  await butter.getByRole("button", { name: "Burro salato", exact: true }).click();
  await sheet.getByLabel("Quanti in casa", { exact: true }).fill("5");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(consume(page, 2)).toBeVisible();
  await butter.getByRole("button", { name: "Burro salato", exact: true }).click();
  await sheet.getByLabel("Quanti in casa", { exact: true }).fill("1");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(consume(page, 1)).toBeVisible();
  await expect(butter).toContainText("Ne resta 1");
  await synced(page);
});

test("Ricompra from the row and from the toast puts it in Da comprare and can be undone", async ({ page }) => {
  await stored(page, "Capsule di orzo", { stock: 2, stockMin: 1 });
  await openPantry(page);
  const capsules = row(page, "Capsule di orzo");
  const rebuy = capsules.getByRole("button", { name: "Ricompra Capsule di orzo" });
  await expect(rebuy).toHaveCount(0);

  // A counted item with no dates has − and + on its row: taking one away is a consume, with no selection.
  const less = capsules.getByRole("button", { name: "Un pezzo in meno di Capsule di orzo" });
  await expect(select(page, "Capsule di orzo")).toHaveCount(0);
  await less.click();
  await expect(toast(page)).toContainText("Consumato: Capsule di orzo");
  await toast(page).getByRole("button", { name: "Ricompra", exact: true }).click();
  await expect(toast(page)).toContainText("Da comprare: Capsule di orzo");
  await expect(capsules).toContainText("In lista");
  await inList(page, "Capsule di orzo", true);

  await capsules.getByRole("button", { name: "Capsule di orzo", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Articolo Capsule di orzo" });
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).click();

  // Back to catalog by archiving it on Home, so the row offers it again.
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await archive(page, "Capsule di orzo");
  await openPantry(page);
  await rebuy.click();
  await expect(toast(page)).toContainText("Da comprare: Capsule di orzo");
  await expect(capsules).toContainText("In lista");
  await expect(rebuy).toHaveCount(0);
  await undo(page);
  await expect(rebuy).toBeVisible();
  await inList(page, "Capsule di orzo", false);

  // The toast of a consume, undone at its second step.
  await less.click();
  await toast(page).getByRole("button", { name: "Ricompra", exact: true }).click();
  await undo(page);
  await expect(rebuy).toBeVisible();
  await expect(capsules).toContainText("Finito");
  await expect(less).toBeDisabled();
  await synced(page);
});

test("what another phone consumes leaves the selection", async ({ page, browser }) => {
  await stored(page, "Succo di pera", { stock: 3, expiresOn: "2030-01-01" });
  await storedByDate(page, "Ricotta fresca", "2020-01-01");
  await openPantry(page);
  await select(page, "Succo di pera").check();
  const juice = row(page, "Succo di pera");
  await juice.getByRole("button", { name: "Un pezzo in più di Succo di pera" }).click();
  await juice.getByRole("button", { name: "Un pezzo in più di Succo di pera" }).click();
  await select(page, "Ricotta fresca").check();
  await expect(consume(page, 4)).toBeVisible();

  const context = await browser.newContext({ extraHTTPHeaders: { "Tailscale-User-Login": "bob@example.com" } });
  const other = await context.newPage();
  await openPantry(other);
  await select(other, "Ricotta fresca").check();
  await select(other, "Succo di pera").check();
  await row(other, "Succo di pera").getByRole("button", { name: "Un pezzo in più di Succo di pera" }).click();
  await consume(other, 3).click();

  // Ricotta is gone, and of the 3 pieces chosen 1 is left.
  await expect(consume(page, 1)).toBeVisible();
  await expect(row(page, "Ricotta fresca")).toHaveCount(0);
  await expect(juice).toContainText("Ne resta 1");
  await undo(other);
  await expect(row(page, "Ricotta fresca")).toBeVisible();
  await expect(select(page, "Ricotta fresca")).not.toBeChecked();
  await context.close();
});

test("Aggiungi uses the same sheet as Metti via: a number and a date, then it is in the pantry", async ({ page }) => {
  const name = "Burrata fresca";
  await page.goto("/");
  await waitSynced(page);
  await page.goto("/#/dispensa");
  await page.getByRole("button", { name: "Aggiungi alla dispensa" }).click();
  const search = page.getByRole("textbox", { name: "Aggiungi alla dispensa" });
  await search.fill(name);
  await search.press("Enter");
  const sheet = page.getByRole("dialog", { name: `Aggiungi ${name}` });
  // Never followed: asks for a date, and "Conta i pezzi" is in the menu.
  await sheet.locator("summary").click();
  await sheet.getByRole("menuitem", { name: "Conta i pezzi" }).click();
  await sheet.getByRole("button", { name: `Un pezzo in più di ${name}`, exact: true }).click();
  await sheet.getByLabel(`Data di scadenza di ${name}`, { exact: true }).fill("0301");
  await sheet.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page)).toContainText(`Messo via: ${name} · ne restano 2`);
  await expect(row(page, name)).toBeVisible();
  await undo(page);
  await expect(row(page, name)).toHaveCount(0);
  await page.goto("/");
  await waitSynced(page);
});
