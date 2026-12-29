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
});
