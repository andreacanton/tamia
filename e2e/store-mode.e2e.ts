import { expect, test, type Page } from "@playwright/test";
import { reloadSynced } from "./helpers.ts";

const PLACE = { lat: 45.0, lon: 9.0 };

/** Adds a place with a position through the API: the editor sets one only from the map or the device. */
async function addPlace(page: Page, name: string, lat: number, lon: number) {
  const id = crypto.randomUUID();
  const at = Date.now();
  const field = (f: string, value: unknown) => ({ id: crypto.randomUUID(), entity: "place", entityId: id, field: f, value, at, clientId: "e2e-seed" });
  const res = await page.request.post("/api/events", {
    data: { events: [field("name", name), field("position", { lat, lon }), field("radius", 150), field("favorite", false)] },
  });
  expect(res.ok()).toBe(true);
  await page.getByRole("link", { name: "Luoghi" }).click();
  await expect(page.getByRole("button", { name })).toBeVisible();
  await page.getByRole("link", { name: "Torna a Casa" }).click();
}

async function addItem(page: Page, text: string) {
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(text);
  await quickAdd.press("Enter");
}

/** The undo toast: the GPS toast is a status too, and comes back after a reload. */
const undoToast = (page: Page) => page.getByRole("status").filter({ hasNotText: "attivata dal GPS" });

const modeChips = (page: Page) => page.getByRole("group", { name: "Modalità e luoghi" });

test("a place added without price shows as such and puts the item in that store's list", async ({ page }) => {
  await page.goto("/");
  await modeChips(page).getByRole("button", { name: "Casa" }).click();
  await addPlace(page, "Store Z di prova", 46.0, 10.0);
  await addItem(page, "Sale di prova");
  await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Sale di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Sale di prova/ });
  await sheet.getByRole("tab", { name: /Luoghi/ }).click();
  await sheet.getByRole("button", { name: "Collega un luogo" }).click();
  const form = sheet.getByRole("group", { name: "Collega un luogo" });
  await form.locator('select[name="new-place"]').selectOption({ label: "Store Z di prova" });
  await form.getByRole("button", { name: "Collega", exact: true }).click();
  await expect(sheet.getByRole("listitem").filter({ hasText: "Store Z di prova" })).toContainText(/nessun prezzo/i);
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();

  await modeChips(page).getByRole("button", { name: "Store Z di prova" }).click();
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await expect(needed.getByRole("listitem").filter({ hasText: "Sale di prova" })).toContainText("+ prezzo");
});

test("quick price sheet shows threshold hint, live normalized preview, and validation error", async ({ page }) => {
  await page.goto("/");
  await modeChips(page).getByRole("button", { name: "Casa" }).click();
  await addPlace(page, "Store Q di prova", 46.5, 10.5);
  await addItem(page, "Riso di prova");
  await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Riso di prova", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /Articolo Riso di prova/ });
  await sheet.getByRole("button", { name: "Al kg" }).click();
  await sheet.getByLabel("Soglia della watchlist").fill("5,50");
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();

  await modeChips(page).getByRole("button", { name: "Store Q di prova" }).click();
  const needed = page.getByRole("region", { name: /Da comprare/ });
  await needed.getByRole("button", { name: "Prezzo mancante Riso di prova" }).click();

  const quickPrice = page.getByRole("dialog", { name: "Prezzo rapido Riso di prova" });
  const preview = quickPrice.getByTestId("quick-price-preview");
  const save = quickPrice.getByRole("button", { name: "Salva prezzo" });

  await expect(quickPrice).toContainText("Soglia: max 5,50 €/kg");
  await expect(preview).toHaveText("--");
  await expect(save).toBeDisabled();

  await quickPrice.getByLabel("Prezzo (€)").fill("abc");
  await expect(quickPrice.getByRole("alert")).toBeVisible();
  await expect(preview).toHaveText("--");
  await expect(save).toBeDisabled();

  await quickPrice.getByLabel("Prezzo (€)").fill("2,45");
  await quickPrice.getByLabel("Quantità").fill("500");
  await quickPrice.locator('select[name="qp-unit"]').selectOption("g");
  await expect(preview).toHaveText("4,90 €/kg");
  await expect(quickPrice.getByRole("alert")).toHaveCount(0);
  await expect(save).toBeEnabled();

  await save.click();
  await expect(quickPrice).toBeHidden();
  await expect(needed.getByRole("listitem").filter({ hasText: "Riso di prova" })).toContainText("4,90 €/kg");
});

