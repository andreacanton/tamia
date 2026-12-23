/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import { collectNodes, textContent } from "./vnode.ts";
import { MAX_TEXT, type Place } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { alphabeticalPlaces, PlacesHeader, PlacesView, normalizeRadii, savePlace, togglePlaceFavorite } from "../src/screens/places.tsx";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};

const gpsPlace: Place = {
  id: "p1",
  name: "Bottega Alfa",
 
  radius: 120,
  position: { lat: 45.4512, lon: 10.8753 },
  favorite: false,
};

const manualPlace: Place = {
  id: "p2",
  name: "Farmacia Centro",
 
  radius: 100,
  position: null,
  favorite: false,
};

const favoritePlace: Place = {
  id: "p3",
  name: "Mercato Gamma",
 
  radius: 80,
  position: { lat: 45.4601, lon: 10.8812 },
  favorite: true,
};

describe("PlacesHeader", () => {
  test("shows back to Home, title, counts and the add button", () => {
    let added = false;
    const tree = PlacesHeader({
      places: [gpsPlace, manualPlace, favoritePlace],
      onAdd: () => {
        added = true;
      },
    });
    const text = textContent(tree);
    expect(text).toContain("Luoghi");
    expect(text).toContain("3 luoghi · 2 con GPS attivo");
    const nodes = collectNodes(tree);
    const back = nodes.find((n) => n.type === "a" && n.props["aria-label"] === "Torna a Casa");
    expect(back?.props.href).toBe("#/");
    const addBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Aggiungi luogo");
    (addBtn!.props.onClick as () => void)();
    expect(added).toBe(true);
    expect(textContent(PlacesHeader({ places: [], onAdd: () => {} }))).toContain("0 luoghi · 0 con GPS attivo");
  });
});

describe("PlacesView", () => {
  test("renders place cards with star toggle and GPS/Manuale badge, no kind, and triggers edit/favorite", () => {
    const edited: string[] = [];
    const toggled: Array<[string, boolean]> = [];

    const tree = PlacesView({
      places: [gpsPlace, manualPlace, favoritePlace],
      onEdit: (id) => {
        edited.push(id);
      },
      onToggleFavorite: (id, favorite) => {
        toggled.push([id, favorite]);
      },
    });

    const text = textContent(tree);
    expect(text).toContain("Bottega Alfa");
    expect(text).toContain("GPS · 120 m");
    expect(text).toContain("Farmacia Centro");
    expect(text).not.toContain("Manuale");
    expect(text).toContain("Mercato Gamma");
    expect(text).not.toContain("Negozio");
    expect(text).not.toContain("Altro");
    expect(text).not.toContain("La stella mette");

    const nodes = collectNodes(tree);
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
    const tree = PlacesView({ places: [], onEdit: () => {}, onToggleFavorite: () => {} });
    expect(textContent(tree)).toContain("Nessun luogo.");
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
     
      radius: 100,
      favorite: false,
      position: null,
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
  test("dispatches addPlace / editPlace with the draft position", async () => {
    const store = createStore({
      clientId: "test-client",
      transport: noopTransport,
      persistence: createMemoryPersistence(),
    });
    await store.start();

    const added = savePlace(store, {
      name: "Mercato Beta",
      radius: 150,
      favorite: true,
      position: { lat: 45.4512, lon: 10.8753 },
    });
    expect(added).toEqual({ ok: true });

    const created = [...store.getState().domain.places.values()].find((p) => p.name === "Mercato Beta");
    expect(created).toBeDefined();
    expect(created!.radius).toBe(150);
    expect(created!.favorite).toBe(true);
    expect(created!.position).toEqual({ lat: 45.4512, lon: 10.8753 });

    const edited = savePlace(store, { place: created, name: "Mercato Beta", radius: 200, favorite: false, position: null });
    expect(edited).toEqual({ ok: true });
    const updated = store.getState().domain.places.get(created!.id)!;
    expect(updated).not.toHaveProperty("kind");
    expect(updated.radius).toBe(200);
    expect(updated.favorite).toBe(false);
    expect(updated.position).toBeNull();

    const tooLong = savePlace(store, { name: "N".repeat(MAX_TEXT + 1), radius: 100, favorite: false, position: null });
    expect(tooLong.ok).toBe(false);
  });
});

describe("normalizeRadii", () => {
  const newStore = async () => {
    const store = createStore({ clientId: "test-client", transport: noopTransport, persistence: createMemoryPersistence() });
    await store.start();
    return store;
  };
  const radii = (store: Awaited<ReturnType<typeof newStore>>) =>
    [...store.getState().domain.places.values()].map((p) => [p.name, p.radius]).sort();

  test("moves radii off the steps to the nearest one, ties to the smaller, and does nothing the second time", async () => {
    const store = await newStore();
    for (const [name, radius] of [["Alfa", 300], ["Beta", 125], ["Gamma", 100], ["Delta", 60]] as const) {
      savePlace(store, { name, radius, favorite: false, position: null });
    }
    expect(normalizeRadii(store)).toBe(3);
    expect(radii(store)).toEqual([["Alfa", 200], ["Beta", 100], ["Delta", 50], ["Gamma", 100]]);
    const events = store.getState().log.length;
    expect(normalizeRadii(store)).toBe(0);
    expect(store.getState().log.length).toBe(events);
  });

  test("writes nothing without places", async () => {
    const store = await newStore();
    expect(normalizeRadii(store)).toBe(0);
    expect(store.getState().log).toHaveLength(0);
  });
});
