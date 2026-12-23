import { expect, type Page } from "@playwright/test";

/** Waits until the header says the last sync is done and nothing is pending (`data-sync="synced"`). */
export async function waitSynced(page: Page) {
  await expect(page.locator("header.app-header")).toHaveAttribute("data-sync", "synced");
}

/** Reloads once every change is on the server: a reload right after a save can cut the save off. */
export async function reloadSynced(page: Page) {
  await waitSynced(page);
  await page.reload();
}
