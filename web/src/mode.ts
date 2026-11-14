import { nearestPlace } from "@tamia/domain";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Store } from "./store/index.ts";

/** "home" or the id of the place whose Store mode is open. */
export type Mode = "home" | { placeId: string };

const GPS_TIMEOUT_MS = 10_000;

/** A detection that arrives later than this after the app opened never changes the screen by itself. */
export const AUTO_SWITCH_WINDOW_MS = 5_000;

/** One position reading; null when denied, unavailable or too slow. */
export function readPosition(): Promise<{ lat: number; lon: number } | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: GPS_TIMEOUT_MS, maximumAge: 60_000 },
    );
  });
}

/** Switch on its own only when the result is quick and the user has not touched anything; otherwise offer it. */
export function detectionOutcome(elapsedMs: number, interacted: boolean): "switch" | "suggest" {
  return elapsedMs <= AUTO_SWITCH_WINDOW_MS && !interacted ? "switch" : "suggest";
}

export interface ModeState {
  mode: Mode;
  /** Manual choice: always wins over detection. */
  setMode(mode: Mode): void;
  /** Place detected too late to switch to without asking, while no choice was made. */
  suggestion: { placeId: string; name: string } | null;
  openSuggestion(): void;
  dismissSuggestion(): void;
}

/**
 * Current mode. The position is read once at app open (no watching) and decided as soon as the store
 * has places, without waiting for the full sync. Never moves the user mid-action: see `detectionOutcome`.
 */
export function useMode(store: Store): ModeState {
  const [mode, setModeState] = useState<Mode>("home");
  const [suggestion, setSuggestion] = useState<ModeState["suggestion"]>(null);
  const interacted = useRef(false);

  useEffect(() => {
    const openedAt = Date.now();
    const touch = () => {
      interacted.current = true;
    };
    const events = ["pointerdown", "keydown", "hashchange"] as const;
    for (const e of events) window.addEventListener(e, touch, { capture: true });
    let position: { lat: number; lon: number } | null | undefined;
    let done = false;
    let unsubscribe = () => {};

    const decide = () => {
      if (done || position === undefined) return;
      if (position === null) {
        done = true;
        return;
      }
      const domain = store.getState().domain;
      if (domain.places.size === 0) return; // wait for the places to arrive
      done = true;
      unsubscribe();
      const place = nearestPlace(domain, position);
      if (!place) return;
      if (detectionOutcome(Date.now() - openedAt, interacted.current) === "switch") setModeState({ placeId: place.id });
      else setSuggestion({ placeId: place.id, name: place.name });
    };

    unsubscribe = store.subscribe(decide);
    void readPosition().then((p) => {
      position = p;
      decide();
    });
    return () => {
      done = true;
      unsubscribe();
      for (const e of events) window.removeEventListener(e, touch, { capture: true });
    };
  }, []);

  const setMode = (next: Mode) => {
    interacted.current = true;
    setSuggestion(null);
    setModeState(next);
  };
  return {
    mode,
    setMode,
    suggestion,
    openSuggestion: () => suggestion && setMode({ placeId: suggestion.placeId }),
    dismissSuggestion: () => setSuggestion(null),
  };
}
