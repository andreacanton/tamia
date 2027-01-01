import { expect, test, type Page } from "@playwright/test";
import { reloadSynced } from "./helpers.ts";

const needed = (page: Page) => page.getByRole("region", { name: /Da comprare/ });
const toast = (page: Page) => page.getByRole("status");

/** Adds an item and opens its sheet. */
async function newItem(page: Page, name: string) {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(name);
  await quickAdd.press("Enter");
  return open(page, name);
}

async function open(page: Page, name: string) {
  await needed(page).getByRole("button", { name, exact: true }).click();
  return page.getByRole("dialog", { name: `Articolo ${name}` });
}

const pantryCard = (page: Page) => page.getByRole("dialog").getByRole("region", { name: "In casa" });
const dateButton = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "+ Scadenza" });
const state = (page: Page, choice: string) => page.getByRole("dialog").getByRole("group", { name: "Stato" }).getByRole("button", { name: choice, exact: true });
const save = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Salva", exact: true }).click();

test("what is followed of an item is saved, seen again after a reload, and undone", async ({ page }) => {
  const sheet = await newItem(page, "Ceci in scatola");
  const stock = sheet.getByLabel("Quanti in casa", { exact: true });
  // Pieces can always be counted; nothing is followed until one is, or a date is written.
  await expect(stock).toHaveValue("0");
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toHaveCount(0);
  await dateButton(page).click();
  await expect(stock).toHaveValue("1");
  await sheet.getByRole("button", { name: "Un pezzo in più in casa" }).click();
  await sheet.getByLabel("Proponi di ricomprare quando ne restano").fill("1");
  await sheet.getByLabel("Scadenza", { exact: true }).fill("2030-05-01");
  await sheet.getByLabel("Avvisa").selectOption({ label: "1 settimana prima" });
  await save(page);
  await expect(sheet).toBeHidden();

  await reloadSynced(page);
  await open(page, "Ceci in scatola");
  await expect(stock).toHaveValue("2");
  await expect(sheet.getByLabel("Proponi di ricomprare quando ne restano")).toHaveValue("1");
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toHaveValue("2030-05-01");
  await expect(sheet.getByLabel("Avvisa")).toHaveValue("7");

  await stock.fill("0");
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toBeDisabled();
  await expect(sheet.getByText("Con 0 pezzi in casa non c'è niente che scada.")).toBeVisible();
  await save(page);
  await toast(page).getByRole("button", { name: "Annulla" }).click();
  await open(page, "Ceci in scatola");
  await expect(stock).toHaveValue("2");
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toHaveValue("2030-05-01");
});

test("bad input brings the In casa card into view; a half typed date is refused", async ({ page }) => {
  const sheet = await newItem(page, "Latte di riso");
  await sheet.getByLabel("Quanti in casa", { exact: true }).fill("1,5");
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("numero intero da 0 a 9999");
  await expect(pantryCard(page)).toBeInViewport();

  await sheet.getByLabel("Quanti in casa", { exact: true }).fill("1");
  await dateButton(page).click();
  const date = sheet.getByLabel("Scadenza", { exact: true });
  // Only the first part of the date.
  await date.pressSequentially("1");
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("incompleta");
  await expect(pantryCard(page)).toBeInViewport();
  // Emptied, it saves as such.
  await date.fill("");
  await save(page);
  await expect(sheet).toBeHidden();
});

test("a memo sheet has no In casa card, and an article sheet has no schedule", async ({ page }) => {
  const sheet = await newItem(page, "Sbrinare il freezer");
  await expect(pantryCard(page)).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Quando" })).toHaveCount(0);
  await save(page);
  await page.goto("/#/memo");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un promemoria" });
  await quickAdd.fill("Sbrinare il congelatore");
  await quickAdd.press("Enter");
  await page.getByRole("button", { name: "Sbrinare il congelatore", exact: true }).click();
  const memo = page.getByRole("dialog", { name: "Promemoria Sbrinare il congelatore" });
  await expect(memo.getByRole("group", { name: "Quando" })).toBeVisible();
  await expect(pantryCard(page)).toHaveCount(0);
  await expect(memo.getByRole("group", { name: "Stato" })).toHaveCount(0);
});

test("pieces are counted with no choice to make; a date is added and dropped, and Non seguire più goes back to nothing", async ({ page }) => {
  const sheet = await newItem(page, "Pasta corta");
  const stock = sheet.getByLabel("Quanti in casa", { exact: true });
  await sheet.getByRole("button", { name: "Un pezzo in più in casa" }).click();
  await expect(stock).toHaveValue("1");
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toHaveCount(0);
  await dateButton(page).click();
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Senza scadenze" }).click();
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toHaveCount(0);
  await expect(stock).toHaveValue("1");
  await save(page);
  await expect(sheet).toBeHidden();

  await reloadSynced(page);
  await open(page, "Pasta corta");
  await expect(stock).toHaveValue("1");
  await sheet.getByRole("button", { name: "Non seguire più" }).click();
  await expect(stock).toHaveValue("0");
  await save(page);
  await open(page, "Pasta corta");
  await expect(stock).toHaveValue("0");
  await expect(sheet.getByRole("button", { name: "Non seguire più" })).toHaveCount(0);
});
