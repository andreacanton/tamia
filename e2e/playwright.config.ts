import { defineConfig, devices } from "@playwright/test";

// Run through `bun run test:e2e` (e2e/run.ts), which starts the server and sets E2E_BASE_URL.
const baseURL = process.env.E2E_BASE_URL;
if (!baseURL) throw new Error("E2E_BASE_URL is not set: run the suite with `bun run test:e2e`");

export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.ts",
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  reporter: [["list"]],
  outputDir: "../test-results",
  use: {
    baseURL,
    locale: "it-IT",
    // Rows are measured and dragged right after a change: only swipe.e2e.ts turns the list animations on.
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
    // Stands in for the identity `tailscale serve` adds; a test context can override it.
    extraHTTPHeaders: { "Tailscale-User-Login": "alice@example.com" },
    // The place editor shows the map inline: no test may reach the real OpenStreetMap tile server.
    // Tests that need tiles fulfil them with page.route, which runs before name resolution.
    launchOptions: { args: ["--host-resolver-rules=MAP tile.openstreetmap.org ~NOTFOUND"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
