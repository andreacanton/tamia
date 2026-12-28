import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitSynced } from "./helpers.ts";

async function addPlace(page: Page, name: string) {
  await page.getByRole("link", { name: "Luoghi" }).click();
  await page.getByRole("button", { name: "Aggiungi luogo" }).click();
  const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
  await sheet.getByLabel("Nome").fill(name);
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("button", { name })).toBeVisible();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
}

/** Adds a place to the open item sheet's Luoghi tab, with a shelf price when `amount` is given. */
async function addItemPlace(sheet: Locator, place: string, amount?: string, quantity?: string, unit?: string) {
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const add = sheet.getByRole("group", { name: "Collega un luogo" });
  await add.locator('select[name="new-place"]').selectOption({ label: place });
  if (amount) await add.getByLabel("Scaffale (€)").fill(amount);
  if (quantity) await add.getByLabel(/^(Quantità|Pezzi)$/).fill(quantity);
  if (unit) await add.locator('select[name="new-unit"]').selectOption(unit);
  await add.getByRole("button", { name: "Collega", exact: true }).click();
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
  await sheet.getByRole("button", { name: "Al kg" }).click();
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();

  await needed.getByRole("button", { name: "Pasta di prova", exact: true }).click();
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await expect(sheet.getByText(EMPTY)).toBeVisible();

  // A kg item offers only weight units, defaulting to kg.
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const add = sheet.getByRole("group", { name: "Collega un luogo" });
  await expect(add.locator('select[name="new-unit"] option')).toHaveText(["g", "kg"]);
  await expect(add.locator('select[name="new-unit"]')).toHaveValue("kg");
  await add.locator('select[name="new-place"]').selectOption({ label: "Store A di prova" });
  await add.getByLabel("Scaffale (€)").fill("1,20");
  await add.getByLabel("Quantità").fill("500");
  await add.locator('select[name="new-unit"]').selectOption("g");
  await expect(page.getByTestId("price-preview")).toHaveText("2,40 €/kg");
  await add.getByRole("button", { name: "Collega", exact: true }).click();
  await expect(row(sheet, "Store A di prova")).toContainText("2,40 €/kg");
  await expect(star(sheet, "Store A di prova")).toHaveAttribute("aria-pressed", "true");
  await expect(row(sheet, "Store A di prova")).toContainText("Preferito · aggiornato oggi");

  await addItemPlace(sheet, "Store B di prova", "2,10");
  await expect(row(sheet, "Store B di prova")).toContainText("2,10 €/kg");
  await expect(star(sheet, "Store B di prova")).toHaveAttribute("aria-pressed", "false");
  // Places already linked are not offered again.
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  await expect(sheet.locator('select[name="new-place"] option', { hasText: /^Store (A|B) di prova$/ })).toHaveCount(0);
  await sheet.getByRole("group", { name: "Collega un luogo" }).getByRole("button", { name: "Annulla" }).click();

  // Tapping a row opens its editor under it, empty; a new price replaces the old one and closes it.
  await sheet.getByRole("button", { name: /^Modifica Store A di prova/ }).click();
  const editA = sheet.getByRole("group", { name: "Prezzo Store A di prova" });
  await expect(editA.getByLabel("Scaffale (€)")).toHaveValue("");
  await expect(editA.getByLabel("Quantità")).toHaveValue("1");
  await editA.getByLabel("Scaffale (€)").fill("2,50");
  await editA.getByRole("button", { name: "Usa questo prezzo" }).click();
  await expect(editA).toBeHidden();
  await expect(row(sheet, "Store A di prova")).toContainText("2,50 €/kg");
  await expect(sheet.getByText("2,40 €/kg")).toBeHidden();

  // One editor at a time; tapping the open row again closes it.
  await sheet.getByRole("button", { name: /^Modifica Store B di prova/ }).click();
  await sheet.getByRole("button", { name: /^Modifica Store A di prova/ }).click();
  await expect(sheet.getByRole("group", { name: "Prezzo Store B di prova" })).toBeHidden();
  await sheet.getByRole("button", { name: /^Modifica Store A di prova/ }).click();
  await expect(sheet.getByRole("group", { name: /^Prezzo Store/ })).toHaveCount(0);

  // An open editor with no amount has nothing to use.
  await sheet.getByRole("button", { name: /^Modifica Store B di prova/ }).click();
  await expect(sheet.getByRole("group", { name: "Prezzo Store B di prova" }).getByRole("button", { name: "Usa questo prezzo" })).toBeDisabled();
  await expect(row(sheet, "Store B di prova")).toContainText("2,10 €/kg");

  // Tapping the lit star does nothing; another star moves the preferred place in the draft.
  await star(sheet, "Store A di prova").click();
  await expect(star(sheet, "Store A di prova")).toHaveAttribute("aria-pressed", "true");
  await star(sheet, "Store B di prova").click();
  await expect(star(sheet, "Store B di prova")).toHaveAttribute("aria-pressed", "true");
  await expect(star(sheet, "Store A di prova")).toHaveAttribute("aria-pressed", "false");
  // Nothing is written before Salva: the row behind the sheet has no place yet.
  const pasta = needed.getByRole("listitem").filter({ hasText: "Pasta di prova" });
  await expect(pasta).not.toContainText("Store");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(pasta).toContainText("Store B di prova");
  await expect(pasta).toContainText("2,10 €/kg");
});

