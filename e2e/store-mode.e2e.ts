import { expect, test, type Page } from "@playwright/test";

const PLACE = { lat: 45.0, lon: 9.0 };

async function addPlace(page: Page, name: string, lat: number, lon: number) {
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
  await sheet.getByLabel("Nome").fill(name);
  await sheet.getByLabel("Latitudine").fill(String(lat));
  await sheet.getByLabel("Longitudine").fill(String(lon));
  await sheet.getByLabel("Raggio (metri)").fill("150");
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("button", { name })).toBeVisible();
  await page.getByRole("link", { name: "Indietro" }).click();
}

async function addItem(page: Page, text: string) {
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(text);
  await quickAdd.press("Enter");
}

const modeSwitch = (page: Page) => page.getByLabel("Modalità");

test("a place added without price shows as such and puts the item in that store's list", async ({ page }) => {
  await page.goto("/");
  await modeSwitch(page).selectOption("home");
  await addPlace(page, "Store Z di prova", 46.0, 10.0);
  await addItem(page, "Sale di prova");
  await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Sale di prova" }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Sale di prova/ });
  await sheet.getByRole("button", { name: "Aggiungi luogo o prezzo" }).click();
  const form = sheet.getByRole("group", { name: "Luogo o prezzo" });
  await form.locator('select[name="price-place"]').selectOption({ label: "Store Z di prova" });
  await form.getByRole("button", { name: "Salva" }).click();
  await expect(sheet.getByRole("listitem").filter({ hasText: "Store Z di prova" })).toContainText("senza prezzo");
  await sheet.getByRole("button", { name: "Chiudi" }).click();

  await modeSwitch(page).selectOption({ label: "Store Z di prova" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await expect(needed.getByRole("listitem").filter({ hasText: "Sale di prova" })).toContainText("Prezzo mancante");
});

test.describe("inside the radius", () => {
  test.use({ geolocation: { latitude: PLACE.lat, longitude: PLACE.lon }, permissions: ["geolocation"] });

  test("opens Store mode; drag and arrow-key reorder with undo and reload; watchlist, missing price and reminders", async ({ page }) => {
    await page.goto("/");
    await modeSwitch(page).selectOption("home");
    await addPlace(page, "Store G di prova", PLACE.lat, PLACE.lon);
    await addPlace(page, "Store H di prova", 46.0, 10.0);

    for (const name of ["Arance di prova", "Burro di prova", "Cipolle di prova"]) await addItem(page, name);

    // A watchlist item below its threshold, one with no price, and reminders for two places.
    await addItem(page, "Olio di prova");
    await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Olio di prova" }).click();
    let sheet = page.getByRole("dialog", { name: /Articolo Olio di prova/ });
    await sheet.locator('select[name="state"]').selectOption("watchlist");
    await sheet.locator('select[name="unit"]').selectOption("l");
    await sheet.getByLabel("Soglia (€ per unità)").fill("8,00");
    await sheet.getByRole("button", { name: "Salva" }).click();
    await page.getByRole("region", { name: /Da tenere d'occhio/ }).getByRole("button", { name: "Olio di prova" }).click();
    await sheet.getByRole("button", { name: "Aggiungi luogo o prezzo" }).click();
    const form = sheet.getByRole("group", { name: "Luogo o prezzo" });
    await form.locator('select[name="price-place"]').selectOption({ label: "Store G di prova" });
    await form.getByLabel("Prezzo a scaffale (€)").fill("7,00");
    await form.getByRole("button", { name: "Salva" }).click();
    await sheet.getByRole("button", { name: "Salva" }).click();

    await addItem(page, "Aceto di prova");
    await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Aceto di prova" }).click();
    sheet = page.getByRole("dialog", { name: /Articolo Aceto di prova/ });
    await sheet.locator('select[name="state"]').selectOption("watchlist");
    await sheet.getByRole("button", { name: "Salva" }).click();

    for (const [name, place] of [["Ricordo G di prova", "Store G di prova"], ["Ricordo H di prova", "Store H di prova"]] as [string, string][]) {
      await addItem(page, name);
      await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name }).click();
      sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
      await sheet.locator('select[name="state"]').selectOption("reminder");
      await sheet.getByLabel("Luogo preferito").selectOption({ label: place });
      await sheet.getByRole("button", { name: "Salva" }).click();
    }

    // Detection happens on open.
    await page.reload();
    await expect(modeSwitch(page)).toHaveValue(/.+/);
    await expect(page.getByRole("region", { name: /Da comprare/ })).toBeVisible();
    await expect(modeSwitch(page).locator("option:checked")).toHaveText("Store G di prova");

    const watch = page.getByRole("region", { name: /Da tenere d'occhio/ });
    await expect(watch.getByRole("listitem").filter({ hasText: "Olio di prova" })).toContainText("sotto soglia");
    await expect(watch.getByRole("listitem").filter({ hasText: "Aceto di prova" })).toContainText("Prezzo mancante");
    const reminders = page.getByRole("region", { name: /Promemoria/ });
    await expect(reminders.getByText("Ricordo G di prova")).toBeVisible();
    await expect(reminders.getByText("Ricordo H di prova")).toBeHidden();

    // Missing price opens the form prefilled with this place.
    await watch.getByRole("button", { name: "Prezzo mancante Aceto di prova" }).click();
    const missing = page.getByRole("group", { name: "Luogo o prezzo" });
    await expect(missing.locator('select[name="price-place"]').locator("option:checked")).toHaveText("Store G di prova");
    await expect(missing.getByLabel("Prezzo a scaffale (€)")).toHaveValue("");
    await missing.getByRole("button", { name: "Annulla" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Chiudi" }).click();

    // Reorder: drag Cipolle above Arance; the toast undoes exactly that move, and a drag survives a reload.
    const needed = page.getByRole("region", { name: /Da comprare/ });
    const names = async () => (await needed.locator("li .name").allTextContents()).filter((n) => ["Arance", "Burro", "Cipolle"].some((p) => n.startsWith(p)));
    expect(await names()).toEqual(["Arance di prova", "Burro di prova", "Cipolle di prova"]);
    await expect(needed.getByRole("button", { name: /^Sposta / })).toHaveCount(0);
    const dragAbove = async (name: string, target: string) => {
      const handle = needed.getByRole("button", { name: `Trascina ${name}` });
      await handle.scrollIntoViewIfNeeded();
      const from = (await handle.boundingBox())!;
      const to = (await needed.getByRole("listitem").filter({ hasText: target }).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(from.x + from.width / 2, to.y + 2, { steps: 12 });
      await page.mouse.up();
    };
    await dragAbove("Cipolle di prova", "Arance di prova");
    await expect.poll(names).toEqual(["Cipolle di prova", "Arance di prova", "Burro di prova"]);
    await expect(page.getByRole("status")).toContainText("Spostato: Cipolle di prova");
    await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
    await expect.poll(names).toEqual(["Arance di prova", "Burro di prova", "Cipolle di prova"]);
    await dragAbove("Cipolle di prova", "Arance di prova");
    await expect.poll(names).toEqual(["Cipolle di prova", "Arance di prova", "Burro di prova"]);
    await page.reload();
    await expect(modeSwitch(page).locator("option:checked")).toHaveText("Store G di prova");
    await expect.poll(names).toEqual(["Cipolle di prova", "Arance di prova", "Burro di prova"]);

    // ArrowDown on the focused handle of the first row moves it to second place.
    const allNames = () => needed.locator("li .name").allTextContents();
    const before = await allNames();
    await needed.getByRole("button", { name: `Trascina ${before[0]}` }).focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(allNames).toEqual([before[1], before[0], ...before.slice(2)]);
    await expect(needed.getByRole("button", { name: `Trascina ${before[0]}` })).toBeFocused();
    const order = await names();

    // Checking a watchlist item gives a check toast and leaves the order alone.
    await watch.getByRole("listitem").filter({ hasText: "Olio di prova" }).getByRole("checkbox").click();
    await expect(page.getByRole("status")).toContainText("Spuntato: Olio di prova");
    await expect.poll(names).toEqual(order);

    // The switch can go back to Home by hand.
    await modeSwitch(page).selectOption("home");
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
  });

  test("quick add in Store mode adds a new item and reactivates a catalog item", async ({ page }) => {
    await page.goto("/");
    await modeSwitch(page).selectOption("home");
    await addPlace(page, "Store L di prova", PLACE.lat, PLACE.lon);
    await addItem(page, "Latte di prova");
    await page.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
    await page.reload();
    // GPS detection is asynchronous: wait for Store mode before reading the detected place.
    await expect(modeSwitch(page).locator("option:checked")).toHaveText(/^Store . di prova$/);
    const placeName = await modeSwitch(page).locator("option:checked").textContent();
    const needed = page.getByRole("region", { name: /Da comprare/ });
    await expect(needed.getByText("Latte di prova")).toBeHidden();

    // A new item lands in "Da comprare" without leaving Store mode.
    await addItem(page, "Farina di prova");
    await expect(needed.getByRole("button", { name: "Farina di prova", exact: true })).toBeVisible();
    await expect(modeSwitch(page).locator("option:checked")).toHaveText(placeName ?? "");

    // An existing catalog item is reactivated from the suggestions, not duplicated.
    await page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" }).fill("Latte");
    await page.getByRole("list", { name: "Risultati" }).getByRole("button", { name: "Da comprare" }).click();
    await expect(needed.getByRole("button", { name: "Latte di prova", exact: true })).toHaveCount(1);
    await expect(page.getByRole("status")).toContainText("Latte di prova");
  });
});

test.describe("outside the radius", () => {
  test.use({ geolocation: { latitude: 10, longitude: 10 }, permissions: ["geolocation"] });

  test("opens Home", async ({ page }) => {
    await page.goto("/");
    await addPlace(page, "Store I di prova", PLACE.lat, PLACE.lon);
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await expect(modeSwitch(page).locator("option:checked")).toHaveText("Casa");
  });
});

test.describe("late detection", () => {
  test.use({ geolocation: { latitude: 47.0, longitude: 11.0 }, permissions: ["geolocation"] });

  test("shows a banner instead of switching", async ({ page }) => {
    await page.goto("/");
    await addPlace(page, "Store K di prova", 47.0, 11.0);
    await page.addInitScript(() => {
      const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = (ok, err, opts) => void setTimeout(() => original(ok, err, opts), 6000);
    });
    await page.reload();
    const banner = page.getByTestId("mode-suggestion");
    await expect(banner).toContainText("Sei da Store K di prova?", { timeout: 15_000 });
    await expect(modeSwitch(page).locator("option:checked")).toHaveText("Casa");
    await banner.getByRole("button", { name: "Apri" }).click();
    await expect(modeSwitch(page).locator("option:checked")).toHaveText("Store K di prova");
    await expect(banner).toBeHidden();
  });
});

test.describe("denied", () => {
  test.use({ geolocation: { latitude: PLACE.lat, longitude: PLACE.lon }, permissions: [] });

  test("opens Home", async ({ page }) => {
    await page.goto("/");
    await addPlace(page, "Store J di prova", PLACE.lat, PLACE.lon);
    await page.reload();
    await page.waitForTimeout(500);
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await expect(modeSwitch(page).locator("option:checked")).toHaveText("Casa");
  });
});
