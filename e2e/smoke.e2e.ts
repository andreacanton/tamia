import { expect, test } from "@playwright/test";

test("the app loads and greets the simulated user", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("user-name")).toContainText("marta@example.com");
});
