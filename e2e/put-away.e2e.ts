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

/** The local day `days` from today, as the date input and the app write it. */
const inDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("sv");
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
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await waitSynced(page);
  if ((await banner(page).count()) === 0) return;
  await openPutAway(page);
  const skip = page.getByRole("button", { name: /^Salta / });
  for (let left = await skip.count(); left > 0; left--) {
    await skip.first().click();
    await expect(skip).toHaveCount(left - 1);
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
  await expect(card(other, "Latte d'avena")).toContainText("Comprato oggi");

  await add(page, "Farina di riso");
  await add(page, "Candele lunghe");
  await swipeLeft(page, needed(page).getByRole("listitem").filter({ hasText: "Candele lunghe" }));
  await expect(toast(page)).toContainText("Archiviato: Candele lunghe");

  await page.reload();
  const chips = page.getByRole("group", { name: "Modalità e luoghi" });
  await chips.getByRole("button", { name: "Store Metti Via" }).click();
  await needed(page).getByRole("checkbox", { name: "Spunta Farina di riso" }).click();
  await expect(card(other, "Farina di riso")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  await chips.getByRole("button", { name: "Casa" }).click();

  await buy(page, "Senape antica");
  await expect(card(other, "Senape antica")).toBeVisible();
  await undo(page);
  await expect(card(other, "Senape antica")).toHaveCount(0);
  // Back to buy, it is not to put away.
  await add(page, "Latte d'avena");
  await expect(card(other, "Latte d'avena")).toHaveCount(0);

  await openPutAway(page);
  await expect(card(page, "Farina di riso")).toBeVisible();
  await expect(card(page, "Candele lunghe")).toHaveCount(0);
  await waitSyncedAtHome(page);
});

/** The header of the screen has no sync state: Home's says when every change is on the server. */
async function waitSyncedAtHome(page: Page) {
  await home(page);
  await waitSynced(page);
}

test("a duration is chosen, the bar puts it away, and the next time it is proposed and already chosen", async ({ page }) => {
  const name = "Stracchino fresco";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  await expect(page.getByRole("button", { name: "Scegli le scadenze" })).toBeDisabled();
  const week = card(page, name).getByRole("button", { name: "1 settimana", exact: true });
  await week.click();
  // Choosing writes nothing: the card stays.
  await expect(week).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, name)).toBeVisible();
  await confirm(page).click();
  await expect(card(page, name)).toHaveCount(0);
  await expect(toast(page)).toContainText(`Messo via: ${name} · scade`);
  await undo(page);
  await expect(week).toHaveAttribute("aria-pressed", "true");
  await confirm(page).click();
  await expect(card(page, name)).toHaveCount(0);

  await page.goto("/#/dispensa");
  await expiriesOf(page, name, inDays(7));

  await home(page);
  await buy(page, name);
  await openPutAway(page);
  const proposal = card(page, name).getByRole("button", { name: /^1 settimana.*come l'ultima volta$/ });
  await expect(proposal).toBeVisible();
  await expect(proposal).toHaveAttribute("aria-pressed", "true");
  await expect(card(page, name).getByRole("button", { name: /^1 settimana/ })).toHaveCount(1);
  await card(page, name).getByRole("button", { name: "Data…" }).click();
  await card(page, name).getByLabel(`Data di scadenza di ${name}`).fill(inDays(40));
  await confirm(page).click();
  // Next to the date of the first purchase.
  await expect(card(page, name)).toHaveCount(0);
  await page.goto("/#/dispensa");
  await expect(card(page, name)).toHaveCount(2);
  await expiriesOf(page, name, inDays(7), inDays(40));
  await waitSyncedAtHome(page);
});

