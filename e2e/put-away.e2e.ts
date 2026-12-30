import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitSynced } from "./helpers.ts";

const needed = (page: Page) => page.getByRole("region", { name: /Da comprare/ });
const quickAdd = (page: Page) => page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
const toast = (page: Page) => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Annulla" }) });
const undo = (page: Page) => toast(page).getByRole("button", { name: "Annulla" }).click();
const confirm = (page: Page) => page.getByRole("button", { name: /^Metti \d+ in dispensa$/ });
const banner = (page: Page) => page.getByRole("link", { name: /Metti via la spesa/ });
const card = (page: Page, name: string) =>
  page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("button", { name, exact: true }) });

/** The row of a purchase on the "Metti via la spesa" screen. */
const row = (page: Page, name: string) =>
  page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("button", { name: `Apri ${name}`, exact: true }) });
const sheetOf = (page: Page, name: string) => page.getByRole("dialog", { name: `Metti via ${name}` });
const openRow = async (page: Page, name: string) => {
  await row(page, name).getByRole("button", { name: `Apri ${name}`, exact: true }).click();
  return sheetOf(page, name);
};

/** The local day `days` from today, as the date input and the app write it. */
const inDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("sv");
};
/** The same day as it is written on a pack: "3/1/2027". */
const onPack = (days: number) => {
  const [y, m, d] = inDays(days).split("-").map(Number);
  return `${d}/${m}/${y}`;
};

async function add(page: Page, name: string) {
  await quickAdd(page).fill(name);
  await quickAdd(page).press("Enter");
  await expect(needed(page).getByRole("button", { name, exact: true })).toBeVisible();
}

async function buy(page: Page, name: string) {
  await add(page, name);
  await needed(page).getByRole("checkbox", { name: `Spunta ${name}` }).click();
  await expect(needed(page).getByRole("button", { name, exact: true })).toHaveCount(0);
}

async function openPutAway(page: Page) {
  await banner(page).click();
  await expect(page.getByRole("heading", { name: "Metti via la spesa", exact: true })).toBeVisible();
}

async function home(page: Page) {
  await page.getByRole("link", { name: "Torna a Casa" }).click();
  await expect(quickAdd(page)).toBeVisible();
}

/** The dates in the sheet of an item, in order. */
async function expiriesOf(page: Page, name: string, ...expected: string[]) {
  await card(page, name).first().getByRole("button", { name, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: `Articolo ${name}` });
  await sheet.getByRole("tab", { name: "Dispensa" }).click();
  const dates = sheet.getByLabel(/^Scadenza( \d+)?$/);
  await expect(dates).toHaveCount(expected.length);
  for (const [i, day] of expected.entries()) await expect(dates.nth(i)).toHaveValue(day);
  await sheet.getByRole("button", { name: "Chiudi" }).click();
  await expect(sheet).toBeHidden();
}