test.describe("inside the radius", () => {
  test.use({ geolocation: { latitude: PLACE.lat, longitude: PLACE.lon }, permissions: ["geolocation"] });

  test("opens Store mode; drag and arrow-key reorder with undo and reload; watchlist, missing price and reminders", async ({ page }) => {
    await page.goto("/");
    await modeChips(page).getByRole("button", { name: "Casa" }).click();
    await addPlace(page, "Store G di prova", PLACE.lat, PLACE.lon);
    await addPlace(page, "Store H di prova", 46.0, 10.0);

    for (const name of ["Arance di prova", "Burro di prova", "Cipolle di prova"]) await addItem(page, name);

    // A watchlist item priced below its threshold (a reference only: no highlight, no reordering), one with no price, and reminders for two places.
    await addItem(page, "Olio di prova");
    await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Olio di prova", exact: true }).click();
    let sheet = page.getByRole("dialog", { name: /Articolo Olio di prova/ });
    await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Watchlist" }).click();
    await sheet.getByRole("button", { name: "Al litro" }).click();
    await sheet.getByLabel("Soglia della watchlist").fill("8,00");
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Olio di prova", exact: true }).click();
    await sheet.getByRole("tab", { name: /Luoghi/ }).click();
    await sheet.getByRole("button", { name: "Collega un luogo" }).click();
    const form = sheet.getByRole("group", { name: "Collega un luogo" });
    await form.locator('select[name="new-place"]').selectOption({ label: "Store G di prova" });
    await form.getByLabel("Scaffale (€)").fill("7,00");
    await form.getByRole("button", { name: "Collega", exact: true }).click();
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();

    await addItem(page, "Aceto di prova");
    await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name: "Aceto di prova", exact: true }).click();
    sheet = page.getByRole("dialog", { name: /Articolo Aceto di prova/ });
    await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Watchlist" }).click();
    await sheet.getByRole("button", { name: "Salva", exact: true }).click();

    for (const [name, place] of [["Ricordo G di prova", "Store G di prova"], ["Ricordo H di prova", "Store H di prova"]] as [string, string][]) {
      await addItem(page, name);
      await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name, exact: true }).click();
      sheet = page.getByRole("dialog", { name: new RegExp(`Articolo ${name}`) });
      await sheet.getByRole("group", { name: "Stato" }).getByRole("button", { name: "Memo", exact: true }).click();
      await sheet.getByRole("tab", { name: /Luoghi/ }).click();
      await sheet.getByRole("button", { name: "Collega un luogo" }).click();
      const add = sheet.getByRole("group", { name: "Collega un luogo" });
      await add.locator('select[name="new-place"]').selectOption({ label: place });
      await add.getByRole("button", { name: "Collega", exact: true }).click();
      await sheet.getByRole("button", { name: "Salva", exact: true }).click();
    }

    // Detection happens on open.
    await reloadSynced(page);
    await expect(modeChips(page).getByRole("button", { name: "Store G di prova" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("region", { name: /Da comprare/ })).toBeVisible();
    // The GPS switched on its own: the header is blue, the place chip carries the GPS dot, and the toast says so.
    await expect(page.locator(".app-header")).toHaveClass(/is-store/);
    await expect(modeChips(page).getByRole("button", { name: "Store G di prova" }).locator(".mode-chip-gps")).toBeVisible();
    const gpsToast = page.getByTestId("gps-switch-toast");
    await expect(gpsToast).toContainText("Sei al Store G di prova: Modalità Negozio attivata dal GPS");
    await gpsToast.getByRole("button", { name: "Annulla" }).click();
    await expect(modeChips(page).getByRole("button", { name: "Casa" })).toHaveAttribute("aria-pressed", "true");
    await expect(gpsToast).toBeHidden();
    await expect(page.locator(".app-header")).not.toHaveClass(/is-store/);
    await modeChips(page).getByRole("button", { name: "Store G di prova" }).click();

    const watch = page.getByRole("region", { name: /Da tenere d'occhio/ });
    await expect(watch.getByRole("listitem").filter({ hasText: "Olio di prova" })).toContainText("max 8,00 €");
    await expect(watch).not.toContainText("Sotto soglia");
    await expect(watch.locator("li .item-main").filter({ hasText: /^(Aceto|Olio) di prova$/ })).toHaveText(["Aceto di prova", "Olio di prova"]);
    await expect(watch.getByRole("listitem").filter({ hasText: "Aceto di prova" })).toContainText("+ prezzo");
    const reminders = page.getByRole("region", { name: /Memo/ });
    await expect(reminders.getByText("Ricordo G di prova")).toBeVisible();
    await expect(reminders.getByText("Ricordo H di prova")).toBeHidden();

    // Missing price opens the quick price micro-sheet for this place.
    await watch.getByRole("button", { name: "Prezzo mancante Aceto di prova" }).click();
    const quickPrice = page.getByRole("dialog", { name: "Prezzo rapido Aceto di prova" });
    await expect(quickPrice).toContainText("Store G di prova");
    await expect(quickPrice.getByLabel("Prezzo (€)")).toHaveValue("");
    await quickPrice.getByRole("button", { name: "Chiudi" }).click();

    // Reorder: drag Cipolle above Arance; the toast undoes exactly that move, and a drag survives a reload.
    const needed = page.getByRole("region", { name: /Da comprare/ });
    const names = async () => (await needed.locator("li .item-main").allTextContents()).filter((n) => ["Arance", "Burro", "Cipolle"].some((p) => n.startsWith(p)));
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
    await expect(undoToast(page)).toContainText("Spostato: Cipolle di prova");
    await undoToast(page).getByRole("button", { name: "Annulla" }).click();
    await expect.poll(names).toEqual(["Arance di prova", "Burro di prova", "Cipolle di prova"]);
    await dragAbove("Cipolle di prova", "Arance di prova");
    await expect.poll(names).toEqual(["Cipolle di prova", "Arance di prova", "Burro di prova"]);
    await reloadSynced(page);
    await expect(modeChips(page).getByRole("button", { name: "Store G di prova" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(names).toEqual(["Cipolle di prova", "Arance di prova", "Burro di prova"]);

    // ArrowDown on the focused handle of the first row moves it to second place.
    const allNames = () => needed.locator("li .item-main").allTextContents();
    const before = await allNames();
    await needed.getByRole("button", { name: `Trascina ${before[0]}` }).focus();
    await page.keyboard.press("ArrowDown");
    await expect.poll(allNames).toEqual([before[1], before[0], ...before.slice(2)]);
    await expect(needed.getByRole("button", { name: `Trascina ${before[0]}` })).toBeFocused();
    const order = await names();

    // Watchlist items and reminders go into the cart too, with no toast, also after a reload.
    const cart = needed.locator("details.cart-box");
    await watch.getByRole("checkbox", { name: "Spunta Olio di prova" }).click();
    await reminders.getByRole("checkbox", { name: "Spunta Ricordo G di prova" }).click();
    await expect(cart.locator(".cart-name")).toHaveText(["Ricordo G di prova", "Olio di prova"]);
    await expect(undoToast(page)).toHaveCount(0);
    await expect(watch.getByText("Olio di prova")).toHaveCount(0);
    await expect(reminders.getByText("Ricordo G di prova")).toHaveCount(0);
    await expect.poll(names).toEqual(order);
    await reloadSynced(page);
    await expect(cart.locator(".cart-name")).toHaveText(["Ricordo G di prova", "Olio di prova"]);

    // Put back, each returns to its own section, with no toast.
    await cart.getByRole("button", { name: "Rimetti in lista Olio di prova" }).click();
    await expect(watch.getByText("Olio di prova")).toBeVisible();
    await cart.getByRole("button", { name: "Rimetti in lista Ricordo G di prova" }).click();
    await expect(reminders.getByText("Ricordo G di prova")).toBeVisible();
    await expect(cart).toBeHidden();
    await expect(undoToast(page)).toHaveCount(0);
    await expect.poll(names).toEqual(order);

    // A check puts the item in the shared cart; tapping it there puts it back on the list.
    await needed.getByRole("checkbox", { name: "Spunta Burro di prova" }).click();
    await expect(cart).toContainText("Nel carrello");
    await expect(undoToast(page)).toHaveCount(0);
    await expect(needed.locator("li .item-main").filter({ hasText: "Burro di prova" })).toHaveCount(0);
    await cart.getByRole("button", { name: "Rimetti in lista Burro di prova" }).click();
    await expect(cart).toBeHidden();
    await expect(undoToast(page)).toHaveCount(0);
    await expect.poll(names).toEqual(order);

    // Every place filters the watchlist like Needed: Olio is linked to Store G only, Aceto to no place.
    await modeChips(page).getByRole("button", { name: "Store H di prova" }).click();
    await expect(watch.getByRole("listitem").filter({ hasText: "Aceto di prova" })).toBeVisible();
    await expect(watch.getByRole("listitem").filter({ hasText: "Olio di prova" })).toHaveCount(0);
    await expect(reminders.getByText("Ricordo H di prova")).toBeVisible();

    // The switch can go back to Home by hand.
    await modeChips(page).getByRole("button", { name: "Casa" }).click();
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();

    // On Home a check still shows its toast.
    await page.getByRole("region", { name: /Da comprare/ }).getByRole("checkbox", { name: "Spunta Olio di prova" }).click();
    await expect(undoToast(page)).toContainText("Spuntato: Olio di prova");
  });

  test("quick add in Store mode adds a new item and reactivates a catalog item", async ({ page }) => {
    await page.goto("/");
    await modeChips(page).getByRole("button", { name: "Casa" }).click();
    await addPlace(page, "Store L di prova", PLACE.lat, PLACE.lon);
    await addItem(page, "Panna di prova");
    await page.getByRole("checkbox", { name: "Spunta Panna di prova" }).click();
    await reloadSynced(page);
    // GPS detection is asynchronous: wait for Store mode before reading the detected place.
    const activeChip = modeChips(page).locator('button[aria-pressed="true"]');
    await expect(activeChip).toHaveText(/^Store . di prova$/);
    const placeName = await activeChip.textContent();
    const needed = page.getByRole("region", { name: /Da comprare/ });
    await expect(needed.getByText("Panna di prova")).toBeHidden();

    // A new item lands in "Da comprare" without leaving Store mode.
    await addItem(page, "Farina di prova");
    await expect(needed.getByRole("button", { name: "Farina di prova", exact: true })).toBeVisible();
    await expect(activeChip).toHaveText(placeName ?? "");

    // An existing catalog item is reactivated from the suggestions, not duplicated.
    await page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" }).fill("Panna");
    await page.getByRole("list", { name: "Risultati" }).getByRole("button", { name: /Panna di prova/ }).click();
    await expect(needed.getByRole("button", { name: "Panna di prova", exact: true })).toHaveCount(1);
    await expect(page.getByRole("status").filter({ hasText: "Panna di prova" })).toBeVisible();
  });
});

test.describe("outside the radius", () => {
  test.use({ geolocation: { latitude: 10, longitude: 10 }, permissions: ["geolocation"] });

  test("opens Home", async ({ page }) => {
    await page.goto("/");
    await addPlace(page, "Store I di prova", PLACE.lat, PLACE.lon);
    await reloadSynced(page);
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await expect(modeChips(page).getByRole("button", { name: "Casa" })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("late detection", () => {
  test.use({ geolocation: { latitude: 47.0, longitude: 11.0 }, permissions: ["geolocation"] });

  test("offers the switch in a toast instead of switching", async ({ page }) => {
    await page.goto("/");
    await addPlace(page, "Store K di prova", 47.0, 11.0);
    await page.addInitScript(() => {
      const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = (ok, err, opts) => void setTimeout(() => original(ok, err, opts), 6000);
    });
    await reloadSynced(page);
    const banner = page.getByTestId("mode-suggestion");
    await expect(banner).toContainText("Sei al Store K di prova?", { timeout: 15_000 });
    await expect(modeChips(page).getByRole("button", { name: "Casa" })).toHaveAttribute("aria-pressed", "true");
    await banner.getByRole("button", { name: "Apri" }).click();
    await expect(modeChips(page).getByRole("button", { name: "Store K di prova" })).toHaveAttribute("aria-pressed", "true");
    await expect(banner).toBeHidden();
  });
});

test.describe("denied", () => {
  test.use({ geolocation: { latitude: PLACE.lat, longitude: PLACE.lon }, permissions: [] });

  test("opens Home", async ({ page }) => {
    await page.goto("/");
    await addPlace(page, "Store J di prova", PLACE.lat, PLACE.lon);
    await reloadSynced(page);
    await page.waitForTimeout(500);
    await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
    await expect(modeChips(page).getByRole("button", { name: "Casa" })).toHaveAttribute("aria-pressed", "true");
  });
});
