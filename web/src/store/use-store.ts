import { useEffect, useState } from "preact/hooks";
import type { Store } from "./store.ts";
import type { StoreState } from "./types.ts";

/** The store's current state; the component renders again after every change. */
export function useStore(store: Store): StoreState {
  const [state, setState] = useState(store.getState());
  useEffect(() => {
    setState(store.getState());
    return store.subscribe(() => setState(store.getState()));
  }, [store]);
  return state;
}
