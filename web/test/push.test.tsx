/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { PushSwitch, type PushSwitchProps } from "../src/components/push-row.tsx";
import { createPush, isIos, type PushEnv, type SubscriptionLike } from "../src/push.ts";
import { collectNodes, textContent } from "./vnode.ts";

const KEY = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const keyBytes = new Uint8Array(Buffer.from(KEY, "base64url"));

/** A browser and a server that remember what was done to them. */
function fake(over: { permission?: NotificationPermission; answer?: NotificationPermission; subscribed?: ArrayBuffer | null | false } = {}) {
  const done: string[] = [];
  let permission = over.permission ?? "default";
  let current: SubscriptionLike | null = null;
  const made = (key: ArrayBuffer | null): SubscriptionLike => ({
    endpoint: "https://push.invalid/device",
    options: { applicationServerKey: key },
    toJSON: () => ({ endpoint: "https://push.invalid/device" }),
    unsubscribe: async () => {
      done.push("unsubscribe");
      current = null;
      return true;
    },
  });
  if (over.subscribed !== undefined && over.subscribed !== false) current = made(over.subscribed);
  const state = { offline: false, status: 204, ios: false, supported: true, registered: true };
  const env: PushEnv = {
    iosBrowser: () => state.ios,
    supported: () => state.supported,
    permission: () => permission,
    requestPermission: async () => {
      done.push("ask");
      permission = over.answer ?? "granted";
      return permission;
    },
    pushManager: async () => {
      done.push("registration");
      if (!state.registered) return null;
      return {
        getSubscription: async () => current,
        subscribe: async ({ userVisibleOnly, applicationServerKey }) => {
          done.push(`subscribe ${userVisibleOnly} ${Buffer.from(applicationServerKey).toString("base64url") === KEY}`);
          return (current = made(applicationServerKey.buffer));
        },
      };
    },
    fetch: async (url, init) => {
      done.push(`${init?.method ?? "GET"} ${url}`);
      if (state.offline) throw new TypeError("offline");
      return url.endsWith("/key") ? Response.json({ key: KEY }) : new Response(null, { status: state.status });
    },
  };
  return { done, state, env, push: createPush(env), subscribed: () => current !== null };
}

const POST = "POST /api/push/subscription";
const DELETE = "DELETE /api/push/subscription";