test("three packs with three dates: put away at once, and the one eaten is consumed", async ({ page }) => {
  const name = "Yogurt ai mirtilli";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  const one = card(page, name);
  await one.getByRole("button", { name: "3 giorni", exact: true }).click();
  await one.getByRole("button", { name: `Altra scadenza di ${name}` }).click();
  // The new date is still to choose: the card waits.
  await expect(page.getByRole("button", { name: "Scegli le scadenze" })).toBeDisabled();
  await one.getByRole("group", { name: `Scadenza di ${name}, scadenza 2` }).getByRole("button", { name: "1 settimana", exact: true }).click();
  await one.getByRole("button", { name: `Altra scadenza di ${name}` }).click();
  const third = one.getByRole("group", { name: `Scadenza di ${name}, scadenza 3` });
  await third.getByRole("button", { name: "Data…" }).click();
  await third.getByLabel(/^Data di scadenza/).fill(inDays(20));
  await confirm(page).click();
  await expect(card(page, name)).toHaveCount(0);

  await page.goto("/#/dispensa");
  const rows = card(page, name);
  await expect(rows).toHaveCount(3);
  await expect(page.getByRole("region", { name: /Da consumare/ }).getByRole("listitem").filter({ hasText: name })).toHaveCount(1);
  // Not the nearest: the second.
  await rows.nth(1).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Consuma 1", exact: true }).click();
  await expect(toast(page)).toContainText(`Consumato: ${name}`);
  await expect(rows).toHaveCount(2);
  await expiriesOf(page, name, inDays(3), inDays(20));
  await undo(page);
  await expect(rows).toHaveCount(3);

  // Counted from now on: a date is corrected and a pack added in the sheet.
  await rows.first().getByRole("button", { name, exact: true }).click();
  const sheet = page.getByRole("dialog", { name: `Articolo ${name}` });
  await sheet.getByRole("tab", { name: "Dispensa" }).click();
  await sheet.getByRole("button", { name: "Entrambe" }).click();
  await sheet.getByLabel("Scadenza 2", { exact: true }).fill(inDays(8));
  await sheet.getByRole("button", { name: "Un pezzo in più in casa 2" }).click();
  await sheet.getByRole("button", { name: "Togli la scadenza 3" }).click();
  await sheet.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("1 di 3");
  await expect(rows.nth(1)).toContainText("2 di 3");
  await expiriesOf(page, name, inDays(3), inDays(8));
  await waitSyncedAtHome(page);
});

test("the first time, pieces and dates are chosen together", async ({ page }) => {
  const name = "Budino alla vaniglia";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  const one = card(page, name);
  await one.getByRole("button", { name: "Conta i pezzi" }).click();
  await one.getByRole("button", { name: `Un pezzo in più di ${name}`, exact: true }).click();
  await one.getByRole("button", { name: "1 settimana", exact: true }).click();
  await one.getByRole("button", { name: `Altra scadenza di ${name}` }).click();
  await one.getByRole("group", { name: `Scadenza di ${name}, scadenza 2` }).getByRole("button", { name: "2 settimane", exact: true }).click();
  await confirm(page).click();
  await expect(toast(page)).toContainText(`Messo via: ${name} · ne restano 3`);
  await page.goto("/#/dispensa");
  await expect(card(page, name).nth(0)).toContainText("2 di 3");
  await expect(card(page, name).nth(1)).toContainText("1 di 3");
  await expiriesOf(page, name, inDays(7), inDays(14));
  await waitSyncedAtHome(page);
});

test("pieces are counted and added", async ({ page }) => {
  const name = "Lamette di ricambio";
  await page.goto("/");
  await buy(page, name);
  await openPutAway(page);
  await card(page, name).getByRole("button", { name: "Conta i pezzi" }).click();
  await card(page, name).getByLabel(`Quanti di ${name}`).fill("3");
  await confirm(page).click();
  await expect(toast(page)).toContainText(`Messo via: ${name} · ne restano 3`);
  await expect(card(page, name)).toHaveCount(0);

  await home(page);
  await buy(page, name);
  await openPutAway(page);
  await expect(card(page, name)).toContainText("Ne restano 3");
  await card(page, name).getByRole("button", { name: `Un pezzo in più di ${name}` }).click();
  await confirm(page).click();
  await expect(toast(page)).toContainText("ne restano 5");
  await waitSyncedAtHome(page);
});

test("a skipped purchase is asked again next time, a not followed item never", async ({ page }) => {
  const skipped = "Grissini sottili";
  const stopped = "Buste per il freezer";
  await page.goto("/");
  await buy(page, skipped);
  await buy(page, stopped);
  await openPutAway(page);
  await card(page, skipped).getByRole("button", { name: `Salta ${skipped}` }).click();
  await expect(toast(page)).toContainText(`Saltato: ${skipped}`);
  await expect(card(page, skipped)).toHaveCount(0);
  await card(page, stopped).getByRole("button", { name: `Non seguire ${stopped}` }).click();
  await expect(toast(page)).toContainText(`Non seguito: ${stopped}`);
  await undo(page);
  await card(page, stopped).getByRole("button", { name: `Non seguire ${stopped}` }).click();
  await expect(card(page, stopped)).toHaveCount(0);

  await home(page);
  await buy(page, skipped);
  await buy(page, stopped);
  await openPutAway(page);
  await expect(card(page, skipped)).toBeVisible();
  await expect(card(page, stopped)).toHaveCount(0);
  await waitSyncedAtHome(page);
});
