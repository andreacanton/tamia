import { nearestPlace, type Place, type Position } from "@tamia/domain";
import { useEffect, useRef, useState } from "preact/hooks";
import { useStore, type Store, type StoreState } from "./store/index.ts";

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

/**
 * The place at `position`, null when there is none, undefined when it is too early to tell. A first sync brings
 * the places in several parts, so a place not found is final only once `synced`; with no places at all, keep waiting.
 */
export function detectPlace({ domain, synced }: Pick<StoreState, "domain" | "synced">, position: Position): Place | null | undefined {
  return nearestPlace(domain, position) ?? (synced && domain.places.size > 0 ? null : undefined);
}

/** How long an offer of the GPS (switched or suggested) stays on screen. */
export const OFFER_MS = 8_000;

interface DetectedPlace {
  placeId: string;
  name: string;
}

export interface ModeState {
  mode: Mode;
  /** Manual choice: always wins over detection. */
  setMode(mode: Mode): void;
  /** The place the GPS found, switched to or not: marked on its chip. Set once per app open. */
  detected: DetectedPlace | null;
  /** Place detected too late to switch to without asking, while no choice was made. */
  suggestion: DetectedPlace | null;
  openSuggestion(): void;
  dismissSuggestion(): void;
  /** Place the app switched to by itself, until the user moves or the toast times out. */
  autoSwitched: DetectedPlace | null;
  /** "Annulla" on the switch: back to Home. Detection never runs again in this session. */
  undoAutoSwitch(): void;
}

/**
 * Current mode. The position is read once at app open (no watching) and decided as soon as the store
 * has a place there, without waiting for the full sync; only "no place here" waits for it. Never moves the user mid-action: see `detectionOutcome`.
 */
export function useMode(store: Store): ModeState {
  const [mode, setModeState] = useState<Mode>("home");
  const [detected, setDetected] = useState<DetectedPlace | null>(null);
  const [suggestion, setSuggestion] = useState<DetectedPlace | null>(null);
  const [autoSwitched, setAutoSwitched] = useState<DetectedPlace | null>(null);
  const interacted = useRef(false);
  const { domain } = useStore(store);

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
      const place = detectPlace(store.getState(), position);
      if (place === undefined) return; // wait for more places to arrive
      done = true;
      unsubscribe();
      if (!place) return;
      const found = { placeId: place.id, name: place.name };
      setDetected(found);
      if (detectionOutcome(Date.now() - openedAt, interacted.current) === "switch") {
        setModeState({ placeId: place.id });
        setAutoSwitched(found);
      } else setSuggestion(found);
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

  // The offers go away by themselves.
  useEffect(() => {
    if (!autoSwitched && !suggestion) return;
    const timer = setTimeout(() => {
      setAutoSwitched(null);
      setSuggestion(null);
    }, OFFER_MS);
    return () => clearTimeout(timer);
  }, [autoSwitched, suggestion]);

  const setMode = (next: Mode) => {
    interacted.current = true;
    setSuggestion(null);
    setAutoSwitched(null);
    setModeState(next);
  };
  // A place can be deleted while it is open, here or on another phone: its Store mode then gives way to Home.
  const exists = (place: DetectedPlace | null) => (place && domain.places.has(place.placeId) ? place : null);
  return {
    mode: mode !== "home" && domain.places.has(mode.placeId) ? mode : "home",
    setMode,
    detected: exists(detected),
    suggestion: exists(suggestion),
    openSuggestion: () => suggestion && setMode({ placeId: suggestion.placeId }),
    dismissSuggestion: () => setSuggestion(null),
    autoSwitched: exists(autoSwitched),
    undoAutoSwitch: () => setMode("home"),
  };
}
