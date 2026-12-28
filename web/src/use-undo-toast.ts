import type { DomainEvent } from "@tamia/domain";
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore, type Store } from "./store/index.ts";

const TOAST_MS = 5000;

/** A second button of the toast, before "Annulla". */
export interface ToastAction {
  label: string;
  run(): void;
}

export type OfferUndo = (label: string, events: readonly DomainEvent[], action?: ToastAction) => void;

export interface UndoToast {
  action?: ToastAction;
  label: string;
  /** What "Annulla" undoes: exactly the events of the dispatch the toast describes. */
  events: readonly DomainEvent[];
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
  function offer(label: string, events: readonly DomainEvent[], action?: ToastAction) {
    clearTimeout(timer.current);
    if (events.length === 0) return setToast(null);
    setToast({ label, events, action, at: store.getState().dispatchCount });
    timer.current = setTimeout(() => setToast(null), TOAST_MS);
  }

  function undo() {
    if (!toast) return;
    store.undo(toast.events);
    hide();
  }

  return { toast: toast && toast.at === dispatchCount ? toast : null, offer, undo, hide };
}
