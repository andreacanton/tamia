import { expect, test, type Page } from "@playwright/test";

// Nothing here may reach a push service: the service worker is blocked and replaced by a fake push
// manager, permission is faked, and the push API is answered in the browser, so the server stores no
// device. The endpoint is of no known service, so the server would refuse it anyway.
test.use({ serviceWorkers: "block" });

const ENDPOINT = "https://push.invalid/e2e-device";
const KEY = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";

/** Fakes the browser's permission and push manager, and records the calls to the push API. */
async function fakePush(page: Page, permission: "default" | "denied", times: string[] = []) {
  const calls: string[] = [];
  await page.route("**/api/push/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // The time of the notification is kept apart, so that the other tests need not know of it.
    if (path.endsWith("/time")) {
      if (request.method() === "GET") return route.fulfill({ json: { time: times.at(-1) ?? "09:00" } });
      times.push((request.postDataJSON() as { time: string }).time);
      return route.fulfill({ status: 204 });
    }
    calls.push(`${request.method()} ${path}`);
    if (request.method() === "GET") await route.fulfill({ json: { key: KEY } });
    else await route.fulfill({ status: 204 });
  });
  await page.addInitScript(
    ({ initial, endpoint }) => {
      const granted = () => localStorage.getItem("e2e-permission") ?? initial;
      Object.defineProperty(Notification, "permission", { configurable: true, get: granted });
      Notification.requestPermission = async () => {
        localStorage.setItem("e2e-permission", "granted");
        return "granted";
      };
      const subscription = {
        endpoint,
        toJSON: () => ({ endpoint }),
        unsubscribe: async () => {
          localStorage.removeItem("e2e-subscribed");
          return true;
        },
      };
      const registration = {
        pushManager: {
          getSubscription: async () => (localStorage.getItem("e2e-subscribed") ? subscription : null),
          subscribe: async () => {
            localStorage.setItem("e2e-subscribed", "1");
            return subscription;
          },
        },
      };
      Object.defineProperty(ServiceWorkerContainer.prototype, "ready", { get: () => Promise.resolve(registration) });
    },
    { initial: permission, endpoint: ENDPOINT },
  );
  return calls;
}

const toggle = (page: Page) => page.getByRole("switch", { name: "Notifica giornaliera" });
const POST = "POST /api/push/subscription";
const DELETE = "DELETE /api/push/subscription";

test("the switch turns the notification of this device on and off", async ({ page }) => {
  const calls = await fakePush(page, "default");
  await page.goto("/#/memo");
  await expect(toggle(page)).toBeEnabled();
  await expect(toggle(page)).not.toBeChecked();
  expect(calls).toEqual([]);

  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  expect(calls).toEqual(["GET /api/push/key", POST]);

  // Sent again at app start, and still on.
  calls.length = 0;
  await page.reload();
  await expect(toggle(page)).toBeChecked();
  await expect.poll(() => calls).toEqual(["GET /api/push/key", POST]);

  calls.length = 0;
  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();
  expect(calls).toEqual([DELETE]);
});

test("the time of the notification shows once it is on, and is sent to the server", async ({ page }) => {
  const times: string[] = [];
  await fakePush(page, "default", times);
  await page.goto("/#/memo");
  const time = page.getByLabel("A che ora");
  await expect(time).toHaveCount(0);
  await toggle(page).click();
  await expect(time).toHaveValue("09:00");
  await time.fill("18:30");
  await expect.poll(() => times).toEqual(["18:30"]);
  await page.reload();
  await expect(time).toHaveValue("18:30");
  await toggle(page).click();
  await expect(time).toHaveCount(0);
});

test("with the permission denied the switch is off and says how to get it back", async ({ page }) => {
  const calls = await fakePush(page, "denied");
  await page.goto("/#/memo");
  await expect(page.getByText(/Le notifiche sono bloccate/)).toBeVisible();
  await expect(toggle(page)).toBeDisabled();
  await expect(toggle(page)).not.toBeChecked();
  expect(calls).toEqual([]);
});

test.describe("on an iPhone, in the browser", () => {
  test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1" });

  test("the switch asks to add the app to the Home Screen", async ({ page }) => {
    await fakePush(page, "default");
    await page.goto("/#/memo");
    await expect(page.getByText("Aggiungi Tamia alla schermata Home per ricevere le notifiche")).toBeVisible();
    await expect(toggle(page)).toBeDisabled();
  });
});

