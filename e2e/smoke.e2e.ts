import { expect, test } from "@playwright/test";

test("the app loads and identifies the simulated user", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tamia" })).toHaveAttribute("title", /alice@example\.com/);
});
