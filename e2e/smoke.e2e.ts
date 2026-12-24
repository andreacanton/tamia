import { expect, test } from "@playwright/test";

test("the app loads and identifies the simulated user", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tamia" })).toHaveAttribute("title", /alice@example\.com/);
});

test("a slow first sync shows placeholder rows and redraws the logo, then both stop", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: "block", extraHTTPHeaders: { "Tailscale-User-Login": "slow@example.com" } });
  const page = await context.newPage();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/(events|stream)/, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/");
  const skeleton = page.getByRole("status", { name: "Caricamento della lista" });
  const logo = page.getByRole("img", { name: "Sincronizzazione in corso" });
  await expect(skeleton).toBeVisible();
  await expect(logo).toBeVisible();

  release();
  await expect(skeleton).toBeHidden();
  await expect(page.getByRole("region", { name: /Da comprare/ })).toBeVisible();
  // The logo finishes its cycle first.
  await expect(logo).toBeHidden();
  await context.close();
});
