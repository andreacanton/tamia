import { expect, test, type Locator, type Page } from "@playwright/test";

async function addPlace(page: Page, name: string) {
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
  await sheet.getByLabel("Nome").fill(name);
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("button", { name })).toBeVisible();
  await page.getByRole("link", { name: "Indietro" }).click();
}

/** Adds a place to the open item sheet's Luoghi tab, with a shelf price when `amount` is given. */
async function addItemPlace(sheet: Locator, place: string, amount?: string, quantity?: string, unit?: string) {
  await sheet.getByRole("button", { name: "+ Aggiungi luogo", exact: true }).click();
  const add = sheet.getByRole("group", { name: "Aggiungi luogo" });
  await add.locator('select[name="new-place"]').selectOption({ label: place });
  if (amount) await add.getByLabel("Scaffale (€)").fill(amount);
  if (quantity) await add.getByLabel(/^(Quantità|Pezzi)$/).fill(quantity);
  if (unit) await add.locator('select[name="new-unit"]').selectOption(unit);
  await add.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(add).toBeHidden();
}

const star = (sheet: Locator, place: string) => sheet.getByRole("button", { name: `Preferito ${place}` });
const row = (sheet: Locator, place: string) => sheet.getByRole("listitem").filter({ hasText: place });
const EMPTY = "Nessun luogo collegato. Il primo che aggiungi diventa il preferito.";

test("places and prices: the first place gets the star, a row opens its price, the star moves the preferred place", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store A di prova");
  await addPlace(page, "Store B di prova");

  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Pasta di prova");
  await quickAdd.press("Enter");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Pasta di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Pasta di prova/ });
  await expect(sheet.getByLabel("Luogo preferito")).toHaveCount(0);
  await sheet.locator('select[name="unit"]').selectOption("kg");
  await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();

  await needed.getByRole("button", { name: "Pasta di prova", exact: true }).click();
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await expect(sheet.getByText(EMPTY)).toBeVisible();

  // A kg item offers only weight units, defaulting to kg.
  await sheet.getByRole("button", { name: "+ Aggiungi luogo", exact: true }).click();
  const add = sheet.getByRole("group", { name: "Aggiungi luogo" });
  await expect(add.locator('select[name="new-unit"] option')).toHaveText(["g", "kg"]);
  await expect(add.locator('select[name="new-unit"]')).toHaveValue("kg");
  await add.locator('select[name="new-place"]').selectOption({ label: "Store A di prova" });
  await add.getByLabel("Scaffale (€)").fill("1,20");
  await add.getByLabel("Quantità").fill("500");
  await add.locator('select[name="new-unit"]').selectOption("g");
  await expect(page.getByTestId("price-preview")).toHaveText("2,40 €/kg");
  await add.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(row(sheet, "Store A di prova")).toContainText("2,40 €/kg");
  await expect(star(sheet, "Store A di prova")).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByText("La stella indica il luogo preferito")).toBeVisible();

  await addItemPlace(sheet, "Store B di prova", "2,10");
  await expect(row(sheet, "Store B di prova")).toContainText("2,10 €/kg");
  await expect(star(sheet, "Store B di prova")).toHaveAttribute("aria-pressed", "false");
  // Places already linked are not offered again.
  await sheet.getByRole("button", { name: "+ Aggiungi luogo", exact: true }).click();
  await expect(sheet.locator('select[name="new-place"] option', { hasText: /^Store (A|B) di prova$/ })).toHaveCount(0);
  await sheet.getByRole("group", { name: "Aggiungi luogo" }).getByRole("button", { name: "Annulla", exact: true }).click();

  // Tapping a row opens its editor under it, empty; a new price replaces the old one and closes it.
  await sheet.getByRole("button", { name: /^Modifica Store A di prova/ }).click();
  const editA = sheet.getByRole("group", { name: "Prezzo Store A di prova" });
  await expect(editA.getByLabel("Scaffale (€)")).toHaveValue("");
  await expect(editA.getByLabel("Quantità")).toHaveValue("1");
  await editA.getByLabel("Scaffale (€)").fill("2,50");
  await editA.getByRole("button", { name: "Salva prezzo", exact: true }).click();
  await expect(editA).toBeHidden();
  await expect(row(sheet, "Store A di prova")).toContainText("2,50 €/kg");
  await expect(sheet.getByText("2,40 €/kg")).toBeHidden();

  // One editor at a time; tapping the open row again closes it.
  await sheet.getByRole("button", { name: /^Modifica Store B di prova/ }).click();
  await sheet.getByRole("button", { name: /^Modifica Store A di prova/ }).click();
  await expect(sheet.getByRole("group", { name: "Prezzo Store B di prova" })).toBeHidden();
  await sheet.getByRole("button", { name: /^Modifica Store A di prova/ }).click();
  await expect(sheet.getByRole("group", { name: /^Prezzo Store/ })).toHaveCount(0);

  // Saving a linked place with no amount changes nothing.
  await sheet.getByRole("button", { name: /^Modifica Store B di prova/ }).click();
  await sheet.getByRole("group", { name: "Prezzo Store B di prova" }).getByRole("button", { name: "Salva prezzo", exact: true }).click();
  await expect(row(sheet, "Store B di prova")).toContainText("2,10 €/kg");

  // Tapping the lit star does nothing; another star moves the preferred place at once, no save needed.
  await star(sheet, "Store A di prova").click();
  await expect(star(sheet, "Store A di prova")).toHaveAttribute("aria-pressed", "true");
  await star(sheet, "Store B di prova").click();
  await expect(star(sheet, "Store B di prova")).toHaveAttribute("aria-pressed", "true");
  await expect(star(sheet, "Store A di prova")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Annulla" })).toBeHidden();
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(needed.getByText("Store B di prova · 2,10 €/kg")).toBeVisible();
});

