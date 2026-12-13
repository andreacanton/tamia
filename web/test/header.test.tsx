/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { AppHeader, storeBannerText, syncPillState } from "../src/components/app-header.tsx";
import { RecentlyCheckedView, restoreCheckedItem } from "../src/components/recently-checked-sheet.tsx";
import { recentlyChecked, type Place } from "@tamia/domain";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

function collectNodes(node: unknown, out: VNode<Record<string, unknown>>[] = []): VNode<Record<string, unknown>>[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, out);
    return out;
  }
  const vnode = node as VNode<Record<string, unknown>>;
  if (typeof vnode.type === "function") {
    const rendered = (vnode.type as (props: Record<string, unknown>) => unknown)(vnode.props ?? {});
    collectNodes(rendered, out);
    return out;
  }
  if (typeof vnode.type === "string") {
    out.push(vnode);
  }
  const children = (vnode.props as { children?: unknown } | undefined)?.children;
  if (children !== undefined) collectNodes(children, out);
  return out;
}

function textContent(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (typeof node === "object") {
    const vnode = node as VNode<Record<string, unknown>>;
    return textContent((vnode.props as { children?: unknown } | undefined)?.children);
  }
  return "";
}

describe("syncPillState", () => {
  test("maps idle, syncing, offline, and error states", () => {
    expect(syncPillState("idle", 0)).toEqual({ label: "Sincronizzato", tone: "ok" });
    expect(syncPillState("syncing", 2)).toEqual({ label: "Sincronizzo…", tone: "syncing" });
    expect(syncPillState("idle", 3)).toEqual({ label: "Offline · 3", tone: "offline" });
    expect(syncPillState("error", 0)).toEqual({ label: "Errore sync", tone: "error" });
  });
});

describe("storeBannerText", () => {
  const storePlace: Place = { id: "p1", name: "Supermercato Nord", kind: "store", radius: 120, position: null, favorite: false };
  const otherPlace: Place = { id: "p2", name: "Farmacia Centro", kind: "other", radius: 100, position: null, favorite: false };

  test("formats store and non-store place context banner copy", () => {
    expect(storeBannerText(storePlace, false)).toBe("Modalità Negozio · Supermercato Nord · Ordine percorso");
    expect(storeBannerText(storePlace, true)).toBe("Modalità Negozio · Supermercato Nord (GPS) · Ordine percorso");
    expect(storeBannerText(otherPlace, false)).toBe("Farmacia Centro · Promemoria del luogo");
  });
});

