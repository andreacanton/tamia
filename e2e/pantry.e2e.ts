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

const pantryTab = (page: Page) => page.getByRole("dialog").getByRole("tab", { name: "Dispensa" });
const track = (page: Page, choice: string) => page.getByRole("dialog").getByRole("group", { name: "Cosa seguire" }).getByRole("button", { name: choice });
const state = (page: Page, choice: string) => page.getByRole("dialog").getByRole("group", { name: "Stato" }).getByRole("button", { name: choice, exact: true });
const save = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Salva", exact: true }).click();

test("what is followed of an item is saved, seen again after a reload, and undone", async ({ page }) => {
  const sheet = await newItem(page, "Ceci in scatola");
  await pantryTab(page).click();
  await expect(sheet.getByRole("group", { name: "Cosa seguire" }).locator('[aria-pressed="true"]')).toHaveCount(0);
  await track(page, "Entrambe").click();
  const stock = sheet.getByLabel("Quanti in casa", { exact: true });
  await expect(stock).toHaveValue("1");
  await sheet.getByRole("button", { name: "Un pezzo in più in casa" }).click();
  await sheet.getByLabel("Proponi di ricomprare quando ne restano").fill("1");
  await sheet.getByLabel("Scadenza", { exact: true }).fill("2030-05-01");
  await sheet.getByLabel("Avvisa").selectOption({ label: "1 settimana prima" });
  await save(page);
  await expect(sheet).toBeHidden();

  await reloadSynced(page);
  await open(page, "Ceci in scatola");
  await pantryTab(page).click();
  await expect(track(page, "Entrambe")).toHaveAttribute("aria-pressed", "true");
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
  await pantryTab(page).click();
  await expect(stock).toHaveValue("2");
  await expect(sheet.getByLabel("Scadenza", { exact: true })).toHaveValue("2030-05-01");
});

test("bad input opens the Dispensa tab; a half typed date is refused", async ({ page }) => {
  const sheet = await newItem(page, "Latte di riso");
  await pantryTab(page).click();
  await track(page, "Quantità").click();
  await sheet.getByLabel("Quanti in casa", { exact: true }).fill("1,5");
  await sheet.getByRole("tab", { name: "Dettagli" }).click();
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("numero intero da 0 a 9999");
  await expect(pantryTab(page)).toHaveAttribute("aria-selected", "true");

  await track(page, "Scadenza").click();
  const date = sheet.getByLabel("Scadenza", { exact: true });
  // Only the first part of the date, from the tab itself and from another one.
  await date.pressSequentially("1");
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("incompleta");
  await sheet.getByRole("tab", { name: "Dettagli" }).click();
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("incompleta");
  await expect(pantryTab(page)).toHaveAttribute("aria-selected", "true");
  // The input shown now is empty, and saves as such.
  await save(page);
  await expect(sheet).toBeHidden();
});

test("a memo has no Dispensa tab", async ({ page }) => {
  const sheet = await newItem(page, "Sbrinare il freezer");
  await pantryTab(page).click();
  await track(page, "Quantità").click();
  await sheet.getByLabel("Quanti in casa", { exact: true }).fill("5");
  await state(page, "Memo").click();
  await expect(pantryTab(page)).toHaveCount(0);
  await expect(sheet.getByRole("tab", { name: "Dettagli" })).toHaveAttribute("aria-selected", "true");
  await state(page, "Da comprare").click();
  await pantryTab(page).click();
  await expect(sheet.getByLabel("Quanti in casa", { exact: true })).toHaveValue("5");
});