test("place and price form: a piece item has no unit choice and counts pieces", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store P di prova");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Uova di prova");
  await quickAdd.press("Enter");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Uova di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Uova di prova/ });
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await sheet.getByRole("button", { name: "+ Aggiungi luogo", exact: true }).click();
  const add = sheet.getByRole("group", { name: "Aggiungi luogo" });
  await expect(add.locator('select[name="new-unit"]')).toBeDisabled();
  await add.locator('select[name="new-place"]').selectOption({ label: "Store P di prova" });
  await add.getByLabel("Scaffale (€)").fill("3,00");
  await add.getByLabel("Pezzi").fill("6");
  await expect(page.getByTestId("price-preview")).toHaveText("0,50 €/pz");
  await add.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(row(sheet, "Store P di prova")).toContainText("0,50 €/pz");
});

test("item sheet places tab: offer badge, availability only, and Rimuovi handing the star over", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store O di prova");
  await addPlace(page, "Store D di prova");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Biscotti di prova");
  await quickAdd.press("Enter");

  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Biscotti di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Biscotti di prova/ });
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();

  // Saving an offer price shows the offerta badge on the row.
  await sheet.getByRole("button", { name: "+ Aggiungi luogo", exact: true }).click();
  const add = sheet.getByRole("group", { name: "Aggiungi luogo" });
  await add.locator('select[name="new-place"]').selectOption({ label: "Store O di prova" });
  await add.getByLabel("Scaffale (€)").fill("2,00");
  await add.getByLabel("Prezzo in offerta").check();
  await add.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(row(sheet, "Store O di prova")).toContainText("2,00 €/pz");
  await expect(row(sheet, "Store O di prova")).toContainText("offerta");
  await expect(star(sheet, "Store O di prova")).toHaveAttribute("aria-pressed", "true");

  // A place added with no price is linked as available.
  await addItemPlace(sheet, "Store D di prova");
  await expect(row(sheet, "Store D di prova")).toContainText("senza prezzo");
  await expect(row(sheet, "Store D di prova")).toContainText("disponibile");

  // Rimuovi, in the open row, removes the place; the star moves to the place still linked.
  await sheet.getByRole("button", { name: /^Modifica Store O di prova/ }).click();
  await sheet.getByRole("group", { name: "Prezzo Store O di prova" }).getByRole("button", { name: "Rimuovi", exact: true }).click();
  await expect(row(sheet, "Store O di prova")).toHaveCount(0);
  await expect(star(sheet, "Store D di prova")).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: /^Modifica Store D di prova/ }).click();
  await sheet.getByRole("group", { name: "Prezzo Store D di prova" }).getByRole("button", { name: "Rimuovi", exact: true }).click();
  await expect(sheet.getByText(EMPTY)).toBeVisible();
});