test.describe("first sync in several parts", () => {
  const position = { latitude: 11.5, longitude: 21.5 };
  test.use({ geolocation: position, permissions: ["geolocation"] });

  test("a place that arrives after the others is still detected", async ({ page }) => {
    const id = "late-e2e-place";
    const event = (entityId: string, field: string, value: unknown) => ({
      id: `${entityId}-${field}`, entity: "place", entityId, field, value, at: Date.now(), clientId: "e2e",
    });
    const post = (events: unknown[]) => page.request.post("/api/events", { data: { events } });
    await post([event(id, "name", "Store in ritardo"), event(id, "position", { lat: position.latitude, lon: position.longitude })]);
    try {
      // The stream brings only another place; the rest comes with the pull, released once that place is on screen.
      const first = [event("early-e2e-place", "name", "Store in anticipo")];
      await page.route(/\/api\/stream/, (route) =>
        route.fulfill({ contentType: "text/event-stream", body: `event: events\nid: 1\ndata: ${JSON.stringify(first)}\n\n` }),
      );
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route(/\/api\/events\?/, async (route) => {
        await gate;
        await route.continue();
      });
      await page.goto("/");
      await expect(page.getByRole("button", { name: "Store in anticipo" })).toBeVisible();
      // The position is read by now: before the fix, the detection gave up here.
      await page.evaluate(() => new Promise((resolve) => navigator.geolocation.getCurrentPosition(resolve, resolve)));
      release();
      await expect(page.getByTestId("gps-switch-toast").or(page.getByTestId("mode-suggestion"))).toContainText("Store in ritardo");
    } finally {
      await post([event(id, "deleted", true)]);
    }
  });
});

test.describe("opened from the notification with a place detected", () => {
  const position = { latitude: 10.5, longitude: 20.5 };
  test.use({ geolocation: position, permissions: ["geolocation"] });

  test("#/memo stays on the Memo screen, also when the worker asks for it", async ({ page }) => {
    const id = "push-e2e-place";
    const write = (field: string, value: unknown) =>
      page.request.post("/api/events", {
        data: { events: [{ id: `${id}-${field}-${String(value)}`, entity: "place", entityId: id, field, value, at: Date.now(), clientId: "e2e" }] },
      });
    await write("name", "Store lontano");
    await write("position", { lat: position.latitude, lon: position.longitude });
    try {
      await fakePush(page, "default");
      const synced = page.waitForResponse(/\/api\/events/);
      await page.goto("/#/memo");
      await synced;
      const title = page.getByRole("heading", { name: "Promemoria", exact: true });
      const offers = page.getByTestId("gps-switch-toast").or(page.getByTestId("mode-suggestion"));
      await expect(title).toBeVisible();
      await expect(offers).toHaveCount(0);
      await expect(page).toHaveURL(/#\/memo$/);

      // The place was detected all along: the offer is there on the list.
      await page.getByRole("link", { name: "Torna a Casa" }).click();
      await expect(offers).toBeVisible();

      await page.evaluate(() =>
        navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "OPEN_MEMO" } })),
      );
      await expect(title).toBeVisible();
      await expect(offers).toHaveCount(0);
    } finally {
      await write("deleted", true);
    }
  });
});

test("the worker asks for the pantry screen and for Home", async ({ page }) => {
  await fakePush(page, "default");
  await page.goto("/#/memo");
  const ask = (screen: string) =>
    page.evaluate(
      (screen) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "OPEN_SCREEN", screen } })),
      screen,
    );
  await expect(page.getByRole("heading", { name: "Promemoria", exact: true })).toBeVisible();

  await ask("pantry");
  await expect(page).toHaveURL(/#\/dispensa$/);
  await expect(page.getByRole("heading", { name: "Dispensa", exact: true })).toBeVisible();

  await ask("home");
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole("textbox", { name: "Aggiungi o cerca un articolo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dispensa", exact: true })).toHaveCount(0);

  // Also from Store mode, which has the same address.
  const write = (field: string, value: unknown) =>
    page.request.post("/api/events", {
      data: { events: [{ id: `ask-home-${field}`, entity: "place", entityId: "ask-home-place", field, value, at: Date.now(), clientId: "e2e" }] },
    });
  await write("name", "Store della notifica");
  try {
    const chip = page.getByRole("button", { name: "Store della notifica" });
    await chip.click();
    const home = page.getByRole("button", { name: "Casa", exact: true });
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await ask("home");
    await expect(home).toHaveAttribute("aria-pressed", "true");
  } finally {
    await write("deleted", true);
  }
});
