/** @jsxImportSource preact */
import type { Place } from "@tamia/domain";
import { useEffect, useState } from "preact/hooks";
import type { Mode } from "../mode.ts";
import type { SyncStatus } from "../store/index.ts";
import { BrandMark, CloudOffIcon, HomeIcon, PinIcon, SpinnerIcon } from "./icons.tsx";

/** What the header says about sync: nothing when synced with nothing pending, a cloud when offline or failed, a spinner while syncing. */
export type SyncIndicator = "synced" | "syncing" | "offline";

export function syncIndicator(status: SyncStatus, pending: number): SyncIndicator {
  if (status === "syncing") return "syncing";
  return pending > 0 || status === "error" ? "offline" : "synced";
}

/** A sync shorter than this never shows the spinner, so a quick one does not flicker. */
export const SPINNER_DELAY_MS = 400;

/** Mounted only while syncing: renders nothing for the first `SPINNER_DELAY_MS`. */
function SyncSpinner() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SPINNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  return (
    <span class="sync-status sync-spinner" role="img" aria-label="Sincronizzazione in corso" data-testid="sync-spinner">
      <SpinnerIcon size={20} />
    </span>
  );
}

/** Runs when a chip becomes the active one: the GPS can open a place whose chip is off screen. */
const showChip = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

export interface AppHeaderProps {
  mode: Mode;
  places: readonly Place[];
  syncStatus: SyncStatus;
  pendingCount: number;
  /** The place the GPS detected, marked on its chip. */
  detectedPlaceId: string | null;
  userName?: string | null;
  onSelectMode(mode: Mode): void;
}

/**
 * Top header: wordmark with the sync icon, "Luoghi" link and the chips (Casa, then the places). Blue with a
 * gold active chip in Store mode. `data-sync` is "synced" only when the last sync is done and nothing is pending.
 */
export function AppHeader({ mode, places, syncStatus, pendingCount, detectedPlaceId, userName, onSelectMode }: AppHeaderProps) {
  const sync = syncIndicator(syncStatus, pendingCount);
  const store = mode !== "home";

  return (
    <header class={`app-header${store ? " is-store" : ""}`} data-sync={sync}>
      <div class="header-top">
        <div class="header-brand">
          <BrandMark />
          <h1 class="brand-title" title={userName ?? undefined}>
            Tamia
          </h1>
          {sync === "offline" ? (
            <span class="sync-status" role="img" aria-label="Offline" data-testid="offline-indicator">
              <CloudOffIcon size={20} />
            </span>
          ) : null}
          {sync === "syncing" ? <SyncSpinner /> : null}
        </div>

        <a href="#/luoghi" class="places-btn">
          <PinIcon size={16} />
          <span>Luoghi</span>
        </a>
      </div>

      <div class="mode-chips no-scrollbar" role="group" aria-label="Modalità e luoghi">
        <button
          type="button"
          class={`mode-chip${mode === "home" ? " is-active" : ""}`}
          aria-pressed={mode === "home"}
          ref={mode === "home" ? showChip : undefined}
          onClick={() => onSelectMode("home")}
        >
          {mode === "home" ? <HomeIcon size={14} /> : null}
          <span>Casa</span>
        </button>

        {places.map((place) => {
          const isActive = mode !== "home" && mode.placeId === place.id;
          const isGps = detectedPlaceId === place.id;
          return (
            <button
              key={place.id}
              type="button"
              class={`mode-chip${isActive ? " is-active" : ""}`}
              aria-pressed={isActive}
              ref={isActive ? showChip : undefined}
              onClick={() => onSelectMode({ placeId: place.id })}
            >
              {isGps ? <span class="mode-chip-gps" title="Rilevato via GPS" aria-hidden="true" /> : null}
              <span>{place.name}</span>
            </button>
          );
        })}
      </div>
    </header>
  );
}
