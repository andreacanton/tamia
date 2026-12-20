import type { DomainEvent } from "@tamia/domain";
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore, type Store } from "./store/index.ts";

const TOAST_MS = 5000;

export interface UndoToast {
  label: string;
  /** What "Annulla" undoes: exactly the events of the dispatch the toast describes. */
  events: readonly DomainEvent[];
  /** Runs after a successful undo (Store mode takes the visit count back). */
  onUndo?: () => void;
  /** The store's dispatch count right after that dispatch. */
  at: number;
}

/**
 * The "Annulla" toast. It belongs to one dispatch: any later dispatch (quick add, "Rimetti", a price,
 * an edit...) makes it stale and it disappears, so "Annulla" never undoes something else than it names.
 */
export function useUndoToast(store: Store) {
  const { dispatchCount } = useStore(store);
  const [toast, setToast] = useState<UndoToast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hide = () => {
    clearTimeout(timer.current);
    setToast(null);
  };

  /** Shows the toast for `events`, the result of the dispatch just made. Nothing to undo shows nothing. */
  function offer(label: string, events: readonly DomainEvent[], onUndo?: () => void) {
    clearTimeout(timer.current);
    if (events.length === 0) return setToast(null);
    setToast({ label, events, onUndo, at: store.getState().dispatchCount });
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  function undo() {
    if (!toast) return;
    if (store.undo(toast.events).length > 0) toast.onUndo?.();
    hide();
  }

  return { toast: toast && toast.at === dispatchCount ? toast : null, offer, undo, hide };
}
