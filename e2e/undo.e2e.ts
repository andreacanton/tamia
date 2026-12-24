import { expect, test, type Page } from "@playwright/test";
import { reloadSynced, waitSynced } from "./helpers.ts";

async function add(page: Page, text: string) {
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(text);
  await quickAdd.press("Enter");
}

const needed = (page: Page) => page.getByRole("region", { name: /Da comprare/ });

test("any other dispatch hides the toast", async ({ page }) => {
  await page.goto("/");
  await add(page, "Latte toast");
  await needed(page).getByRole("checkbox", { name: "Spunta Latte toast" }).click();
  const toast = page.getByRole("status").filter({ hasText: "Spuntato: Latte toast" });
  await expect(toast).toBeVisible();
  await add(page, "Pane toast");
  await expect(toast).toBeHidden();
  await expect(needed(page).getByText("Pane toast")).toBeVisible();
});

test("Annulla restores only the item the toast names", async ({ page }) => {
  await page.goto("/");
  await add(page, "Latte undo");
  await add(page, "Pane undo");
  await needed(page).getByRole("checkbox", { name: "Spunta Pane undo" }).click();
  await needed(page).getByRole("checkbox", { name: "Spunta Latte undo" }).click();
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(needed(page).getByText("Latte undo")).toBeVisible();
  await expect(needed(page).getByText("Pane undo")).toBeHidden();
});

async function addPlace(page: Page, name: string) {
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const place = page.getByRole("dialog", { name: "Nuovo luogo" });
  await place.getByLabel("Nome").fill(name);
  await place.getByRole("button", { name: "Salva" }).click();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
}

/** Opens the sheet of `item` and drafts a change in every part of it, without saving. */
async function draftEverything(page: Page, item: string, place: string) {
  await needed(page).getByRole("button", { name: item, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: `Articolo ${item}` });
  await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Watchlist" }).click();
  await sheet.getByRole("textbox", { name: "Quantità", exact: true }).fill("x2");
  await sheet.getByRole("button", { name: "Aumenta quantità" }).click();
  await expect(sheet.getByRole("textbox", { name: "Quantità", exact: true })).toHaveValue("3");
  await sheet.getByLabel("Nome").fill(`${item} nuovo`);
  await sheet.getByLabel("Nota").fill("Nota toast");
  await sheet.getByRole("button", { name: "Al litro" }).click();
  await sheet.getByLabel("Soglia della watchlist").fill("9,00");
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const form = sheet.getByRole("group", { name: "Collega un luogo" });
  await form.locator('select[name="new-place"]').selectOption({ label: place });
  await form.getByLabel("Scaffale (€)").fill("2,00");
  return { sheet, form };
}

const eventCount = async (page: Page) => {
  let seq = 0;
  for (let more = true; more; ) ({ seq, more } = (await (await page.request.get(`/api/events?after=${seq}`)).json()) as { seq: number; more: boolean });
  return seq;
};

