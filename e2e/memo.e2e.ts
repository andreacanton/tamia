import { expect, test, type Locator, type Page } from "@playwright/test";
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
const due = (page: Page) => region(page, /Da fare/);
const coming = (page: Page) => region(page, /In arrivo/);
const byName = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true });
const toast = (page: Page) => page.getByRole("status");
const memos = (page: Page) => region(page, /Da ricordare/);

/** Adds a memo from the Memo screen and opens its sheet. */
async function newMemo(page: Page, name: string) {
  await page.goto("/#/memo");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un promemoria" });
  await quickAdd.fill(name);
  await quickAdd.press("Enter");
  await page.getByRole("button", { name, exact: true }).click();
  backHome = true;
  return page.getByRole("dialog", { name: `Promemoria ${name}` });
}

async function reopen(page: Page, name: string) {
  await memos(page).getByRole("button", { name, exact: true }).click();
  return page.getByRole("dialog", { name: `Promemoria ${name}` });
}

/** True from a memo made on the Memo screen until its first save, which then goes back to Home, where the checks of the tests are. */
let backHome = false;
const save = async (page: Page) => {
  await page.getByRole("dialog").getByRole("button", { name: "Salva", exact: true }).click();
  if (backHome && (await page.getByRole("dialog").count()) === 0) {
    backHome = false;
    await page.getByRole("link", { name: "Torna a Casa" }).click();
  }
};
const pressed = (page: Page, group: string, button: string) =>
  expect(page.getByRole("dialog").getByRole("group", { name: group }).getByRole("button", { name: button, exact: true })).toHaveAttribute("aria-pressed", "true");

test("a memo every 3 months keeps its schedule, and Senza data removes it", async ({ page }) => {
  const sheet = await newMemo(page, "Filtro trimestrale");
  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: "Si ripete" }).click();
  await sheet.getByLabel("Ogni", { exact: true }).fill("3");
  await expect(sheet.getByLabel("Prossima volta")).toHaveValue(addInterval(day(), 3, "month"));
  // An empty number is refused, and nothing is saved.
  await sheet.getByLabel("Ogni", { exact: true }).fill("");
  await save(page);
  await expect(sheet.getByRole("alert")).toContainText("un numero intero da 1 a 365");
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

/** A memo to do once or repeating on `dueOn`, saved from its sheet. */
async function newDatedMemo(page: Page, name: string, kind: "Una volta" | "Si ripete", dueOn: string, notice?: string) {
  const sheet = await newMemo(page, name);
  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: kind }).click();
  await sheet.getByLabel(kind === "Una volta" ? "Giorno" : "Prossima volta", { exact: true }).fill(dueOn);
  if (notice) await sheet.getByLabel("Avvisa").selectOption({ label: notice });
  await save(page);
  await expect(sheet).toBeHidden();
}

