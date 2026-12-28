import { expect, test, type Page } from "@playwright/test";
import { addInterval } from "../domain/src/schedule.ts";
import { waitSynced } from "./helpers.ts";

/** The local day of the browser, which runs on this machine. */
function day(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const region = (page: Page, name: RegExp) => page.getByRole("region", { name });
const needed = (page: Page) => region(page, /Da comprare/);
const memos = (page: Page) => region(page, /Da ricordare/);

/** Adds an item and opens its sheet with the state drafted as Memo. */
async function newMemo(page: Page, name: string) {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(name);
  await quickAdd.press("Enter");
  await needed(page).getByRole("button", { name, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: `Articolo ${name}` });
  await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Memo", exact: true }).click();
  return sheet;
}

async function reopen(page: Page, name: string) {
  await memos(page).getByRole("button", { name, exact: true }).click();
  return page.getByRole("dialog", { name: `Articolo ${name}` });
}

const save = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Salva", exact: true }).click();
const pressed = (page: Page, group: string, button: string) =>
  expect(page.getByRole("dialog").getByRole("group", { name: group }).getByRole("button", { name: button, exact: true })).toHaveAttribute("aria-pressed", "true");

test("a memo every 3 months keeps its schedule, and Senza data removes it", async ({ page }) => {
  const sheet = await newMemo(page, "Filtro trimestrale");
  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: "Si ripete" }).click();
  await sheet.getByLabel("Ogni", { exact: true }).fill("3");
  await expect(sheet.getByLabel("Prossima volta")).toHaveValue(addInterval(day(), 3, "month"));
  // An empty number is refused from the other tab too, and nothing is saved.
  await sheet.getByLabel("Ogni", { exact: true }).fill("");
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("un numero intero da 1 a 365");
  await expect(sheet.getByRole("tab", { name: "Dettagli" })).toHaveAttribute("aria-selected", "true");
  await sheet.getByLabel("Ogni", { exact: true }).fill("3");
  // Due today, so that the row is on Home to reopen it.
  await sheet.getByLabel("Prossima volta").fill(day());
  await sheet.getByLabel("Avvisa").selectOption({ label: "1 settimana prima" });
  await save(page);
  await expect(sheet).toBeHidden();

  await reopen(page, "Filtro trimestrale");
  await pressed(page, "Quando", "Si ripete");
  await expect(sheet.getByLabel("Ogni", { exact: true })).toHaveValue("3");
  await expect(sheet.getByLabel("Unità di tempo")).toHaveValue("month");
  await pressed(page, "Riparte da", "Quando lo faccio");
  await expect(sheet.getByLabel("Prossima volta")).toHaveValue(day());
  await expect(sheet.getByLabel("Avvisa")).toHaveValue("7");

  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: "Senza data" }).click();
  await save(page);
  await reopen(page, "Filtro trimestrale");
  await pressed(page, "Quando", "Senza data");
  await expect(sheet.getByLabel("Prossima volta")).toHaveCount(0);
});

test("a memo to do once keeps its date and notice", async ({ page }) => {
  const sheet = await newMemo(page, "Tagliando una volta");
  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: "Una volta" }).click();
  await expect(sheet.getByLabel("Giorno", { exact: true })).toHaveValue(day());
  await sheet.getByLabel("Giorno", { exact: true }).fill(day(2));
  await sheet.getByLabel("Avvisa").selectOption({ label: "3 giorni prima" });
  await save(page);
  await reopen(page, "Tagliando una volta");
  await pressed(page, "Quando", "Una volta");
  await expect(sheet.getByLabel("Giorno", { exact: true })).toHaveValue(day(2));
  await expect(sheet.getByLabel("Avvisa")).toHaveValue("3");
});

test("checking a repeating memo due today takes it off Home; Annulla brings it back with its date", async ({ page }) => {
  const sheet = await newMemo(page, "Piante mensili");
  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: "Si ripete" }).click();
  await sheet.getByLabel("Prossima volta").fill(day());
  await save(page);
  const row = memos(page).getByRole("button", { name: "Piante mensili", exact: true });
  await expect(row).toBeVisible();

  await memos(page).getByRole("checkbox", { name: "Spunta Piante mensili" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(row).toBeVisible();
  await reopen(page, "Piante mensili");
  await expect(sheet.getByLabel("Prossima volta")).toHaveValue(day());
  await expect(sheet.getByText(/Fatto l'ultima volta/)).toHaveCount(0);
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).click();
  await waitSynced(page);
});