test("item sheet: the close button and the backdrop discard the draft", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Negozio bozza");
  await add(page, "Olio bozza");
  await waitSynced(page);
  const before = await eventCount(page);
  for (const close of ["Chiudi", "backdrop"]) {
    const { sheet, form } = await draftEverything(page, "Olio bozza", "Negozio bozza");
    await form.getByRole("button", { name: "Collega", exact: true }).click();
    await expect(sheet.getByRole("tab", { name: /Luoghi/ })).toContainText("1");
    if (close === "backdrop") await page.locator(".sheet-backdrop").click({ position: { x: 10, y: 10 } });
    else await sheet.getByRole("button", { name: close, exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("status")).toHaveCount(0);
    await expect(needed(page).getByText("Olio bozza", { exact: true })).toBeVisible();
  }
  // A save with nothing changed writes nothing and shows no toast.
  await needed(page).getByRole("button", { name: "Olio bozza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(0);
  await waitSynced(page);
  expect(await eventCount(page)).toBe(before);
});

test("item sheet: Elimina asks for a second tap, removes the item everywhere and can be undone", async ({ page }) => {
  await page.goto("/");
  await add(page, "Aceto da eliminare");
  const open = async () => {
    await needed(page).getByRole("button", { name: "Aceto da eliminare", exact: true }).click();
    return page.getByRole("dialog");
  };
  let sheet = await open();
  await sheet.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Confermi?" })).toBeVisible();
  // Without the second tap it goes back, and nothing is deleted.
  await expect(sheet.getByRole("button", { name: "Elimina", exact: true })).toBeVisible({ timeout: 6000 });
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).click();

  sheet = await open();
  await sheet.getByRole("button", { name: "Elimina", exact: true }).click();
  await sheet.getByRole("button", { name: "Confermi?" }).click();
  await expect(sheet).toBeHidden();
  await expect(needed(page).getByText("Aceto da eliminare")).toHaveCount(0);
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Eliminato: Aceto da eliminare");
  await toast.getByRole("button", { name: "Annulla" }).click();
  await expect(needed(page).getByText("Aceto da eliminare")).toBeVisible();

  sheet = await open();
  await sheet.getByRole("button", { name: "Elimina", exact: true }).click();
  await sheet.getByRole("button", { name: "Confermi?" }).click();
  await expect(sheet).toBeHidden();
  await reloadSynced(page);
  await waitSynced(page);
  await expect(needed(page)).toBeVisible();
  await expect(needed(page).getByText("Aceto da eliminare")).toHaveCount(0);
  // Not in the catalog search either.
  await page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" }).fill("Aceto da elim");
  await expect(page.getByText("Aceto da eliminare", { exact: true })).toHaveCount(0);
});

test("item sheet: one save, one toast, and its Annulla undoes everything, on Home and in Store mode", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Negozio toast");
  await add(page, "Olio toast");
  const watch = page.getByRole("region", { name: /Da tenere d'occhio/ });
  for (const mode of ["Casa", "Negozio toast"]) {
    await page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: mode, exact: true }).click();
    const { sheet } = await draftEverything(page, "Olio toast", "Negozio toast");
    // The price still open in its editor is saved too.
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(sheet).toBeHidden();
    const saved = watch.getByRole("listitem").filter({ hasText: "Olio toast nuovo" });
    await expect(saved).toContainText("max 9,00 €");
    await expect(saved).toContainText("2,00 €/l");
    const toast = page.getByRole("status");
    await expect(toast).toHaveCount(1);
    await expect(toast).toContainText("Modificato: Olio toast nuovo");
    await toast.getByRole("button", { name: "Annulla" }).click();
    await expect(watch.getByText("Olio toast nuovo")).toHaveCount(0);

    await needed(page).getByRole("button", { name: "Olio toast", exact: true }).click();
    const reopened = page.getByRole("dialog", { name: "Articolo Olio toast" });
    await expect(reopened.getByRole("textbox", { name: "Quantità", exact: true })).toHaveValue("");
    await expect(reopened.getByLabel("Nota")).toHaveValue("");
    await expect(reopened.getByLabel("Soglia della watchlist")).toHaveValue("");
    await expect(reopened.getByRole("button", { name: "A pezzo" })).toHaveAttribute("aria-pressed", "true");
    await reopened.getByRole("tab", { name: /Luoghi/ }).click();
    await expect(reopened.getByText(/^Nessun luogo collegato/)).toBeVisible();
    await reopened.getByRole("button", { name: "Chiudi", exact: true }).click();
  }
});

test("a too-long name is refused with a message and creates nothing", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await expect(quickAdd).toHaveAttribute("maxlength", "500");
  // maxlength stops typing, so lift it the way a script or autofill could bypass it.
  await quickAdd.evaluate((el) => el.removeAttribute("maxlength"));
  await quickAdd.fill("x".repeat(501));
  await quickAdd.press("Enter");
  await expect(page.getByRole("alert")).toContainText("troppo lungo");
  await expect(needed(page).getByText("xxxxxxxxxx")).toBeHidden();
});

test("saving a first-time quick price in store mode shows no undo toast, while updating an existing price does", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const place = page.getByRole("dialog", { name: "Nuovo luogo" });
  await place.getByLabel("Nome").fill("Bottega rapida");
  await place.getByRole("button", { name: "Salva" }).click();
  await page.getByRole("link", { name: "Torna a Casa" }).click();

  await add(page, "Farro rapido");
  await page.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Bottega rapida" }).click();

  await needed(page).getByRole("button", { name: "Prezzo mancante Farro rapido" }).click();
  let quickPrice = page.getByRole("dialog", { name: "Prezzo rapido Farro rapido" });
  await quickPrice.getByLabel("Prezzo (€)").fill("3,49");
  await quickPrice.getByRole("button", { name: "Salva prezzo" }).click();

  const row = needed(page).getByRole("listitem").filter({ hasText: "Farro rapido" });
  await expect(row).toContainText("3,49 €");
  await expect(page.getByRole("button", { name: "Annulla" })).toBeHidden();

  await row.locator("button.store-price-btn").click();
  quickPrice = page.getByRole("dialog", { name: "Prezzo rapido Farro rapido" });
  await quickPrice.getByLabel("Prezzo (€)").fill("4,10");
  await quickPrice.getByRole("button", { name: "Salva prezzo" }).click();

  await expect(row).toContainText("4,10 €");
  await expect(page.getByRole("status").filter({ hasText: "Farro rapido: prezzo salvato" })).toBeVisible();
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(row).toContainText("3,49 €");
});
