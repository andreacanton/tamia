import { expect, test } from "@playwright/test";

test("add, check, undo, check again and restore from recently checked", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  const recent = page.getByRole("region", { name: "Spuntati di recente" });

  await quickAdd.fill("Latte di prova");
  await quickAdd.press("Enter");
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  await needed.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
  await expect(needed.getByText("Latte di prova")).toBeHidden();
  await expect(recent.getByText("Latte di prova")).toBeVisible();

  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();
  await expect(recent.getByText("Latte di prova")).toBeHidden();

  await needed.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
  await expect(needed.getByText("Latte di prova")).toBeHidden();

  await recent.getByRole("button", { name: "Rimetti Latte di prova com'era" }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  // The state survives a reload: it is on the server, not only in this page.
  await page.reload();
  await expect(page.getByRole("region", { name: /Da comprare/ }).getByText("Latte di prova")).toBeVisible();
});

test.describe("reminders order", () => {
  test.use({ geolocation: { latitude: 40.0, longitude: 5.0 }, permissions: ["geolocation"] });

  test("drag a reminder, undo it, and Store mode follows the same order without handles", async ({ page }) => {
    await page.goto("/");
    const modeSwitch = page.getByLabel("Modalità");
    await modeSwitch.selectOption("home");

    await page.getByRole("link", { name: "Luoghi" }).click();
    await page.getByRole("button", { name: "Aggiungi luogo" }).click();
    const place = page.getByRole("dialog", { name: "Nuovo luogo" });
    await place.getByLabel("Nome").fill("Store R di prova");
    await place.getByLabel("Latitudine").fill("40");
    await place.getByLabel("Longitudine").fill("5");
    await place.getByLabel("Raggio (metri)").fill("150");
    await place.getByRole("button", { name: "Salva" }).click();
    await page.getByRole("link", { name: "Indietro" }).click();

    const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
    for (const name of ["Ricordo A di prova", "Ricordo B di prova", "Ricordo C di prova"]) {
      await quickAdd.fill(name);
      await quickAdd.press("Enter");
      await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name }).click();
      const sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
      await sheet.locator('select[name="state"]').selectOption("reminder");
      await sheet.getByLabel("Luogo preferito").selectOption({ label: "Store R di prova" });
      await sheet.getByRole("button", { name: "Salva" }).click();
    }

    const reminders = page.getByRole("region", { name: /Promemoria/ });
    const names = () => reminders.locator("li .name").allTextContents();
    const initial = ["Ricordo A di prova", "Ricordo B di prova", "Ricordo C di prova"];
    await expect.poll(names).toEqual(initial);

    const handle = reminders.getByRole("button", { name: "Trascina Ricordo A di prova" });
    await handle.scrollIntoViewIfNeeded();
    const from = (await handle.boundingBox())!;
    const to = (await reminders.getByRole("listitem").filter({ hasText: "Ricordo B di prova" }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + to.height - 2, { steps: 12 });
    await page.mouse.up();
    const moved = ["Ricordo B di prova", "Ricordo A di prova", "Ricordo C di prova"];
    await expect.poll(names).toEqual(moved);
    await expect(page.getByRole("status")).toContainText("Spostato: Ricordo A di prova");

    await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
    await expect.poll(names).toEqual(initial);

    // Move again, then check Store mode shows the same order and no handle.
    const again = (await reminders.getByRole("button", { name: "Trascina Ricordo A di prova" }).boundingBox())!;
    const target = (await reminders.getByRole("listitem").filter({ hasText: "Ricordo B di prova" }).boundingBox())!;
    await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
    await page.mouse.down();
    await page.mouse.move(again.x + again.width / 2, target.y + target.height - 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(names).toEqual(moved);

    await page.reload();
    await expect(modeSwitch.locator("option:checked")).toHaveText("Store R di prova");
    const storeReminders = page.getByRole("region", { name: /Promemoria/ });
    await expect.poll(() => storeReminders.locator("li .name").allTextContents()).toEqual(moved);
    await expect(storeReminders.getByRole("button", { name: /^Trascina / })).toHaveCount(0);
  });
});
