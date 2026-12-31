import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, contextOptions: { reducedMotion: "no-preference" } });

async function openItem(page: Page, name: string) {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  await quickAdd.fill(name);
  await quickAdd.press("Enter");
  await page.getByRole("region", { name: /Da comprare/ }).getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // The entrance.
  await page.waitForTimeout(400);
}

/**
 * Drags with the mouse from the top of the header, slowly enough not to be a flick. The title is a field: a mouse
 * press on its text, after a drag there selected some, starts dragging the text instead.
 */
async function dragHeader(page: Page, dy: number) {
  const box = (await page.locator(".sheet-header").boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + 3];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 10 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

test("dragging a sheet down by its header closes it without saving; a short drag puts it back", async ({ page }) => {
  await openItem(page, "Trascina uno di prova");
  const sheet = page.getByRole("dialog");
  const top = (await sheet.boundingBox())!.y;
  await sheet.getByRole("textbox", { name: "Nome" }).fill("Nome da scartare");

  await dragHeader(page, 80);
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeCloseTo(top, 0);
  await dragHeader(page, -60);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "Nome" })).toHaveValue("Nome da scartare");

  await dragHeader(page, 220);
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Trascina uno di prova", exact: true })).toBeVisible();
  await expect(page.getByText("Nome da scartare")).toHaveCount(0);

  // It opens again where it was, with its buttons working.
  await page.getByRole("button", { name: "Trascina uno di prova", exact: true }).click();
  await expect.poll(async () => (await sheet.boundingBox())!.y).toBeCloseTo(top, 0);
  await sheet.getByRole("button", { name: "Chiudi" }).click();
  await expect(sheet).toHaveCount(0);
});

test("with a finger: the handle closes the sheet, the content does not", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await openItem(page, "Trascina due di prova");
  const sheet = page.getByRole("dialog");
  const cdp = await context.newCDPSession(page);
  const drag = async (selector: string, dy: number) => {
    const box = (await page.locator(selector).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + Math.min(box.height / 2, 60)];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * i) / 10 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  await drag(".item-detail-sheet .sheet-body", 250);
  await page.waitForTimeout(400);
  await expect(sheet).toBeVisible();
  await drag(".sheet-handle", 250);
  await expect(sheet).toHaveCount(0);
  await context.close();
});

test("the shared sheet closes the same way", async ({ page }) => {
  await page.goto("/#/dispensa");
  await page.getByRole("button", { name: "Aggiungi alla dispensa" }).click();
  const search = page.getByRole("textbox", { name: "Aggiungi alla dispensa" });
  await search.fill("Trascina tre di prova");
  await search.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Aggiungi Trascina tre di prova" });
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(400);
  await dragHeader(page, 40);
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(300);
  await dragHeader(page, 220);
  await expect(sheet).toHaveCount(0);
});