test("price form: unit change removes prices after confirmation", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store C di prova");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Latte di prova");
  await quickAdd.press("Enter");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Latte di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Latte di prova/ });
  await sheet.locator('select[name="unit"]').selectOption("l");
  await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();

  await needed.getByRole("button", { name: "Latte di prova", exact: true }).click();
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await expect(sheet.getByText(EMPTY)).toBeVisible();
  await addItemPlace(sheet, "Store C di prova", "1,50", "1", "l");
  await expect(sheet.getByText("1,50 €/l")).toBeVisible();

  await sheet.getByRole("tab", { name: "Dettagli" }).click();
  await sheet.locator('select[name="unit"]').selectOption("kg");
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await expect(sheet.getByRole("button", { name: /^Modifica Store C di prova/ })).toBeDisabled();
  await expect(star(sheet, "Store C di prova")).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "+ Aggiungi luogo" })).toBeDisabled();
  await expect(sheet.getByText("Salva prima la nuova unità")).toBeVisible();

  // Cancelling the confirmation keeps everything.
  page.once("dialog", (d) => d.dismiss());
  await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();
  await expect(sheet.getByText("1,50 €/l")).toBeVisible();

  page.once("dialog", (d) => {
    expect(d.message()).toBe("I prezzi salvati per questo articolo verranno rimossi");
    return d.accept();
  });
  await sheet.getByRole("button", { name: "Salva modifiche", exact: true }).click();
  await needed.getByRole("button", { name: "Latte di prova", exact: true }).click();
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  // The prices are gone; the preferred place stays.
  await expect(sheet.getByText("1,50 €/l")).toBeHidden();
  await expect(row(sheet, "Store C di prova")).toContainText("senza prezzo");
});