describe("AppHeader", () => {
  const places: Place[] = [
    { id: "p1", name: "Bottega Alfa", kind: "store", radius: 100, position: null, favorite: false },
    { id: "p2", name: "Mercato Beta", kind: "store", radius: 150, position: null, favorite: false },
  ];

  test("renders brand, sync pill, history badge, Luoghi link, mode chips, and hides banner in home mode", () => {
    let synced = false;
    let openedHistory = false;
    let selectedMode: unknown = null;

    const tree = AppHeader({
      mode: "home",
      places,
      syncStatus: "idle",
      pendingCount: 2,
      recentCount: 4,
      detectedPlaceId: "p2",
      onSync: () => {
        synced = true;
      },
      onOpenHistory: () => {
        openedHistory = true;
      },
      onSelectMode: (m) => {
        selectedMode = m;
      },
    });

    const nodes = collectNodes(tree);
    expect(nodes.some((n) => n.type === "h1" && textContent(n) === "Tamia")).toBe(true);

    const syncBtn = nodes.find((n) => n.type === "button" && textContent(n).includes("Offline · 2"));
    expect(syncBtn).toBeDefined();
    (syncBtn!.props.onClick as () => void)();
    expect(synced).toBe(true);

    const historyBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Spuntati di recente");
    expect(historyBtn).toBeDefined();
    expect(textContent(historyBtn)).toContain("4");
    (historyBtn!.props.onClick as () => void)();
    expect(openedHistory).toBe(true);

    const luoghiLink = nodes.find((n) => n.type === "a" && n.props.href === "#/luoghi");
    expect(luoghiLink).toBeDefined();
    expect(textContent(luoghiLink)).toContain("Luoghi");

    const casaChip = nodes.find((n) => n.type === "button" && textContent(n).includes("Casa"));
    const betaChip = nodes.find((n) => n.type === "button" && textContent(n).includes("Mercato Beta"));
    expect(casaChip?.props["aria-pressed"]).toBe(true);
    expect(betaChip?.props["aria-pressed"]).toBe(false);
    (betaChip!.props.onClick as () => void)();
    expect(selectedMode).toEqual({ placeId: "p2" });

    const backHome = nodes.find((n) => n.type === "button" && textContent(n) === "Torna a Casa");
    expect(backHome).toBeUndefined();
  });

  test("renders Store context banner with Torna a Casa when a place is active", () => {
    let selectedMode: unknown = null;
    const tree = AppHeader({
      mode: { placeId: "p1" },
      places,
      syncStatus: "idle",
      pendingCount: 0,
      recentCount: 0,
      detectedPlaceId: null,
      onSync: () => {},
      onOpenHistory: () => {},
      onSelectMode: (m) => {
        selectedMode = m;
      },
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Modalità Negozio · Bottega Alfa · Ordine percorso");
    const badge = nodes.find((n) => n.props.class === "history-badge");
    expect(badge).toBeUndefined();

    const backHome = nodes.find((n) => n.type === "button" && textContent(n) === "Torna a Casa");
    expect(backHome).toBeDefined();
    (backHome!.props.onClick as () => void)();
    expect(selectedMode).toBe("home");
  });
});

describe("RecentlyCheckedSheet", () => {
  test("renders empty message when there are no checked items", () => {
    const tree = RecentlyCheckedView({
      entries: [],
      onClose: () => {},
      onRestore: () => {},
    });
    expect(textContent(tree)).toContain("Nessun articolo spuntato di recente.");
  });

  test("renders entries and restores checked items back to their previous state", async () => {
    const store = createStore({
      clientId: "c1",
      transport: noopTransport,
      persistence: createMemoryPersistence(),
    });
    await store.start();
    store.dispatch({ type: "add", text: "Farina di prova" });
    store.dispatch({ type: "addPlace", name: "Emporio Test", kind: "store", radius: 100, position: null });
    const state1 = store.getState().domain;
    const item = [...state1.items.values()].find((i) => i.name === "Farina di prova")!;
    const place = [...state1.places.values()].find((p) => p.name === "Emporio Test")!;
    store.dispatch({
      type: "setPrice",
      itemId: item.id,
      placeId: place.id,
      amountCents: 145,
      quantity: 1,
      quantityUnit: "piece",
      offer: false,
      observedOn: "2026-11-29",
    });
    store.dispatch({ type: "check", itemId: item.id });

    const recent = recentlyChecked(store.getState().log, 30);
    expect(recent).toHaveLength(1);
    expect(store.getState().domain.items.get(item.id)?.state).toBe("catalog");

    let restoredCalled = false;
    const tree = RecentlyCheckedView({
      entries: [
        {
          event: recent[0]!,
          itemName: item.name,
          meta: "Emporio Test · 1,45 €/kg",
        },
      ],
      onClose: () => {},
      onRestore: () => {
        restoredCalled = true;
      },
    });

    const nodes = collectNodes(tree);
    expect(textContent(tree)).toContain("Farina di prova");
    expect(textContent(tree)).toContain("Emporio Test · 1,45 €/kg");
    const restoreBtn = nodes.find((n) => n.type === "button" && textContent(n) === "Ripristina");
    expect(restoreBtn).toBeDefined();
    (restoreBtn!.props.onClick as () => void)();
    expect(restoredCalled).toBe(true);

    restoreCheckedItem(store, item.id, recent[0]!);
    expect(store.getState().domain.items.get(item.id)?.state).toBe("needed");
    expect(recentlyChecked(store.getState().log, 30)).toHaveLength(0);
  });
});