async function swipeLeft(page: Page, target: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 250, y, { steps: 10 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

// The database is shared by all the e2e files: the purchases of the tests before would be put away with these.
/** The rare actions of a sheet are in its menu: opens it and presses one. */
async function menuItem(sheet: Locator, name: string) {
  await sheet.locator("summary").click();
  await sheet.getByRole("menuitem", { name }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await waitSynced(page);
  if ((await banner(page).count()) === 0) return;
  await openPutAway(page);
  const open = page.getByRole("button", { name: /^Apri / });
  for (let left = await open.count(); left > 0; left--) {
    await open.first().click();
    await page.getByRole("dialog").locator("summary").click();
    await page.getByRole("dialog").getByRole("menuitem", { name: /^Salta / }).click();
    await expect(open).toHaveCount(left - 1);
  }
  await waitSyncedAtHome(page);
});

test("checks on Home and in Store mode arrive, also live; archiving and undone checks do not", async ({ page, context }) => {
  await page.goto("/");
  const res = await page.request.post("/api/events", {
    data: {
      events: [["name", "Store Metti Via"], ["position", { lat: 44.0, lon: 8.0 }], ["radius", 150], ["favorite", false]].map(([field, value], i) => ({
        id: crypto.randomUUID(),
        entity: "place",
        entityId: "e2e-put-away-place",
        field,
        value,
        at: Date.now() + i,
        clientId: "e2e-seed",
      })),
    },
  });
  expect(res.ok()).toBe(true);
  const other = await context.newPage();
  await other.goto("/#/metti-via");

  await buy(page, "Latte d'avena");
  await expect(banner(page)).toContainText(/\d+ articol/);
  await expect(row(other, "Latte d'avena")).toContainText("Comprato oggi");

  await add(page, "Farina di riso");
  await add(page, "Candele lunghe");
  await swipeLeft(page, needed(page).getByRole("listitem").filter({ hasText: "Candele lunghe" }));
  await expect(toast(page)).toContainText("Archiviato: Candele lunghe");

  await page.reload();
  const chips = page.getByRole("group", { name: "Modalità e luoghi" });
  await chips.getByRole("button", { name: "Store Metti Via" }).click();
  await needed(page).getByRole("checkbox", { name: "Spunta Farina di riso" }).click();
  await expect(row(other, "Farina di riso")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await chips.getByRole("button", { name: "Casa" }).click();

  await buy(page, "Senape antica");
  await expect(row(other, "Senape antica")).toBeVisible();
  await undo(page);
  await expect(row(other, "Senape antica")).toHaveCount(0);
  // Back to buy, it is not to put away.
  await add(page, "Latte d'avena");
  await expect(row(other, "Latte d'avena")).toHaveCount(0);

  await openPutAway(page);
  await expect(row(page, "Farina di riso")).toBeVisible();
  await expect(row(page, "Candele lunghe")).toHaveCount(0);
  await waitSyncedAtHome(page);
});

/** The header of the screen has no sync state: Home's says when every change is on the server. */
async function waitSyncedAtHome(page: Page) {
  await home(page);
  await waitSynced(page);
}

test("the date on the pack is written, the bar puts it away, and nothing is proposed the next time", async ({ page }) => {
  const name = "Stracchino fresco";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  await expect(page.getByRole("button", { name: "Scrivi le date" })).toBeDisabled();
  await expect(row(page, name)).toContainText("Scrivi la data");
  const sheet = await openRow(page, name);
  const field = sheet.getByLabel(`Data di scadenza di ${name}`, { exact: true });
  // Something that is not a date is said so, and does not make the row ready.
  await field.fill("3213");
  await expect(sheet).toContainText("Non è una data");
  // Typing: the "/" follows the day and the month by itself, and backspace goes back over it.
  await field.fill("");
  // The grey behind the field shows the date worked out as soon as it can be read.
  await field.pressSequentially("05");
  await expect(sheet.locator(".putaway-date-ghost")).toHaveText(/^05\/01\/\d{4}$|^05\/\d{2}\/\d{4}$/);
  await field.fill("");
  await field.pressSequentially("3112");
  await expect(field).toHaveValue("31/12/");
  await field.press("Backspace");
  await expect(field).toHaveValue("31/12");
  await field.press("Backspace");
  await expect(field).toHaveValue("31/1");
  await field.fill(onPack(7));
  await expect(sheet).not.toContainText("Non è una data");
  await sheet.getByRole("button", { name: "Fatto" }).click();
  // Writing writes nothing: the row stays, ready.
  await expect(row(page, name)).not.toContainText("Scrivi la data");
  await confirm(page).click();
  await expect(row(page, name)).toHaveCount(0);
  await expect(toast(page)).toContainText(`Messo via: ${name} · scade`);
  await undo(page);
  await expect(row(page, name)).not.toContainText("Scrivi la data");
  await confirm(page).click();
  await expect(row(page, name)).toHaveCount(0);

  await page.goto("/#/dispensa");
  await expiriesOf(page, name, inDays(7));

  await home(page);
  await buy(page, name);
  await openPutAway(page);
  // The date is on the pack: the one of last time is not proposed.
  await expect(row(page, name)).toContainText("Scrivi la data");
  await expect(page.getByRole("button", { name: "Scrivi le date" })).toBeDisabled();
  const again = await openRow(page, name);
  await again.getByLabel(`Data di scadenza di ${name}`, { exact: true }).fill(onPack(40));
  await again.getByRole("button", { name: "Fatto" }).click();
  await confirm(page).click();
  await expect(row(page, name)).toHaveCount(0);
  // Next to the date of the first purchase, on the same row.
  await page.goto("/#/dispensa");
  await expect(card(page, name)).toHaveCount(1);
  await expect(card(page, name)).toContainText("2 date");
  await expiriesOf(page, name, inDays(7), inDays(40));
  await waitSyncedAtHome(page);
});

test("a purchase left without a date stays, and the others are put away", async ({ page }) => {
  const [done, waiting] = ["Panna da cucina", "Crescenza"];
  await page.goto("/");
  await buy(page, done);
  await buy(page, waiting);
  await openPutAway(page);
  const sheet = await openRow(page, done);
  await sheet.getByLabel(`Data di scadenza di ${done}`, { exact: true }).fill(onPack(10));
  await sheet.getByRole("button", { name: /^Avanti · / }).click();
  await expect(sheetOf(page, waiting)).toBeVisible();
  // Escape and a tap outside the panel close it, a tap on it does not.
  await page.keyboard.press("Escape");
  await expect(sheetOf(page, waiting)).toBeHidden();
  await openRow(page, waiting);
  await sheetOf(page, waiting).getByRole("heading", { name: waiting }).click();
  await expect(sheetOf(page, waiting)).toBeVisible();
  await page.locator(".sheet-backdrop").click({ position: { x: 10, y: 10 } });
  await expect(sheetOf(page, waiting)).toBeHidden();
  await expect(page.getByText("1 articolo resta qui finché non scrivi la data")).toBeVisible();
  await confirm(page).click();
  await expect(row(page, done)).toHaveCount(0);
  await expect(row(page, waiting)).toContainText("Scrivi la data");
  await waitSyncedAtHome(page);
  // Still there when the screen is opened again.
  await openPutAway(page);
  await expect(row(page, waiting)).toBeVisible();
  await expect(banner(page)).toBeHidden();
});

test("three packs with three dates: put away at once, and the one eaten is consumed", async ({ page }) => {
  const name = "Yogurt ai mirtilli";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  const sheet = await openRow(page, name);
  const date = (n: number) => sheet.getByLabel(`Data di scadenza di ${name}${n === 1 ? "" : `, data ${n}`}`, { exact: true });
  await date(1).fill(onPack(3));
  await sheet.getByRole("button", { name: `Altra data di ${name}` }).click();
  // The new date is still to write: the row waits.
  await sheet.getByRole("button", { name: "Chiudi" }).click();
  await expect(page.getByRole("button", { name: "Scrivi le date" })).toBeDisabled();
  await openRow(page, name);
  await date(2).fill(onPack(7));
  await sheet.getByRole("button", { name: `Altra data di ${name}` }).click();
  await date(3).fill(onPack(20));
  await sheet.getByRole("button", { name: "Fatto" }).click();
  await confirm(page).click();
  await expect(row(page, name)).toHaveCount(0);

  await page.goto("/#/dispensa");
  // One row for the item, in "Da consumare" for its nearest date.
  await expect(card(page, name)).toHaveCount(1);
  await expect(page.getByRole("region", { name: /Da consumare/ }).getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  await expect(card(page, name)).toContainText("3 date");
  // Not the nearest: the second.
  await card(page, name).getByRole("checkbox").check();
  await expect(card(page, name)).toContainText("1 ×");
  await card(page, name).getByRole("button", { name: `Scegli quali di ${name}` }).click();
  const which = page.getByRole("dialog", { name: `Quali di ${name}` });
  await page.keyboard.press("Escape");
  await expect(which).toBeHidden();
  await card(page, name).getByRole("button", { name: `Scegli quali di ${name}` }).click();
  await which.getByRole("button", { name: /^Un pezzo in meno di / }).nth(0).click();
  await which.getByRole("button", { name: /^Un pezzo in più di / }).nth(1).click();
  await which.getByRole("button", { name: /^Fatto/ }).click();
  await page.getByRole("button", { name: "Consuma 1", exact: true }).click();
  await expect(toast(page)).toContainText(`Consumato: ${name}`);
  await expect(card(page, name)).toContainText("2 date");
  await expiriesOf(page, name, inDays(3), inDays(20));
  await undo(page);
  await expect(card(page, name)).toContainText("3 date");

  // Counted from now on: a date is corrected and a pack added in the sheet.
  await card(page, name).getByRole("button", { name, exact: true }).click();
  const edit = page.getByRole("dialog", { name: `Articolo ${name}` });
  await edit.getByRole("tab", { name: "Dispensa" }).click();
  await edit.getByRole("button", { name: "Entrambe" }).click();
  await edit.getByLabel("Scadenza 2", { exact: true }).fill(inDays(8));
  await edit.getByRole("button", { name: "Un pezzo in più in casa 2" }).click();
  await edit.getByRole("button", { name: "Togli la scadenza 3" }).click();
  await edit.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(card(page, name)).toContainText("3 in casa · 2 date");
  await expiriesOf(page, name, inDays(3), inDays(8));
  await waitSyncedAtHome(page);
});

test("the first time, pieces and dates are chosen together", async ({ page }) => {
  const name = "Budino alla vaniglia";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  const sheet = await openRow(page, name);
  await sheet.locator("summary").click();
  await sheet.getByRole("menuitem", { name: "Conta i pezzi" }).click();
  await sheet.getByRole("button", { name: `Un pezzo in più di ${name}`, exact: true }).click();
  await sheet.getByRole("button", { name: `Un pezzo in più di ${name}`, exact: true }).click();
  await sheet.getByLabel(`Data di scadenza di ${name}`, { exact: true }).fill(onPack(7));
  await sheet.getByRole("button", { name: `Altra data di ${name}` }).click();
  await sheet.getByLabel(`Data di scadenza di ${name}, data 2`, { exact: true }).fill(onPack(14));
  await sheet.getByRole("button", { name: "Fatto" }).click();
  await confirm(page).click();
  await expect(toast(page)).toContainText(`Messo via: ${name} · ne restano 3`);
  await page.goto("/#/dispensa");
  await expect(card(page, name)).toContainText("3 in casa · 2 date");
  await expiriesOf(page, name, inDays(7), inDays(14));
  await waitSyncedAtHome(page);
});

test("pieces are counted and added, with − and + on the row once they are counted", async ({ page }) => {
  const name = "Lamette di ricambio";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  const sheet = await openRow(page, name);
  await sheet.locator("summary").click();
  await sheet.getByRole("menuitem", { name: "Conta i pezzi" }).click();
  await sheet.getByLabel(`Quanti di ${name}`, { exact: true }).fill("3");
  await sheet.getByRole("button", { name: "Fatto" }).click();
  await confirm(page).click();
  await expect(toast(page)).toContainText(`Messo via: ${name} · ne restano 3`);
  await expect(row(page, name)).toHaveCount(0);

  await home(page);
  await buy(page, name);
  await openPutAway(page);
  await expect(row(page, name)).toContainText("Ne restano 3");
  await row(page, name).getByRole("button", { name: `Un pezzo in più di ${name}` }).click();
  await confirm(page).click();
  await expect(toast(page)).toContainText("ne restano 5");

  // On the pantry screen: one tap takes one away, one adds one.
  await page.goto("/#/dispensa");
  const counted = card(page, name);
  await counted.getByRole("button", { name: `Un pezzo in meno di ${name}` }).click();
  await expect(toast(page)).toContainText(`Consumato: ${name}`);
  await expect(counted).toContainText("Ne restano 4");
  await counted.getByRole("button", { name: `Un pezzo in più di ${name}` }).click();
  await expect(counted).toContainText("Ne restano 5");
  await waitSyncedAtHome(page);
});

test("a skipped purchase is asked again next time, a not followed item never", async ({ page }) => {
  const skipped = "Grissini sottili";
  const stopped = "Buste per il freezer";
  await page.goto("/");
  await buy(page, skipped);
  await buy(page, stopped);
  await openPutAway(page);
  await menuItem(await openRow(page, skipped), `Salta ${skipped}`);
  await expect(toast(page)).toContainText(`Saltato: ${skipped}`);
  await expect(row(page, skipped)).toHaveCount(0);
  await menuItem(await openRow(page, stopped), `Non seguire ${stopped}`);
  await expect(toast(page)).toContainText(`Non seguito: ${stopped}`);
  await undo(page);
  await menuItem(await openRow(page, stopped), `Non seguire ${stopped}`);
  await expect(row(page, stopped)).toHaveCount(0);

  await home(page);
  await buy(page, skipped);
  await buy(page, stopped);
  await openPutAway(page);
  await expect(row(page, skipped)).toBeVisible();
  await expect(row(page, stopped)).toHaveCount(0);
  await waitSyncedAtHome(page);
});

test("a date written in the cart at the shop is there at home, and writing it is optional", async ({ page }) => {
  const [dated, undated] = ["Ricotta romana", "Pasta sfoglia"];
  await page.goto("/");
  const res = await page.request.post("/api/events", {
    data: {
      events: [["name", "Store Scadenze"], ["position", { lat: 44.5, lon: 8.5 }], ["radius", 150], ["favorite", false]].map(([field, value], i) => ({
        id: crypto.randomUUID(),
        entity: "place",
        entityId: "e2e-put-away-expiry-place",
        field,
        value,
        at: Date.now() + i,
        clientId: "e2e-seed",
      })),
    },
  });
  expect(res.ok()).toBe(true);
  await page.reload();
  await add(page, dated);
  await add(page, undated);
  const chips = page.getByRole("group", { name: "Modalità e luoghi" });
  await chips.getByRole("button", { name: "Store Scadenze" }).click();
  await needed(page).getByRole("checkbox", { name: `Spunta ${dated}` }).click();
  await needed(page).getByRole("checkbox", { name: `Spunta ${undated}` }).click();
  // One tap checks; the date is a button on the row in the cart, and nothing asks for it.
  const cart = page.getByRole("group", { name: /Nel carrello/ }).or(page.locator("details.cart-box"));
  await expect(cart.getByRole("button", { name: `Scadenza di ${undated}` })).toBeVisible();
  await cart.getByRole("button", { name: `Scadenza di ${dated}` }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: `Scadenza di ${dated}` })).toBeHidden();
  await cart.getByRole("button", { name: `Scadenza di ${dated}` }).click();
  const sheet = page.getByRole("dialog", { name: `Scadenza di ${dated}` });
  await sheet.getByLabel(`Data di scadenza di ${dated}`).fill("3213");
  await expect(sheet.getByRole("button", { name: "Salva" })).toBeDisabled();
  await sheet.getByLabel(`Data di scadenza di ${dated}`, { exact: true }).fill(onPack(9));
  // Two with this date, one with another.
  await sheet.getByRole("button", { name: `Un pezzo in più di ${dated}`, exact: true }).click();
  await sheet.getByRole("button", { name: `Un pezzo in più di ${dated}`, exact: true }).click();
  await sheet.getByRole("button", { name: `Altra data di ${dated}` }).click();
  await sheet.getByLabel(`Data di scadenza di ${dated}, data 2`, { exact: true }).fill(onPack(15));
  await expect(sheet).toContainText("3 pezzi in tutto");
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(cart.getByRole("button", { name: new RegExp(`^Scadenza di ${dated}: .* · 2 date$`) })).toBeVisible();
  await chips.getByRole("button", { name: "Casa" }).click();

  await openPutAway(page);
  // The ones written at the shop are read and ready, with their pieces; the other asks for its date.
  await expect(row(page, dated)).not.toContainText("Scrivi la data");
  await expect(row(page, dated)).toContainText("2 ·");
  await expect(row(page, dated)).toContainText("1 ·");
  await expect(row(page, undated)).toContainText("Scrivi la data");
  await confirm(page).click();
  await expect(row(page, dated)).toHaveCount(0);
  await expect(row(page, undated)).toBeVisible();
  await page.goto("/#/dispensa");
  await expiriesOf(page, dated, inDays(9), inDays(15));
  await expect(card(page, dated)).toContainText("3 in casa · 2 date");
  await waitSyncedAtHome(page);
});
