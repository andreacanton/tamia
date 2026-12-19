/** @jsxImportSource preact */
import type { Place } from "@tamia/domain";
import type { Mode } from "../mode.ts";
import type { SyncStatus } from "../store/index.ts";
import { BrandMark, HistoryIcon, HomeIcon, PinIcon } from "./icons.tsx";

export type SyncPillTone = "ok" | "syncing" | "offline" | "error";

/** Maps store sync status and pending count to the compact header pill label and visual tone. */
export function syncPillState(status: SyncStatus, pending: number): { label: string; tone: SyncPillTone } {
  if (status === "syncing") return { label: "Sincronizzo…", tone: "syncing" };
  if (pending > 0) return { label: `Offline · ${pending}`, tone: "offline" };
  if (status === "error") return { label: "Errore sync", tone: "error" };
  return { label: "Sincronizzato", tone: "ok" };
}

/** Formats the Store mode context banner text for an active place. */
export function storeBannerText(place: Place | undefined, gpsDetected: boolean): string {
  if (!place) return "Modalità Negozio · Ordine percorso";
  if (place.kind === "other") return `${place.name} · Promemoria del luogo`;
  return `Modalità Negozio · ${place.name}${gpsDetected ? " (GPS)" : ""} · Ordine percorso`;
}

export interface AppHeaderProps {
  mode: Mode;
  places: readonly Place[];
  syncStatus: SyncStatus;
  pendingCount: number;
  recentCount: number;
  detectedPlaceId: string | null;
  userName?: string | null;
  onSync(): void;
  onOpenHistory(): void;
  onSelectMode(mode: Mode): void;
}

/** Compact top header with brand, tappable sync pill, history badge, Luoghi link, mode chips, and Store banner. */
export function AppHeader({
  mode,
  places,
  syncStatus,
  pendingCount,
  recentCount,
  detectedPlaceId,
  userName,
  onSync,
  onOpenHistory,
  onSelectMode,
}: AppHeaderProps) {
  const pill = syncPillState(syncStatus, pendingCount);
  const pillTestId = pill.tone === "offline" ? "offline-indicator" : pill.tone === "error" ? "sync-error" : "sync-pill";
  const activePlace = mode === "home" ? undefined : places.find((p) => p.id === mode.placeId);
  const pillTitle = userName ? `${userName} · Tocca per sincronizzare` : "Tocca per sincronizzare";

  return (
    <header class="app-header">
      <div class="header-top">
        <div class="header-brand">
          <div class="brand-icon">
            <BrandMark size={28} />
          </div>
          <h1 class="brand-title">Tamia</h1>
          <button
            type="button"
            class={`sync-pill is-${pill.tone}`}
            data-testid={pillTestId}
            title={pillTitle}
            aria-label={`Stato sincronizzazione: ${pill.label}. Tocca per sincronizzare`}
            onClick={onSync}
          >
            <span class="sync-dot" aria-hidden="true" />
            <span>{pill.label}</span>
          </button>
        </div>

        <div class="header-actions">
          <button
            type="button"
            class="icon-btn"
            aria-label="Spuntati di recente"
            title="Spuntati di recente"
            onClick={onOpenHistory}
          >
            <HistoryIcon size={18} />
            {recentCount > 0 ? <span class="history-badge">{recentCount}</span> : null}
          </button>

          <a href="#/luoghi" class="places-btn" aria-label="Luoghi">
            <PinIcon size={16} />
            <span>Luoghi</span>
          </a>
        </div>
      </div>

      <div class="mode-chips no-scrollbar" role="group" aria-label="Modalità e luoghi">
        <button
          type="button"
          class={`mode-chip${mode === "home" ? " is-active" : ""}`}
          aria-pressed={mode === "home"}
          onClick={() => onSelectMode("home")}
        >
          <HomeIcon size={14} />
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
              onClick={() => onSelectMode({ placeId: place.id })}
            >
              {isGps ? <span class="mode-chip-gps gps-pulse" title="Rilevato via GPS" aria-hidden="true" /> : null}
              <span>{place.name}</span>
            </button>
          );
        })}
      </div>

      {mode !== "home" ? (
        <div class="store-banner" data-testid="store-context-banner">
          <div class="store-banner-info">
            <span class="store-banner-dot" aria-hidden="true" />
            <span class="store-banner-text">{storeBannerText(activePlace, detectedPlaceId === mode.placeId)}</span>
          </div>
          <button type="button" class="store-banner-back" onClick={() => onSelectMode("home")}>
            Torna a Casa
          </button>
        </div>
      ) : null}
    </header>
  );
}
