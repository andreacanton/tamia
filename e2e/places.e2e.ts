import { expect, test, type Page } from "@playwright/test";

async function addPlace(page: Page, name: string) {
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
  await sheet.getByLabel("Nome").fill(name);
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("button", { name })).toBeVisible();
  await page.getByRole("link", { name: "Indietro" }).click();
}

async function addPrice(page: Page, place: string, amount: string, quantity: string, unit: string) {
  await page.getByRole("button", { name: "Aggiungi prezzo" }).click();
  await page.locator('select[name="price-place"]').selectOption({ label: place });
  await page.getByLabel("Prezzo a scaffale (€)").fill(amount);
  await page.getByLabel("Quantità").fill(quantity);
  await page.locator('select[name="price-unit"]').selectOption(unit);
}

test("places and prices: cheapest store is suggested, preferred place overrides", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store A di prova");
  await addPlace(page, "Store B di prova");

  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Pasta di prova");
  await quickAdd.press("Enter");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Pasta di prova" }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Pasta di prova/ });
  await sheet.locator('select[name="unit"]').selectOption("kg");
  await sheet.getByRole("button", { name: "Salva" }).click();

  await needed.getByRole("button", { name: "Pasta di prova" }).click();
  await addPrice(page, "Store A di prova", "1,20", "500", "g");
  await expect(page.getByTestId("price-preview")).toHaveText("2,40 €/kg");
  await page.getByRole("button", { name: "Salva prezzo" }).click();
  await addPrice(page, "Store B di prova", "2,10", "1", "kg");
  await page.getByRole("button", { name: "Salva prezzo" }).click();

  // An incompatible unit shows an error and cannot be saved.
  await page.getByRole("button", { name: "Aggiungi prezzo" }).click();
  await page.getByLabel("Prezzo a scaffale (€)").fill("1,00");
  await page.locator('select[name="price-unit"]').selectOption("ml");
  await expect(page.getByRole("alert")).toContainText("non è compatibile");
  await expect(page.getByRole("button", { name: "Salva prezzo" })).toBeDisabled();
  await page.getByRole("button", { name: "Annulla" }).click();

  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(needed.getByText("Store B di prova · 2,10 €/kg")).toBeVisible();

  await needed.getByRole("button", { name: "Pasta di prova" }).click();
  await page.getByLabel("Luogo preferito").selectOption({ label: "Store A di prova" });
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(needed.getByText("Store A di prova · 2,40 €/kg")).toBeVisible();
});

test("price form: Enter on Annulla does not save; unit change removes prices after confirmation", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store C di prova");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Latte di prova");
  await quickAdd.press("Enter");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Latte di prova" }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Latte di prova/ });
  await sheet.locator('select[name="unit"]').selectOption("l");
  await sheet.getByRole("button", { name: "Salva" }).click();

  await needed.getByRole("button", { name: "Latte di prova" }).click();
  await addPrice(page, "Store C di prova", "1,50", "1", "l");
  await page.getByRole("button", { name: "Annulla" }).focus();
  await page.keyboard.press("Enter");
  await expect(sheet.getByText("Nessun prezzo.")).toBeVisible();

  await addPrice(page, "Store C di prova", "1,50", "1", "l");
  await page.getByRole("button", { name: "Salva prezzo" }).click();
  await expect(sheet.getByText("1,50 €/l")).toBeVisible();

  await sheet.locator('select[name="unit"]').selectOption("kg");
  await expect(sheet.getByRole("button", { name: "Aggiungi prezzo" })).toBeDisabled();
  await expect(sheet.getByText("Salva prima la nuova unità")).toBeVisible();

  // Cancelling the confirmation keeps everything.
  page.once("dialog", (d) => d.dismiss());
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(sheet.getByText("1,50 €/l")).toBeVisible();

  page.once("dialog", (d) => {
    expect(d.message()).toBe("I prezzi salvati per questo articolo verranno rimossi");
    return d.accept();
  });
  await sheet.getByRole("button", { name: "Salva" }).click();
  await needed.getByRole("button", { name: "Latte di prova" }).click();
  await expect(sheet.getByText("Nessun prezzo.")).toBeVisible();
});