test("one item keeps the prices of two brands at the same place", async ({ page }) => {
  await page.goto("/");
  await addPlace(page, "Store M di prova");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill("Cracker di prova");
  await quickAdd.press("Enter");
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Cracker di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Cracker di prova/ });
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await addItemPlace(sheet, "Store M di prova", "3,10");

  // The price with no brand stays until it is removed; each brand adds its own.
  const editor = sheet.getByRole("group", { name: "Prezzo Store M di prova" });
  for (const [brand, amount] of [["Marca Uno", "2,80"], ["Marca Due", "2,40"]] as const) {
    // With no brand yet the button is inside the open place; after that it is always there.
    if (brand === "Marca Uno") await sheet.getByRole("button", { name: /^Modifica Store M di prova/ }).click();
    await sheet.getByRole("button", { name: "Aggiungi un prezzo Store M di prova" }).click();
    const adding = sheet.getByRole("group", { name: "Nuovo prezzo Store M di prova" });
    await expect(adding.getByLabel("Marca", { exact: true })).toBeFocused();
    await adding.getByLabel("Scaffale (€)").fill(amount);
    await adding.getByRole("button", { name: "Aggiungi prezzo" }).click();
    await expect(adding.getByRole("alert")).toHaveText("Scrivi la marca: c'è già un prezzo senza marca.");
    await adding.getByLabel("Marca", { exact: true }).fill(brand);
    await adding.getByRole("button", { name: "Aggiungi prezzo" }).click();
    await expect(adding).toBeHidden();
  }
  await sheet.getByRole("button", { name: /^Modifica Store M di prova/ }).click();
  await expect(editor.getByLabel("Marca", { exact: true })).toHaveValue("Marca Due");
  await sheet.getByRole("button", { name: "Togli il prezzo Senza marca" }).click();
  const brands = sheet.getByRole("group", { name: "Marche Store M di prova" });
  await expect(brands.getByRole("button", { name: /^Aggiorna/ })).toHaveText([/Marca Due.*2,40/, /Marca Uno.*2,80/]);
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();

  const crackers = needed.getByRole("listitem").filter({ hasText: "Cracker di prova" });
  await expect(crackers).toHaveCount(1);
  await expect(crackers).toContainText("Marca Due");
  await expect(crackers).toContainText("2,40 €/pz");

  // In the store both brands are on the row, and the quick price updates one of them.
  await page.getByRole("button", { name: /Store M di prova/ }).first().click();
  await expect(crackers).toContainText("Marca Due 2,40 € · Marca Uno 2,80 €");
  await crackers.locator("button.store-price-btn").click();
  const quick = page.getByRole("dialog", { name: "Prezzo rapido Cracker di prova" });
  await expect(quick.getByLabel("Marca", { exact: true })).toHaveValue("Marca Due");
  await quick.getByRole("button", { name: "Marca Uno" }).click();
  await quick.getByLabel("Prezzo (€)").fill("2,20");
  await quick.getByRole("button", { name: "Salva prezzo" }).click();
  await expect(crackers).toContainText("Marca Uno 2,20 € · Marca Due 2,40 €");
  await crackers.locator("button.store-price-btn").click();
  await quick.getByRole("button", { name: "+ Nuova marca" }).click();
  await expect(quick.getByLabel("Marca", { exact: true })).toBeFocused();
  await quick.getByLabel("Marca", { exact: true }).fill("Marca Tre");
  await quick.getByLabel("Prezzo (€)").fill("2,00");
  await quick.getByRole("button", { name: "Salva prezzo" }).click();
  await expect(crackers).toContainText("Marca Tre 2,00 € · Marca Uno 2,20 € · Marca Due 2,40 €");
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
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const add = sheet.getByRole("group", { name: "Collega un luogo" });
  await expect(add.locator('select[name="new-unit"]')).toBeDisabled();
  await add.locator('select[name="new-place"]').selectOption({ label: "Store P di prova" });
  await add.getByLabel("Scaffale (€)").fill("3,00");
  await add.getByLabel("Pezzi").fill("6");
  await expect(page.getByTestId("price-preview")).toHaveText("0,50 €/pz");
  await add.getByRole("button", { name: "Collega", exact: true }).click();
  await expect(row(sheet, "Store P di prova")).toContainText("0,50 €/pz");
});