test("Home chips: a favorite place comes first while Luoghi stays alphabetical", async ({ page }) => {
  await page.goto("/");
  // Added in reverse alphabetical order, so the header order cannot come from insertion.
  await addPlace(page, "Zeta di prova");
  await addPlace(page, "Alfa di prova");

  // The other tests leave their places in the same catalog: only these two are checked.
  await page.getByRole("link", { name: "Luoghi" }).click();
  const placeNames = page
    .getByRole("listitem")
    .filter({ hasText: /^(Alfa|Zeta) di prova/ })
    .locator(".place-card-name");
  await expect(placeNames).toHaveText(["Alfa di prova", "Zeta di prova"]);

  // Toggle favorite directly from the star in the list (autosave), while Luoghi stays alphabetical.
  const zetaRow = page.getByRole("listitem").filter({ hasText: "Zeta di prova" });
  const zetaStar = zetaRow.getByRole("button", { name: "Segna come preferito" });
  await zetaStar.click();
  await expect(zetaRow.getByRole("button", { name: "Rimuovi dai preferiti" })).toHaveAttribute("aria-pressed", "true");
  await expect(placeNames).toHaveText(["Alfa di prova", "Zeta di prova"]);

  // In the edit sheet, the star next to the name reflects the state and autosaves even if closed without Salva.
  await page.getByRole("button", { name: "Zeta di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Luogo Zeta di prova" });
  const sheetStar = sheet.getByRole("button", { name: "Rimuovi dai preferiti" });
  await expect(sheetStar).toHaveAttribute("aria-pressed", "true");
  await sheetStar.click();
  await expect(sheet.getByRole("button", { name: "Segna come preferito" })).toHaveAttribute("aria-pressed", "false");
  await sheet.getByRole("button", { name: "Segna come preferito", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Rimuovi dai preferiti" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).first().click();

  await expect(zetaRow.getByRole("button", { name: "Rimuovi dai preferiti" })).toHaveAttribute("aria-pressed", "true");
  await expect(placeNames).toHaveText(["Alfa di prova", "Zeta di prova"]);

  // On Home the favorite chip comes before the other one, though it is last alphabetically.
  await page.getByRole("link", { name: "Indietro" }).click();
  const chips = page
    .getByRole("group", { name: "Modalità e luoghi" })
    .getByRole("button")
    .filter({ hasText: /^(Casa|Alfa di prova|Zeta di prova)$/ });
  await expect(chips).toHaveText(["Casa", "Zeta di prova", "Alfa di prova"]);
});

// A 1×1 transparent PNG standing in for every map tile: the tests never reach the real tile server.
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const TILES = "https://tile.openstreetmap.org/**";

test.describe("map picker", () => {
  // The service worker would hide tile requests from page.route.
  test.use({ serviceWorkers: "block", geolocation: { latitude: 45.07, longitude: 7.68 }, permissions: ["geolocation"] });

  async function openNewPlace(page: Page, name: string) {
    await page.goto("/");
    await page.getByRole("link", { name: "Luoghi" }).click();
    await page.getByRole("button", { name: "Aggiungi luogo", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
    await sheet.getByLabel("Nome").fill(name);
    return sheet;
  }

  test("picking a point after panning fills the coordinates and saves a position", async ({ page }) => {
    await page.route(TILES, (route) => route.fulfill({ status: 200, contentType: "image/png", body: TILE }));
    const sheet = await openNewPlace(page, "Mercato di prova");
    await sheet.getByRole("button", { name: "Scegli sulla mappa", exact: true }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    await expect(map).toBeVisible();
    await expect(sheet.getByText("© OpenStreetMap contributors")).toBeVisible();
    await expect(map.locator("img").first()).toBeAttached();

    const box = (await map.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 + 40, { steps: 5 });
    await page.mouse.up();
    await sheet.getByRole("button", { name: "Usa questo punto", exact: true }).click();
    await expect(map).toBeHidden();

    const lat = await sheet.getByLabel("Latitudine").inputValue();
    const lon = await sheet.getByLabel("Longitudine").inputValue();
    expect(lat).toMatch(/^\d+\.\d{6}$/);
    expect(lon).toMatch(/^\d+\.\d{6}$/);
    // Dragging the map left and down moves the centre east and north of the device position.
    expect(Number(lon)).toBeGreaterThan(7.68);
    expect(Number(lat)).toBeGreaterThan(45.07);

    await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Mercato di prova" });
    await expect(row.getByText(/100 m/)).toBeVisible();
    await expect(row.getByText("Manuale")).toHaveCount(0);
  });

  test("Annulla closes the map and leaves the coordinates unchanged", async ({ page }) => {
    await page.route(TILES, (route) => route.fulfill({ status: 200, contentType: "image/png", body: TILE }));
    const sheet = await openNewPlace(page, "Edicola di prova");
    await sheet.getByLabel("Latitudine").fill("44.5");
    await sheet.getByLabel("Longitudine").fill("11.3");
    await sheet.getByRole("button", { name: "Scegli sulla mappa", exact: true }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    const box = (await map.boundingBox())!;
    await page.mouse.move(box.x + 50, box.y + 50);
    await page.mouse.down();
    await page.mouse.move(box.x + 150, box.y + 120, { steps: 5 });
    await page.mouse.up();
    await sheet.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(map).toBeHidden();
    await expect(sheet.getByLabel("Latitudine")).toHaveValue("44.5");
    await expect(sheet.getByLabel("Longitudine")).toHaveValue("11.3");
  });

  test("with a saved position the map opens centred on it", async ({ page }) => {
    await page.route(TILES, (route) => route.fulfill({ status: 200, contentType: "image/png", body: TILE }));
    const sheet = await openNewPlace(page, "Forno di prova");
    await sheet.getByLabel("Latitudine").fill("43.123456");
    await sheet.getByLabel("Longitudine").fill("10.654321");
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();

    await page.getByRole("button", { name: "Forno di prova", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Luogo Forno di prova" });
    await edit.getByRole("button", { name: "Scegli sulla mappa", exact: true }).click();
    await expect(edit.getByRole("application", { name: "Mappa" })).toBeVisible();
    await edit.getByRole("button", { name: "Usa questo punto", exact: true }).click();
    await expect(edit.getByLabel("Latitudine")).toHaveValue("43.123456");
    await expect(edit.getByLabel("Longitudine")).toHaveValue("10.654321");
  });

  test("a latitude beyond the map's reach opens at its edge and gives back the point shown", async ({ page }) => {
    await page.route(TILES, (route) => route.fulfill({ status: 200, contentType: "image/png", body: TILE }));
    const sheet = await openNewPlace(page, "Rifugio di prova");
    await sheet.getByLabel("Latitudine").fill("89");
    await sheet.getByLabel("Longitudine").fill("10");
    await sheet.getByRole("button", { name: "Scegli sulla mappa", exact: true }).click();
    await expect(sheet.getByRole("application", { name: "Mappa" })).toBeVisible();
    await sheet.getByRole("button", { name: "Usa questo punto", exact: true }).click();
    await expect(sheet.getByLabel("Latitudine")).toHaveValue("85.051129");
    await expect(sheet.getByLabel("Longitudine")).toHaveValue("10.000000");
  });

  test("a single late tile failure does not cover a drawn map", async ({ page }) => {
    let served = 0;
    await page.route(TILES, async (route) => {
      // Every tile loads except one, which fails after the others.
      if (served++ === 0) {
        await new Promise((r) => setTimeout(r, 300));
        return route.abort("internetdisconnected");
      }
      return route.fulfill({ status: 200, contentType: "image/png", body: TILE });
    });
    const sheet = await openNewPlace(page, "Panetteria di prova");
    await sheet.getByRole("button", { name: "Scegli sulla mappa", exact: true }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    await expect.poll(() => served).toBeGreaterThan(2);
    await page.waitForTimeout(600);
    await expect(map.getByText("Mappa non disponibile senza rete.")).toHaveCount(0);
  });

  test("without tiles the map says so and the place can still be saved by hand", async ({ page }) => {
    await page.route(TILES, (route) => route.abort("internetdisconnected"));
    const sheet = await openNewPlace(page, "Bottega di prova");
    await sheet.getByRole("button", { name: "Scegli sulla mappa", exact: true }).click();
    await expect(sheet.getByText("Mappa non disponibile senza rete.")).toBeVisible();
    await sheet.getByLabel("Latitudine").fill("42.5");
    await sheet.getByLabel("Longitudine").fill("12.5");
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Bottega di prova" });
    await expect(row.getByText(/100 m/)).toBeVisible();
  });

  test("Home and the place sheet request no map tiles while the map stays closed", async ({ page }) => {
    const tileRequests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).hostname === "tile.openstreetmap.org") tileRequests.push(r.url());
    });
    await page.route(TILES, (route) => route.abort());
    const sheet = await openNewPlace(page, "Chiosco di prova");
    await expect(sheet.getByRole("button", { name: "Scegli sulla mappa" })).toBeVisible();
    await sheet.getByRole("button", { name: "Chiudi" }).first().click();
    await page.getByRole("link", { name: "Indietro" }).click();
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    expect(tileRequests).toEqual([]);
  });
});

test("mobile viewport 390x844 pins places nav during Places scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("link", { name: "Luoghi" }).click();

  const nav = page.locator(".places-nav");
  await expect(nav).toBeVisible();

  for (let i = 0; i < 16; i++) {
    const letter = String.fromCharCode(65 + i);
    const name = `Negozio ${letter}`;
    await page.getByRole("button", { name: "Aggiungi luogo", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
    await sheet.getByLabel("Nome").fill(name);
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.locator(".place-card-name").getByText(name, { exact: true })).toBeVisible();
  }

  await page.evaluate(() => window.scrollTo(0, 400));
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeGreaterThan(0);

  const navBox = (await nav.boundingBox())!;
  expect(navBox.y).toBe(0);
  expect(navBox.width).toBe(390);

  const navBg = await nav.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(navBg).not.toBe("rgba(0, 0, 0, 0)");
  expect(navBg).not.toBe("transparent");

  const navCoversBehind = await page.evaluate(() => {
    const el = document.querySelector(".places-nav");
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(navCoversBehind).toBe(true);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const backLink = page.getByRole("link", { name: "Indietro" });
  await expect(backLink).toBeVisible();
  await backLink.click();
  await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
});
