import { expect, test } from "@playwright/test";

test("add, check, undo, check again and restore from recently checked", async ({ page }) => {
  await page.goto("/");
  const quickAdd = page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" });
  const needed = page.getByRole("region", { name: /Da comprare/ });
  const recent = page.getByRole("region", { name: "Spuntati di recente" });

  await quickAdd.fill("Latte di prova");
  await quickAdd.press("Enter");
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  await needed.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
  await expect(needed.getByText("Latte di prova")).toBeHidden();
  await expect(recent.getByText("Latte di prova")).toBeVisible();

  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();
  await expect(recent.getByText("Latte di prova")).toBeHidden();

  await needed.getByRole("checkbox", { name: "Spunta Latte di prova" }).click();
  await expect(needed.getByText("Latte di prova")).toBeHidden();

  await recent.getByRole("button", { name: "Rimetti Latte di prova com'era" }).click();
  await expect(needed.getByText("Latte di prova")).toBeVisible();

  // The state survives a reload: it is on the server, not only in this page.
  await page.reload();
  await expect(page.getByRole("region", { name: /Da comprare/ }).getByText("Latte di prova")).toBeVisible();
});