test("item sheet places tab: availability only, and Scollega handing the star over", async ({ page }) => {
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

  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const add = sheet.getByRole("group", { name: "Collega un luogo" });
  await add.locator('select[name="new-place"]').selectOption({ label: "Store O di prova" });
  await add.getByLabel("Scaffale (€)").fill("2,00");
  await add.getByRole("button", { name: "Collega", exact: true }).click();
  await expect(row(sheet, "Store O di prova")).toContainText("2,00 €/pz");
  await expect(star(sheet, "Store O di prova")).toHaveAttribute("aria-pressed", "true");

  // A place added with no price is linked as available.
  await addItemPlace(sheet, "Store D di prova");
  await expect(row(sheet, "Store D di prova")).toContainText(/nessun prezzo/i);

  // Scollega, in the open row, unlinks the place; the star moves to the place still linked.
  await sheet.getByRole("button", { name: /^Modifica Store O di prova/ }).click();
  await sheet.getByRole("group", { name: "Prezzo Store O di prova" }).getByRole("button", { name: "Scollega" }).click();
  await expect(row(sheet, "Store O di prova")).toHaveCount(0);
  await expect(star(sheet, "Store D di prova")).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: /^Modifica Store D di prova/ }).click();
  await sheet.getByRole("group", { name: "Prezzo Store D di prova" }).getByRole("button", { name: "Scollega" }).click();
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
  await sheet.getByRole("button", { name: "Al litro" }).click();
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();

  await needed.getByRole("button", { name: "Latte di prova", exact: true }).click();
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await expect(sheet.getByText(EMPTY)).toBeVisible();
  await addItemPlace(sheet, "Store C di prova", "1,50", "1", "l");
  await expect(sheet.getByText("1,50 €/l")).toBeVisible();
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await needed.getByRole("button", { name: "Latte di prova", exact: true }).click();

  await sheet.getByRole("button", { name: "Al kg" }).click();
  // Cancelling the confirmation keeps everything.
  page.once("dialog", (d) => d.dismiss());
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Al kg" })).toHaveAttribute("aria-pressed", "true");

  page.once("dialog", (d) => {
    expect(d.message()).toBe("I prezzi salvati per questo articolo verranno rimossi");
    return d.accept();
  });
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await needed.getByRole("button", { name: "Latte di prova", exact: true }).click();
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  // The prices are gone; the preferred place stays.
  await expect(sheet.getByText("1,50 €/l")).toBeHidden();
  await expect(row(sheet, "Store C di prova")).toContainText(/nessun prezzo/i);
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
  await page.getByRole("button", { name: "Zeta di prova" }).click();
  const sheet = page.getByRole("dialog", { name: "Luogo Zeta di prova" });
  const sheetStar = sheet.getByRole("button", { name: "Rimuovi dai preferiti" });
  await expect(sheetStar).toHaveAttribute("aria-pressed", "true");
  await sheetStar.click();
  await expect(sheet.getByRole("button", { name: "Segna come preferito" })).toHaveAttribute("aria-pressed", "false");
  await sheet.getByRole("button", { name: "Segna come preferito" }).click();
  await expect(sheet.getByRole("button", { name: "Rimuovi dai preferiti" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Chiudi", exact: true }).first().click();

  await expect(zetaRow.getByRole("button", { name: "Rimuovi dai preferiti" })).toHaveAttribute("aria-pressed", "true");
  await expect(placeNames).toHaveText(["Alfa di prova", "Zeta di prova"]);

  // On Home the favorite chip comes before the other one, though it is last alphabetically.
  await page.getByRole("link", { name: "Torna a Casa" }).click();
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

test.describe("place editor map", () => {
  // The service worker would hide tile requests from page.route.
  test.use({ serviceWorkers: "block", geolocation: { latitude: 45.07, longitude: 7.68 }, permissions: ["geolocation"] });

  const serveTiles = (page: Page) => page.route(TILES, (route) => route.fulfill({ status: 200, contentType: "image/png", body: TILE }));

  /** Counts the calls to the device position, so a test can tell when the editor asks for it. */
  async function countGeolocation(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { __geo: number };
      w.__geo = 0;
      const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = (...args) => {
        // Only the editor's requests count: the app also reads the position itself, to detect a place.
        if (document.querySelector('[role="dialog"]')) w.__geo++;
        return original(...args);
      };
    });
    return () => page.evaluate(() => (window as unknown as { __geo: number }).__geo);
  }

  async function openNewPlace(page: Page, name: string) {
    await page.goto("/");
    await page.getByRole("link", { name: "Luoghi" }).click();
    await page.getByRole("button", { name: "Aggiungi luogo" }).click();
    const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
    await sheet.getByLabel("Nome").fill(name);
    return sheet;
  }

  async function dragMap(page: Page, map: Locator, dx: number, dy: number) {
    // The sheet body scrolls: on a short viewport the map can start below the fold.
    await map.scrollIntoViewIfNeeded();
    const box = (await map.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 5 });
    await page.mouse.up();
  }

  /** Seeds a place through the API: the editor itself can only write the four radius steps. */
  async function seedPlace(page: Page, name: string, radius: number, position: { lat: number; lon: number } | null) {
    const id = crypto.randomUUID();
    const at = Date.now();
    const field = (f: string, value: unknown) => ({ id: crypto.randomUUID(), entity: "place", entityId: id, field: f, value, at, clientId: "e2e-seed" });
    const res = await page.request.post("/api/events", {
      data: { events: [field("name", name), field("position", position), field("radius", radius), field("favorite", false)] },
    });
    expect(res.ok()).toBe(true);
  }

  test("the editor opens with the map closed and asks for no tiles and no position", async ({ page }) => {
    const tileRequests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).hostname === "tile.openstreetmap.org") tileRequests.push(r.url());
    });
    await serveTiles(page);
    const geo = await countGeolocation(page);
    const sheet = await openNewPlace(page, "Mercato di prova");
    await expect(sheet.getByRole("button", { name: "Mostra mappa" })).toBeVisible();
    await expect(sheet.getByRole("application", { name: "Mappa" })).toHaveCount(0);
    await expect(sheet.getByText("Non impostata")).toBeVisible();
    await expect(sheet.getByLabel("Latitudine")).toHaveCount(0);
    await expect(sheet.getByLabel("Longitudine")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Rimuovi posizione" })).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(tileRequests).toEqual([]);
    expect(await geo()).toBe(0);
  });

  test("Mostra mappa opens the map centred on the device without setting a position; Nascondi mappa closes it", async ({ page }) => {
    await serveTiles(page);
    const geo = await countGeolocation(page);
    const sheet = await openNewPlace(page, "Sartoria di prova");
    await sheet.getByRole("button", { name: "Mostra mappa" }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    await expect(map).toBeVisible();
    await expect(sheet.getByText("© OpenStreetMap contributors")).toBeVisible();
    await expect(map.locator("img").first()).toBeAttached();
    await expect(map.getByText("Raggio 100 m")).toBeVisible();
    expect(await geo()).toBe(1);
    await expect(sheet.getByText("Non impostata")).toBeVisible();

    await sheet.getByRole("button", { name: "Nascondi mappa" }).click();
    await expect(map).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Mostra mappa" })).toBeVisible();
    // Opening and closing the map alone sets nothing: the place saves with no position.
    await sheet.getByRole("button", { name: "Salva" }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Sartoria di prova" });
    await expect(row).toBeVisible();
    await expect(row.getByText(/GPS/)).toHaveCount(0);
    await expect(row.getByText("Manuale")).toHaveCount(0);
  });

  test("moving the map sets the position, saved with Salva", async ({ page }) => {
    await serveTiles(page);
    const sheet = await openNewPlace(page, "Edicola di prova");
    await sheet.getByRole("button", { name: "Mostra mappa" }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    await expect(map.locator("img").first()).toBeAttached();
    await dragMap(page, map, -80, 40);
    await expect(sheet.getByText("Impostata · GPS attivo")).toBeVisible();
    await sheet.getByRole("button", { name: "Salva" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Edicola di prova" }).getByText("GPS · 100 m")).toBeVisible();
  });

  test("Usa la mia posizione sets the position and opens the map on it", async ({ page }) => {
    await serveTiles(page);
    const geo = await countGeolocation(page);
    const sheet = await openNewPlace(page, "Forno di prova");
    expect(await geo()).toBe(0);
    await sheet.getByRole("button", { name: "Usa la mia posizione" }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    await expect(map).toBeVisible();
    await expect(sheet.getByText("Impostata · GPS attivo")).toBeVisible();
    expect(await geo()).toBe(1);
    // Tile of the device position at zoom 17.
    await expect(map.locator('img[src*="/17/"]').first()).toBeAttached();
  });

  test("Rimuovi posizione clears the draft, and nothing is saved before Salva", async ({ page }) => {
    await serveTiles(page);
    await seedPlace(page, "Panetteria di prova", 100, { lat: 44.2, lon: 11.1 });
    await page.goto("/");
    await page.getByRole("link", { name: "Luoghi" }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Panetteria di prova" });
    await expect(row.getByText("GPS · 100 m")).toBeVisible();

    await page.getByRole("button", { name: /Panetteria di prova/ }).click();
    const edit = page.getByRole("dialog", { name: "Luogo Panetteria di prova" });
    await expect(edit.getByText("Impostata · GPS attivo")).toBeVisible();
    await edit.getByRole("button", { name: "Rimuovi posizione" }).click();
    await expect(edit.getByText("Non impostata")).toBeVisible();
    await expect(edit.getByRole("button", { name: "Rimuovi posizione" })).toHaveCount(0);
    await edit.getByRole("button", { name: "Chiudi" }).click();
    await expect(row.getByText("GPS · 100 m")).toBeVisible();

    await page.getByRole("button", { name: /Panetteria di prova/ }).click();
    await edit.getByRole("button", { name: "Rimuovi posizione" }).click();
    await edit.getByRole("button", { name: "Salva" }).click();
    await expect(edit).toBeHidden();
    await expect(row.getByText(/GPS/)).toHaveCount(0);
  });

  test("with a saved position, opening and closing the map leaves it as it was", async ({ page }) => {
    await serveTiles(page);
    const geo = await countGeolocation(page);
    await seedPlace(page, "Drogheria di prova", 150, { lat: 43.123456, lon: 10.654321 });
    await page.goto("/");
    await page.getByRole("link", { name: "Luoghi" }).click();
    await page.getByRole("button", { name: /Drogheria di prova/ }).click();
    const edit = page.getByRole("dialog", { name: "Luogo Drogheria di prova" });
    await expect(edit.getByRole("application", { name: "Mappa" })).toHaveCount(0);
    await edit.getByRole("button", { name: "Mostra mappa" }).click();
    await expect(edit.getByRole("application", { name: "Mappa" })).toBeVisible();
    await edit.getByRole("button", { name: "Nascondi mappa" }).click();
    await edit.getByRole("button", { name: "Salva" }).click();
    await expect(edit).toBeHidden();
    // A place with a position does not ask the device for one.
    expect(await geo()).toBe(0);
    const res = await page.request.get("/api/events?after=0");
    const events = (await res.json()).events as { field: string; value: unknown; entityId: string }[];
    const positions = events.filter((e) => e.field === "position" && JSON.stringify(e.value) === JSON.stringify({ lat: 43.123456, lon: 10.654321 }));
    expect(positions.length).toBeGreaterThan(0);
  });

  test("the radius slider has four steps and the map label follows it", async ({ page }) => {
    await serveTiles(page);
    const sheet = await openNewPlace(page, "Cartoleria di prova");
    await sheet.getByRole("button", { name: "Mostra mappa" }).click();
    const slider = sheet.getByLabel("Raggio di rilevamento");
    await expect(slider).toHaveValue("100");
    await slider.fill("150");
    await expect(sheet.getByText("Raggio 150 m")).toBeVisible();
    await expect(sheet.locator("output")).toHaveText("150 m");
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("200");
    await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveValue("200");
    await sheet.getByRole("button", { name: "Usa la mia posizione" }).click();
    await expect(sheet.getByText("Impostata · GPS attivo")).toBeVisible();
    await sheet.getByRole("button", { name: "Salva" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Cartoleria di prova" }).getByText("GPS · 200 m")).toBeVisible();
  });

  test("a radius outside the steps is moved to the nearest step when the app loads", async ({ page }) => {
    await serveTiles(page);
    await seedPlace(page, "Ipermercato di prova", 300, { lat: 44.2, lon: 11.1 });
    await seedPlace(page, "Emporio di prova", 100, null);

    await page.goto("/");
    await page.getByRole("link", { name: "Luoghi" }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Ipermercato di prova" });
    await expect(row.getByText("GPS · 200 m")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Emporio di prova" })).toBeVisible();
    // The change is written to the server as a normal edit, with no undo toast.
    await expect(page.getByRole("button", { name: "Annulla" })).toHaveCount(0);
    await expect
      .poll(async () => {
        const res = await page.request.get("/api/events?after=0");
        const events = (await res.json()).events as { field: string; value: unknown }[];
        return events.some((e) => e.field === "radius" && e.value === 200);
      })
      .toBe(true);

    await page.getByRole("button", { name: /Ipermercato di prova/ }).click();
    const edit = page.getByRole("dialog", { name: "Luogo Ipermercato di prova" });
    await expect(edit.getByLabel("Raggio di rilevamento")).toHaveValue("200");
  });

  test("without tiles the open map says so and the place can still be saved", async ({ page }) => {
    await page.route(TILES, (route) => route.abort("internetdisconnected"));
    const sheet = await openNewPlace(page, "Bottega di prova");
    await sheet.getByRole("button", { name: "Mostra mappa" }).click();
    await expect(sheet.getByText("Mappa non disponibile senza rete.")).toBeVisible();
    await sheet.getByRole("button", { name: "Salva" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Bottega di prova" })).toBeVisible();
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
    const sheet = await openNewPlace(page, "Macelleria di prova");
    await sheet.getByRole("button", { name: "Mostra mappa" }).click();
    const map = sheet.getByRole("application", { name: "Mappa" });
    await expect.poll(() => served).toBeGreaterThan(2);
    await page.waitForTimeout(600);
    await expect(map.getByText("Mappa non disponibile senza rete.")).toHaveCount(0);
  });

  test("tiles are requested only while the map is open", async ({ page }) => {
    const tileRequests: string[] = [];
    page.on("request", (r) => {
      if (new URL(r.url()).hostname === "tile.openstreetmap.org") tileRequests.push(r.url());
    });
    await serveTiles(page);
    await page.goto("/");
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await page.getByRole("link", { name: "Luoghi" }).click();
    await expect(page.getByRole("button", { name: "Aggiungi luogo" })).toBeVisible();
    await page.getByRole("button", { name: "Aggiungi luogo" }).click();
    const editor = page.getByRole("dialog", { name: "Nuovo luogo" });
    await page.waitForTimeout(300);
    expect(tileRequests).toEqual([]);
    await editor.getByRole("button", { name: "Mostra mappa" }).click();
    await expect.poll(() => tileRequests.length).toBeGreaterThan(0);
    await editor.getByRole("button", { name: "Nascondi mappa" }).click();
    // Once the map is hidden no more tiles are requested.
    await page.waitForTimeout(300);
    const afterClose = tileRequests.length;
    await page.waitForTimeout(500);
    expect(tileRequests.length).toBe(afterClose);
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
    await page.getByRole("button", { name: "Aggiungi luogo" }).click();
    const sheet = page.getByRole("dialog", { name: "Nuovo luogo" });
    await sheet.getByLabel("Nome").fill(name);
    await sheet.getByRole("button", { name: "Salva" }).click();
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

  const backLink = page.getByRole("link", { name: "Torna a Casa" });
  await expect(backLink).toBeVisible();
  await backLink.click();
  await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
});

test("Elimina removes a place after a second tap, keeps its items and can be undone", async ({ page, browser }) => {
  await page.goto("/");
  await addPlace(page, "Bottega da eliminare");
  const field = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await field.fill("Aceto di bottega");
  await field.press("Enter");
  const item = page.getByRole("button", { name: "Aceto di bottega", exact: true });
  await item.click();
  const itemSheet = page.getByRole("dialog", { name: "Articolo Aceto di bottega" });
  await itemSheet.getByRole("tab", { name: /Luoghi/ }).click();
  await addItemPlace(itemSheet, "Bottega da eliminare", "2,50");
  await itemSheet.getByRole("button", { name: "Salva" }).click();
  const chip = (p: Page) => p.getByRole("group", { name: "Modalità e luoghi" }).getByRole("button", { name: "Bottega da eliminare" });
  await waitSynced(page);

  // Another phone is in the Store mode of the place.
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await chip(other).click();
  await expect(chip(other)).toHaveAttribute("aria-pressed", "true");

  const remove = async () => {
    await page.getByRole("link", { name: "Luoghi" }).click();
    await page.getByRole("button", { name: /Bottega da eliminare/ }).click();
    const sheet = page.getByRole("dialog", { name: "Luogo Bottega da eliminare" });
    await sheet.getByRole("button", { name: "Elimina", exact: true }).click();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Confermi?" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("button", { name: /^Bottega da eliminare/ })).toHaveCount(0);
  };
  await remove();
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Eliminato: Bottega da eliminare");
  await toast.getByRole("button", { name: "Annulla" }).click();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(chip(page)).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Aceto di bottega" })).toContainText("2,50 €");

  await remove();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(chip(page)).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Aceto di bottega" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Aceto di bottega" })).not.toContainText("2,50 €");
  // The other phone goes back to Home by itself.
  await expect(chip(other)).toHaveCount(0);
  await expect(other.getByRole("button", { name: "Casa", exact: true })).toHaveAttribute("aria-pressed", "true");
  await other.context().close();
});