describe("state", () => {
  test("on only with both permission and subscription", async () => {
    expect(await fake().push.state()).toBe("off");
    expect(await fake({ permission: "granted" }).push.state()).toBe("off");
    expect(await fake({ permission: "granted", subscribed: null }).push.state()).toBe("on");
    expect(await fake({ permission: "denied" }).push.state()).toBe("denied");
  });

  test("not supported, not registered (development), or iPhone in the browser", async () => {
    const f = fake();
    f.state.registered = false;
    expect(await f.push.state()).toBe("unsupported");
    f.state.supported = false;
    expect(await f.push.state()).toBe("unsupported");
    // Safari has no PushManager outside the Home Screen: the hint wins.
    f.state.ios = true;
    expect(await f.push.state()).toBe("ios-install");
  });

  test("an iPad that calls itself a Mac is still iOS", () => {
    expect(isIos({ userAgent: "Mozilla/5.0 (iPhone)", platform: "iPhone", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });
});

describe("enable", () => {
  test("asks for permission within the call, subscribes with the server key and sends it", async () => {
    const f = fake();
    const result = f.push.enable();
    expect(f.done).toEqual(["ask"]);
    expect(await result).toBe("on");
    expect(f.done).toEqual(["ask", "registration", "GET /api/push/key", "subscribe true true", POST]);
  });

  test("a refused or dismissed request does nothing else", async () => {
    for (const [answer, state] of [["denied", "denied"], ["default", "off"]] as const) {
      const f = fake({ answer });
      expect(await f.push.enable()).toBe(state);
      expect(f.done).toEqual(["ask"]);
    }
  });

  test("a failed send leaves it off, on this device too", async () => {
    const f = fake();
    f.state.status = 500;
    await expect(f.push.enable()).rejects.toThrow();
    expect(f.subscribed()).toBe(false);
    f.state.offline = true;
    await expect(f.push.enable()).rejects.toThrow();
    expect(await f.push.state()).toBe("off");
  });
});

describe("disable", () => {
  test("removes it on the server and on the device, also offline", async () => {
    for (const offline of [false, true]) {
      const f = fake({ permission: "granted", subscribed: keyBytes.buffer });
      f.state.offline = offline;
      expect(await f.push.disable()).toBe("off");
      expect(f.done).toEqual(["registration", DELETE, "unsubscribe"]);
      expect(f.subscribed()).toBe(false);
    }
  });
});

describe("resync at app start", () => {
  test("sends the same subscription again", async () => {
    const f = fake({ permission: "granted", subscribed: keyBytes.buffer });
    await f.push.resync();
    expect(f.done).toEqual(["registration", "GET /api/push/key", POST]);
  });

  test("subscribes anew when the server key changed", async () => {
    const f = fake({ permission: "granted", subscribed: new Uint8Array(65).buffer });
    await f.push.resync();
    expect(f.done).toEqual(["registration", "GET /api/push/key", "unsubscribe", "subscribe true true", POST]);
  });

  test("never asks, never subscribes a device that is off, and fails quietly", async () => {
    for (const f of [fake(), fake({ permission: "granted" }), fake({ permission: "denied", subscribed: null })]) {
      await f.push.resync();
      expect(f.done.filter((d) => d !== "registration")).toEqual([]);
    }
    const offline = fake({ permission: "granted", subscribed: null });
    offline.state.offline = true;
    await offline.push.resync();
    expect(offline.subscribed()).toBe(true);
  });

  test("a tap made meanwhile comes after it", async () => {
    const f = fake({ permission: "granted", subscribed: keyBytes.buffer });
    const resync = f.push.resync();
    const off = f.push.disable();
    await Promise.all([resync, off]);
    expect(f.done.filter((d) => d.endsWith("subscription"))).toEqual([POST, DELETE]);
    expect(f.subscribed()).toBe(false);
  });
});

describe("the time", () => {
  test("is read from and sent to the server for this device", async () => {
    const f = fake({ permission: "granted", subscribed: null });
    f.env.fetch = async (url, init) => {
      f.done.push(`${init?.method ?? "GET"} ${url}`);
      return url.includes("/time") && !init?.method ? Response.json({ time: "18:30" }) : new Response(null, { status: 204 });
    };
    const push = createPush(f.env);
    expect(await push.time()).toBe("18:30");
    await push.setTime("07:15");
    expect(f.done.filter((d) => d.includes("/time"))).toEqual([
      "GET /api/push/time?endpoint=https%3A%2F%2Fpush.invalid%2Fdevice",
      "PUT /api/push/time",
    ]);
  });

  test("is null with no subscription or server, and a refusal rejects", async () => {
    expect(await fake().push.time()).toBeNull();
    const offline = fake({ permission: "granted", subscribed: null });
    offline.state.offline = true;
    expect(await offline.push.time()).toBeNull();
    await expect(offline.push.setTime("07:15")).rejects.toThrow();
  });
});

describe("the switch", () => {
  const view = (props: Partial<PushSwitchProps>) => {
    const tree = <PushSwitch state="off" busy={false} failure={null} onToggle={() => {}} {...props} />;
    const toggle = collectNodes(tree).find((n) => n.props.role === "switch")!;
    return { toggle: toggle.props, text: textContent(tree) };
  };

  test("on and off can be tapped", () => {
    expect(view({}).toggle).toMatchObject({ "aria-checked": false, disabled: false });
    expect(view({ state: "on" }).toggle).toMatchObject({ "aria-checked": true, disabled: false });
    expect(view({}).text).toBe("Notifica giornalieraUna al giorno, solo se c'è qualcosa da fare o da consumare");
  });

  test("the time field shows only when it is on and the time is known", () => {
    const has = (props: Partial<PushSwitchProps>) => collectNodes(<PushSwitch state="off" busy={false} failure={null} onToggle={() => {}} onTime={() => {}} {...props} />).some((n) => n.type === "input");
    expect(has({ state: "on", time: "09:00" })).toBe(true);
    expect(has({ state: "on", time: null })).toBe(false);
    expect(has({ state: "off", time: "09:00" })).toBe(false);
  });

  test("the other states are disabled and say why", () => {
    for (const [state, words] of [
      ["denied", "impostazioni"],
      ["unsupported", "non supporta"],
      ["ios-install", "Aggiungi Tamia alla schermata Home per ricevere le notifiche"],
    ] as const) {
      expect(view({ state }).toggle.disabled).toBe(true);
      expect(view({ state }).text).toContain(words);
    }
    expect(view({ state: null }).toggle).toMatchObject({ disabled: true, "aria-busy": true });
    expect(view({ busy: true }).toggle).toMatchObject({ disabled: true, "aria-busy": true });
    expect(view({ failure: "Non sono riuscito" }).text).toContain("Non sono riuscito");
  });
});
