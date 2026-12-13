/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import { MAX_TEXT, type Place } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { alphabeticalPlaces, PlacesView, savePlace, togglePlaceFavorite } from "../src/screens/places.tsx";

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
    if (typeof vnode.type === "function") {
      return textContent((vnode.type as (props: Record<string, unknown>) => unknown)(vnode.props ?? {}));
    }
    return textContent((vnode.props as { children?: unknown } | undefined)?.children);
  }
  return "";
}

const gpsPlace: Place = {
  id: "p1",
  name: "Bottega Alfa",
  kind: "store",
  radius: 120,
  position: { lat: 45.4512, lon: 10.8753 },
  favorite: false,
};

const manualPlace: Place = {
  id: "p2",
  name: "Farmacia Centro",
  kind: "other",
  radius: 100,
  position: null,
  favorite: false,
};

const favoritePlace: Place = {
  id: "p3",
  name: "Mercato Gamma",
  kind: "store",
  radius: 80,
  position: { lat: 45.4601, lon: 10.8812 },
  favorite: true,
};

describe("PlacesView", () => {
  test("renders header subtitle, place cards with star toggle and GPS/Manuale badges, and triggers add/edit/favorite", () => {
    let added = false;
    const edited: string[] = [];
    const toggled: Array<[string, boolean]> = [];

    const tree = PlacesView({
      places: [gpsPlace, manualPlace, favoritePlace],
      onAdd: () => {
        added = true;
      },
      onEdit: (id) => {
        edited.push(id);
      },
      onToggleFavorite: (id, favorite) => {
        toggled.push([id, favorite]);
      },
    });

    const text = textContent(tree);
    expect(text).toContain("Luoghi");
    expect(text).toContain("3 luoghi · 2 con GPS attivo");
    expect(text).toContain("Bottega Alfa");
    expect(text).toContain("Negozio");
    expect(text).toContain("GPS · 120 m");
    expect(text).toContain("Farmacia Centro");
    expect(text).toContain("Altro");
    expect(text).toContain("Manuale");
    expect(text).toContain("Mercato Gamma");

    const nodes = collectNodes(tree);
    const addBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Aggiungi luogo");
    expect(addBtn).toBeDefined();
    (addBtn!.props.onClick as () => void)();
    expect(added).toBe(true);

    const cardButtons = nodes.filter(
      (n) => n.type === "button" && String(n.props.class ?? "").includes("place-card-main"),
    );
    expect(cardButtons).toHaveLength(3);

    const starButtons = nodes.filter(
      (n) => n.type === "button" && String(n.props.class ?? "").includes("place-favorite-btn"),
    );
    expect(starButtons).toHaveLength(3);
    expect(starButtons.map((b) => b.props["aria-pressed"])).toEqual([false, false, true]);

    (starButtons[0]!.props.onClick as () => void)();
    (starButtons[2]!.props.onClick as () => void)();
    expect(toggled).toEqual([
      ["p1", true],
      ["p3", false],
    ]);

    (cardButtons[1]!.props.onClick as () => void)();
    expect(edited).toEqual(["p2"]);
  });

  test("renders empty state when there are no places", () => {
    const tree = PlacesView({
      places: [],
      onAdd: () => {},
      onEdit: () => {},
      onToggleFavorite: () => {},
    });
    const text = textContent(tree);
    expect(text).toContain("0 luoghi · 0 con GPS attivo");
    expect(text).toContain("Nessun luogo.");
  });
});

describe("alphabeticalPlaces", () => {
  test("sorts by Italian collation whether or not places are favorite", () => {
    const places = alphabeticalPlaces([favoritePlace, manualPlace, gpsPlace]);
    expect(places.map((p) => p.name)).toEqual(["Bottega Alfa", "Farmacia Centro", "Mercato Gamma"]);
    expect(places.map((p) => p.favorite)).toEqual([false, false, true]);
  });

  test("breaks name ties by id", () => {
    const places = alphabeticalPlaces([
      { ...gpsPlace, id: "p9", name: "Emporio Delta" },
      { ...gpsPlace, id: "p4", name: "Emporio Delta" },
    ]);
    expect(places.map((p) => p.id)).toEqual(["p4", "p9"]);
  });
});

describe("togglePlaceFavorite", () => {
  test("dispatches editPlace with favorite immediately", async () => {
    const store = createStore({
      clientId: "test-client",
      transport: noopTransport,
      persistence: createMemoryPersistence(),
    });
    await store.start();
    savePlace(store, {
      name: "Emporio Zeta",
      kind: "store",
      radius: "100",
      favorite: false,
      lat: "",
      lon: "",
    });
    const created = [...store.getState().domain.places.values()].find((p) => p.name === "Emporio Zeta")!;
    expect(created.favorite).toBe(false);

    togglePlaceFavorite(store, created.id, true);
    expect(store.getState().domain.places.get(created.id)!.favorite).toBe(true);

    togglePlaceFavorite(store, created.id, false);
    expect(store.getState().domain.places.get(created.id)!.favorite).toBe(false);
  });
});

describe("savePlace", () => {
  test("validates coordinates and dispatches addPlace / editPlace", async () => {
    const store = createStore({
      clientId: "test-client",
      transport: noopTransport,
      persistence: createMemoryPersistence(),
    });
    await store.start();

    const badCoords = savePlace(store, {
      name: "Mercato Beta",
      kind: "store",
      radius: "100",
      favorite: false,
      lat: "999",
      lon: "10.5",
    });
    expect(badCoords.ok).toBe(false);

    const added = savePlace(store, {
      name: "Mercato Beta",
      kind: "store",
      radius: "150",
      favorite: true,
      lat: "45,451200",
      lon: "10,875300",
    });
    expect(added).toEqual({ ok: true });

    const created = [...store.getState().domain.places.values()].find((p) => p.name === "Mercato Beta");
    expect(created).toBeDefined();
    expect(created!.radius).toBe(150);
    expect(created!.favorite).toBe(true);
    expect(created!.position).toEqual({ lat: 45.4512, lon: 10.8753 });

    const edited = savePlace(store, {
      place: created,
      name: "Mercato Beta",
      kind: "other",
      radius: "200",
      favorite: false,
      lat: "",
      lon: "",
    });
    expect(edited).toEqual({ ok: true });
    const updated = store.getState().domain.places.get(created!.id)!;
    expect(updated.kind).toBe("other");
    expect(updated.radius).toBe(200);
    expect(updated.favorite).toBe(false);
    expect(updated.position).toBeNull();

    const tooLong = savePlace(store, {
      name: "N".repeat(MAX_TEXT + 1),
      kind: "store",
      radius: "100",
      favorite: false,
      lat: "",
      lon: "",
    });
    expect(tooLong.ok).toBe(false);
  });
});
