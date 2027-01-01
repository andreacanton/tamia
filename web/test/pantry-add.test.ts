import { describe, expect, test } from "bun:test";
import { itemForPantry } from "../src/components/pantry-add.tsx";
import { createMemoryPersistence, createStore, type Transport } from "../src/store/index.ts";

const noopTransport: Transport = {
  push: async () => {},
  pull: async () => ({ events: [], seq: 0, more: false }),
};
const setup = () => createStore({ clientId: "c1", transport: noopTransport, persistence: createMemoryPersistence() });

describe("itemForPantry", () => {
  test("a new name makes an item in the catalog, not on the list", () => {
    const store = setup();
    const id = itemForPantry(store, "Marmellata");
    expect(store.getState().domain.items.get(id)).toMatchObject({ name: "Marmellata", state: "catalog" });
  });

  test("a name that exists, in any case, gives that item back and changes nothing", () => {
    const store = setup();
    const id = store.dispatch({ type: "add", text: "Yogurt" })[0]!.entityId;
    expect(itemForPantry(store, "yogurt")).toBe(id);
    expect(store.getState().domain.items.get(id)!.state).toBe("needed");
    expect(store.getState().domain.items.size).toBe(1);
  });

  test("a name the quick add takes for the same one leaves the item on the list, with its quantity", () => {
    const store = setup();
    const id = store.dispatch({ type: "add", text: "Caffè x2" })[0]!.entityId;
    for (const typed of ["caffe", "Caffè x3", "  caffè  "]) expect(itemForPantry(store, typed)).toBe(id);
    expect(store.getState().domain.items.get(id)).toMatchObject({ state: "needed", quantity: "2" });
  });

  test("the name of a memo is refused and the memo stays", () => {
    const store = setup();
    const id = store.dispatch({ type: "add", text: "Pulire i filtri", as: "reminder" })[0]!.entityId;
    expect(() => itemForPantry(store, "pulire i filtri")).toThrow("C'è già un promemoria con questo nome.");
    expect(store.getState().domain.items.get(id)!.state).toBe("reminder");
  });
});
