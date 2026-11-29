/** @jsxImportSource preact */
import { describe, expect, test } from "bun:test";
import type { VNode } from "preact";
import type { Place } from "@tamia/domain";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";
import { MapPicker } from "../src/components/map-picker.tsx";
import { PlacesView, PlaceSheetView, savePlace } from "../src/screens/places.tsx";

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
    if ((vnode.type as unknown) === MapPicker) {
      out.push(vnode);
      return out;
    }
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
      if ((vnode.type as unknown) === MapPicker) return "";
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
};

const manualPlace: Place = {
  id: "p2",
  name: "Farmacia Centro",
  kind: "other",
  radius: 100,
  position: null,
};

describe("PlacesView", () => {
  test("renders header subtitle, place cards with GPS and Manuale badges, and triggers add/edit", () => {
    let added = false;
    const edited: string[] = [];

    const tree = PlacesView({
      places: [gpsPlace, manualPlace],
      onAdd: () => {
        added = true;
      },
      onEdit: (id) => {
        edited.push(id);
      },
    });

    const text = textContent(tree);
    expect(text).toContain("Luoghi");
    expect(text).toContain("2 luoghi · 1 con GPS attivo");
    expect(text).toContain("Bottega Alfa");
    expect(text).toContain("Negozio");
    expect(text).toContain("GPS · 120 m");
    expect(text).toContain("Farmacia Centro");
    expect(text).toContain("Altro");
    expect(text).toContain("Manuale");

    const nodes = collectNodes(tree);
    const addBtn = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "Aggiungi luogo");
    expect(addBtn).toBeDefined();
    (addBtn!.props.onClick as () => void)();
    expect(added).toBe(true);

    const cardButtons = nodes.filter((n) => n.type === "button" && String(n.props.class ?? "").includes("place-card"));
    expect(cardButtons).toHaveLength(2);
    (cardButtons[1]!.props.onClick as () => void)();
    expect(edited).toEqual(["p2"]);
  });

  test("renders empty state when there are no places", () => {
    const tree = PlacesView({
      places: [],
      onAdd: () => {},
      onEdit: () => {},
    });
    const text = textContent(tree);
    expect(text).toContain("0 luoghi · 0 con GPS attivo");
    expect(text).toContain("Nessun luogo.");
  });
});

describe("PlaceSheetView", () => {
  test("renders bottom sheet fields, geolocation actions, and switches to MapPicker when picking", () => {
    let picked = false;
    const baseProps = {
      place: gpsPlace,
      name: gpsPlace.name,
      kind: gpsPlace.kind,
      radius: String(gpsPlace.radius),
      lat: "45.4512",
      lon: "10.8753",
      error: null,
      locating: false,
      picking: false,
      onName: () => {},
      onKind: () => {},
      onRadius: () => {},
      onLat: () => {},
      onLon: () => {},
      onUsePosition: () => {},
      onStartPicking: () => {
        picked = true;
      },
      onPickMap: () => {},
      onCancelMap: () => {},
      onSubmit: () => {},
      onClose: () => {},
    };

    const closedMapTree = PlaceSheetView(baseProps);
    const closedNodes = collectNodes(closedMapTree);
    const dialog = closedNodes.find((n) => n.props.role === "dialog");
    expect(dialog).toBeDefined();
    expect(String(dialog!.props.class ?? "")).toContain("bottom-sheet");
    expect(textContent(closedMapTree)).toContain("Modifica · Bottega Alfa");
    expect(closedNodes.some((n) => (n.type as unknown) === MapPicker)).toBe(false);

    const mapBtn = closedNodes.find((n) => n.type === "button" && textContent(n).includes("Scegli sulla mappa"));
    expect(mapBtn).toBeDefined();
    (mapBtn!.props.onClick as () => void)();
    expect(picked).toBe(true);

    const openMapTree = PlaceSheetView({ ...baseProps, picking: true });
    const openNodes = collectNodes(openMapTree);
    const picker = openNodes.find((n) => (n.type as unknown) === MapPicker);
    expect(picker).toBeDefined();
    expect(picker!.props.radius).toBe(120);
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
      lat: "999",
      lon: "10.5",
    });
    expect(badCoords.ok).toBe(false);

    const added = savePlace(store, {
      name: "Mercato Beta",
      kind: "store",
      radius: "150",
      lat: "45,451200",
      lon: "10,875300",
    });
    expect(added).toEqual({ ok: true });

    const created = [...store.getState().domain.places.values()].find((p) => p.name === "Mercato Beta");
    expect(created).toBeDefined();
    expect(created!.radius).toBe(150);
    expect(created!.position).toEqual({ lat: 45.4512, lon: 10.8753 });

    const edited = savePlace(store, {
      place: created,
      name: "Mercato Beta",
      kind: "other",
      radius: "200",
      lat: "",
      lon: "",
    });
    expect(edited).toEqual({ ok: true });
    const updated = store.getState().domain.places.get(created!.id)!;
    expect(updated.kind).toBe("other");
    expect(updated.radius).toBe(200);
    expect(updated.position).toBeNull();
  });
});
