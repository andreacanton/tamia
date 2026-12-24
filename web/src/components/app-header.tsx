/** @jsxImportSource preact */
import type { Place } from "@tamia/domain";
import type { Mode } from "../mode.ts";
import type { SyncStatus } from "../store/index.ts";
import type { LogoDrawing } from "../use-logo-sync.ts";
import { BrandMark, CloudOffIcon, HomeIcon, PinIcon } from "./icons.tsx";

/** What the header says about sync: nothing when synced with nothing pending, a cloud when offline or failed, the logo redrawing itself while syncing. */
export type SyncIndicator = "synced" | "syncing" | "offline";

export function syncIndicator(status: SyncStatus, pending: number): SyncIndicator {
  if (status === "syncing") return "syncing";
  return pending > 0 || status === "error" ? "offline" : "synced";
}

/** Runs when a chip becomes the active one: the GPS can open a place whose chip is off screen. */
const showChip = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" });

export interface AppHeaderProps {
  mode: Mode;
  places: readonly Place[];
  syncStatus: SyncStatus;
  pendingCount: number;
  /** The logo is redrawing itself (see `useLogoSync`). */
  logoDrawing: LogoDrawing;
  /** A cycle of the logo animation ended. */
  onLogoCycle(): void;
  /** The place the GPS detected, marked on its chip. */
  detectedPlaceId: string | null;
  userName?: string | null;
  onSelectMode(mode: Mode): void;
}

/**
 * Top header: logo (redrawn while syncing) and wordmark with the offline icon, "Luoghi" link and the chips (Casa, then the places). Blue with a
 * gold active chip in Store mode. `data-sync` is "synced" only when the last sync is done and nothing is pending.
 */
export function AppHeader({ mode, places, syncStatus, pendingCount, logoDrawing, onLogoCycle, detectedPlaceId, userName, onSelectMode }: AppHeaderProps) {
  const sync = syncIndicator(syncStatus, pendingCount);
  const store = mode !== "home";

  return (
    <header class={`app-header${store ? " is-store" : ""}`} data-sync={sync}>
      <div class="header-top">
        <div class="header-brand">
          <span
            class={`brand-logo${logoDrawing ? " is-drawing" : ""}${logoDrawing === "pull" ? " is-from-pull" : ""}`}
            role={logoDrawing ? "img" : undefined}
            aria-label={logoDrawing ? "Sincronizzazione in corso" : undefined}
            onAnimationIteration={onLogoCycle}
          >
            <BrandMark />
          </span>
          <h1 class="brand-title" title={userName ?? undefined}>
            Tamia
          </h1>
          {sync === "offline" ? (
            <span class="sync-status" role="img" aria-label="Offline" data-testid="offline-indicator">
              <CloudOffIcon size={20} />
            </span>
          ) : null}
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