test("an upcoming memo is counted on Home and listed on the Memo screen, where it can be edited", async ({ page }) => {
  await newDatedMemo(page, "Bollo in arrivo", "Una volta", day(1));
  // Not due: no row on Home, only the count and the next one.
  await expect(byName(memos(page), "Bollo in arrivo")).toHaveCount(0);
  const upcoming = memos(page).getByRole("link", { name: /in arrivo ·/ });
  await expect(upcoming).toContainText("domani");

  await upcoming.click();
  await expect(page).toHaveURL(/#\/memo$/);
  await expect(page.getByRole("heading", { name: "Promemoria", exact: true })).toBeVisible();
  const row = coming(page).getByRole("listitem").filter({ hasText: "Bollo in arrivo" });
  await expect(row).toContainText("Domani");
  await expect(row.getByRole("button", { name: /^Trascina / })).toHaveCount(0);
  await expect(byName(due(page), "Bollo in arrivo")).toHaveCount(0);

  await byName(coming(page), "Bollo in arrivo").click();
  const sheet = page.getByRole("dialog", { name: "Promemoria Bollo in arrivo" });
  await sheet.getByLabel("Giorno", { exact: true }).fill(day(-2));
  await save(page);
  await expect(due(page).getByRole("listitem").filter({ hasText: "Bollo in arrivo" })).toContainText("Da 2 giorni");
  await expect(byName(coming(page), "Bollo in arrivo")).toHaveCount(0);

  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(byName(memos(page), "Bollo in arrivo")).toBeVisible();
  await memos(page).getByRole("link", { name: "Tutti i promemoria" }).click();
  await expect(byName(due(page), "Bollo in arrivo")).toBeVisible();
});

test("a checked repeating memo moves to In arrivo with its next date, also early, and Annulla puts it back", async ({ page }) => {
  await newDatedMemo(page, "Filtri ripetuti", "Si ripete", day());
  await page.getByRole("link", { name: "Tutti i promemoria" }).click();
  const row = (scope: Locator) => scope.getByRole("listitem").filter({ hasText: "Filtri ripetuti" });
  await expect(row(due(page))).toContainText("Oggi");
  await expect(row(due(page))).toContainText("ogni mese");

  await page.getByRole("checkbox", { name: "Spunta Filtri ripetuti" }).click();
  await expect(row(due(page))).toHaveCount(0);
  await expect(row(coming(page))).toBeVisible();
  await expect(toast(page)).toContainText(/Fatto: Filtri ripetuti · torna (il|l')/);
  await toast(page).getByRole("button", { name: "Annulla" }).click();
  await expect(row(coming(page))).toHaveCount(0);
  await expect(row(due(page))).toContainText("Oggi");

  // Early, from "In arrivo": the next time counts from the day of this check.
  await byName(due(page), "Filtri ripetuti").click();
  const sheet = page.getByRole("dialog", { name: "Promemoria Filtri ripetuti" });
  await sheet.getByLabel("Prossima volta").fill(day(3));
  await save(page);
  await page.getByRole("checkbox", { name: "Spunta Filtri ripetuti" }).click();
  await byName(coming(page), "Filtri ripetuti").click();
  await expect(sheet.getByLabel("Prossima volta")).toHaveValue(addInterval(day(), 1, "month"));
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).click();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await waitSynced(page);
});

test("a memo with a notice is to do before its day", async ({ page }) => {
  await newDatedMemo(page, "Revisione con preavviso", "Una volta", day(5), "1 settimana prima");
  await expect(byName(memos(page), "Revisione con preavviso")).toBeVisible();
  await waitSynced(page);
});

test("an open Home moves an upcoming memo to Da ricordare when its day comes", async ({ page }) => {
  await page.clock.install();
  await newDatedMemo(page, "Memo di domani", "Una volta", day(1));
  await waitSynced(page);
  await expect(byName(memos(page), "Memo di domani")).toHaveCount(0);
  // Past the next midnight: the timer of the day runs.
  await page.clock.fastForward("25:00:00");
  await expect(byName(memos(page), "Memo di domani")).toBeVisible();
});

test("in Store mode a checked repeating memo goes into the cart and comes back with its date", async ({ page }) => {
  await page.goto("/");
  const placeId = crypto.randomUUID();
  const field = (f: string, value: unknown) => ({ id: crypto.randomUUID(), entity: "place", entityId: placeId, field: f, value, at: Date.now(), clientId: "e2e-seed" });
  const seeded = await page.request.post("/api/events", {
    data: { events: [field("name", "Store A dei memo"), field("position", null), field("radius", 100), field("favorite", false)] },
  });
  expect(seeded.ok()).toBe(true);

  const sheet = await newMemo(page, "Lama ripetuta");
  await sheet.getByRole("group", { name: "Quando" }).getByRole("button", { name: "Si ripete" }).click();
  await sheet.getByLabel("Prossima volta").fill(day(-1));
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const add = sheet.getByRole("group", { name: "Collega un luogo" });
  await add.locator('select[name="new-place"]').selectOption({ label: "Store A dei memo" });
  await add.getByRole("button", { name: "Collega", exact: true }).click();
  await save(page);

  const chip = page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Store A dei memo" });
  await chip.click();
  const here = region(page, /^Promemoria/);
  const row = here.getByRole("listitem").filter({ hasText: "Lama ripetuta" });
  await expect(row).toContainText("Da 1 giorno");

  await page.getByRole("checkbox", { name: "Spunta Lama ripetuta" }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Rimetti in lista Lama ripetuta" }).click();
  await expect(row).toContainText("Da 1 giorno");

  // The Store mode survives a visit to the Memo screen, reached from Home's link or its address.
  await page.evaluate(() => (location.hash = "#/memo"));
  await expect(byName(due(page), "Lama ripetuta")).toBeVisible();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await waitSynced(page);
});

const addBar = (page: Page, what: "articolo" | "promemoria" = "articolo") => page.getByRole("textbox", { name: `Aggiungi o cerca un ${what}` });
const choices = (page: Page) => page.getByRole("region", { name: "Suggerimenti" }).getByRole("button", { name: /^(Da comprare|Promemoria) · / });

test("quick add from Home: a text ending in a repetition makes a memo, and Annulla takes it back", async ({ page }) => {
  await page.goto("/");
  await addBar(page).fill("Sfiato caldaia ogni 3 mesi");
  await expect(choices(page)).toHaveText([/^Promemoria · Sfiato caldaiaogni 3 mesi, la prima volta (il|l')/, "Da comprare · Sfiato caldaia ogni 3 mesi"]);
  await addBar(page).press("Enter");
  await expect(toast(page)).toContainText(/Promemoria: Sfiato caldaia · la prima volta (il|l')/);
  await expect(byName(needed(page), "Sfiato caldaia")).toHaveCount(0);
  await expect(memos(page).getByRole("link", { name: /in arrivo ·/ })).toBeVisible();
  await memos(page).getByRole("link", { name: "Tutti i promemoria" }).click();
  await expect(coming(page).getByRole("listitem").filter({ hasText: "Sfiato caldaia" })).toContainText("ogni 3 mesi");

  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await addBar(page).fill("Cambio spugne ogni mese");
  await page.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await toast(page).getByRole("button", { name: "Annulla" }).click();
  await page.goto("/#/memo");
  await expect(byName(coming(page), "Sfiato caldaia")).toBeVisible();
  await expect(byName(page.getByRole("main"), "Cambio spugne")).toHaveCount(0);
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await waitSynced(page);
});

test("the add bar of the Memo screen makes an undated memo with Enter, and a repeating one with a toast", async ({ page }) => {
  await page.goto("/#/memo");
  await addBar(page, "promemoria").fill("Chiamare interno 3");
  await expect(choices(page)).toHaveText(["Promemoria · Chiamare interno 3", "Da comprare · Chiamare interno 3"]);
  await addBar(page, "promemoria").press("Enter");
  await expect(byName(due(page), "Chiamare interno 3")).toBeVisible();
  await expect(toast(page)).toContainText("Promemoria: Chiamare interno 3");
  await addBar(page, "promemoria").fill("Spurgo termosifoni ogni anno");
  await addBar(page, "promemoria").press("Enter");
  await expect(byName(coming(page), "Spurgo termosifoni")).toBeVisible();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await waitSynced(page);
});

test("the popover adds a plain text as a memo, and keeps a repetition in the name of a thing to buy", async ({ page }) => {
  await page.goto("/");
  await addBar(page).fill("Orlo dei pantaloni");
  await expect(choices(page)).toHaveText(["Da comprare · Orlo dei pantaloni", "Promemoria · Orlo dei pantaloni"]);
  await choices(page).filter({ hasText: "Promemoria ·" }).click();
  await expect(byName(memos(page), "Orlo dei pantaloni")).toBeVisible();
  await expect(byName(needed(page), "Orlo dei pantaloni")).toHaveCount(0);

  await addBar(page).fill("Rivista ogni mese");
  await choices(page).filter({ hasText: "Da comprare ·" }).click();
  await expect(byName(needed(page), "Rivista ogni mese")).toBeVisible();
  await waitSynced(page);
});

test("a name taken by a memo is not turned into an article by the add bar, nor the other way round", async ({ page }) => {
  await page.goto("/");
  await addBar(page).fill("Spurgo tubi");
  await choices(page).filter({ hasText: "Promemoria ·" }).click();
  await expect(byName(memos(page), "Spurgo tubi")).toBeVisible();

  await addBar(page).fill("spurgo tubi");
  await choices(page).filter({ hasText: "Da comprare ·" }).click();
  await expect(page.getByText("C'è già un promemoria con questo nome.")).toBeVisible();
  await expect(byName(needed(page), "Spurgo tubi")).toHaveCount(0);
  await waitSynced(page);
});
