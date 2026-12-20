import { expect, test, type Page } from "@playwright/test";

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

test("saving a price hides the toast and shows none", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const place = page.getByRole("dialog", { name: "Nuovo luogo" });
  await place.getByLabel("Nome").fill("Negozio toast");
  await place.getByRole("button", { name: "Salva" }).click();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await add(page, "Olio toast");
  await add(page, "Sale toast");
  await needed(page).getByRole("checkbox", { name: "Spunta Sale toast" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Spuntato" })).toBeVisible();
  await needed(page).getByRole("button", { name: "Olio toast", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Olio toast/ });
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await sheet.getByRole("button", { name: "+ Aggiungi luogo" }).click();
  const form = sheet.getByRole("group", { name: "Aggiungi luogo" });
  await form.locator('select[name="new-place"]').selectOption({ label: "Negozio toast" });
  await form.getByLabel("Scaffale (€)").fill("2,00");
  await form.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Annulla" })).toBeHidden();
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
