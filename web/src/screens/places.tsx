/** @jsxImportSource preact */
import {
  DEFAULT_RADIUS_M,
  DomainError,
  MAX_TEXT,
  RADIUS_STEPS,
  compareByName,
  nearestRadiusStep,
  type Place,
  type Position,
} from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { useStore, type Store } from "../store/index.ts";
import { ChevronLeftIcon, CloseIcon, CrosshairIcon, PinIcon, PlusIcon, StarIcon } from "../components/icons.tsx";
import { PlaceMap } from "../components/map-picker.tsx";

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Salvataggio non riuscito.");

function parseCoordinate(text: string, min: number, max: number): number | undefined {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/** The position typed in the fields, when both are valid. */
function fieldsPosition(lat: string, lon: string): Position | undefined {
  const la = parseCoordinate(lat, -90, 90);
  const lo = parseCoordinate(lon, -180, 180);
  return la === undefined || lo === undefined ? undefined : { lat: la, lon: lo };
}

export interface PlaceFormInput {
  place?: Place;
  name: string;
  /** Radius in metres, one of `RADIUS_STEPS`. */
  radius: number;
  favorite: boolean;
  lat: string;
  lon: string;
}

/** Validates place form fields and dispatches `addPlace` or `editPlace`. */
export function savePlace(store: Store, input: PlaceFormInput): { ok: true } | { ok: false; error: string } {
  let position: Position | null = null;
  if (input.lat.trim() !== "" || input.lon.trim() !== "") {
    const pos = fieldsPosition(input.lat, input.lon);
    if (!pos) {
      return { ok: false, error: "Latitudine e longitudine devono essere numeri validi." };
    }
    position = pos;
  }
  try {
    if (input.place) {
      store.dispatch({
        type: "editPlace",
        placeId: input.place.id,
        fields: { name: input.name, radius: input.radius, position, favorite: input.favorite },
      });
    } else {
      store.dispatch({ type: "addPlace", name: input.name, radius: input.radius, position, favorite: input.favorite });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

/** Toggles a place's favorite flag directly in the store. */
export function togglePlaceFavorite(store: Store, placeId: string, favorite: boolean): void {
  store.dispatch({ type: "editPlace", placeId, fields: { favorite } });
}

/** Places in Italian alphabetical order, favorites included: the Luoghi list never reorders. */
export function alphabeticalPlaces(places: Iterable<Place>): Place[] {
  return [...places].sort(compareByName);
}

export interface PlacesHeaderProps {
  places: readonly Place[];
  onAdd(): void;
}

/** Sticky header of the "Luoghi" screen: back to Home, title, counts and the "Nuovo" button. */
export function PlacesHeader({ places, onAdd }: PlacesHeaderProps) {
  const gpsCount = places.filter((p) => p.position !== null).length;
  const placesWord = places.length === 1 ? "luogo" : "luoghi";
  return (
    <header class="places-nav">
      <a href="#/" class="places-back" aria-label="Torna a Casa">
        <ChevronLeftIcon size={20} />
      </a>
      <div class="places-header-info">
        <h2 id="places-title" class="places-title">
          Luoghi
        </h2>
        <p class="places-subtitle">
          {places.length} {placesWord} · {gpsCount} con GPS attivo
        </p>
      </div>
      <button type="button" class="places-add-btn" aria-label="Aggiungi luogo" onClick={onAdd}>
        <PlusIcon size={16} />
        <span>Nuovo</span>
      </button>
    </header>
  );
}

export interface PlacesViewProps {
  places: Place[];
  onEdit(placeId: string): void;
  onToggleFavorite(placeId: string, favorite: boolean): void;
}

/** Presentational list of the "Luoghi" screen. */
export function PlacesView({ places, onEdit, onToggleFavorite }: PlacesViewProps) {
  return (
    <section class="places-screen" aria-labelledby="places-title">
      {places.length === 0 ? (
        <p class="empty-card">Nessun luogo.</p>
      ) : (
        <ul class="places-list">
          {places.map((p) => {
            const hasGps = p.position !== null;
            return (
              <li key={p.id}>
                <div class="place-card">
                  <button
                    type="button"
                    class={p.favorite ? "place-favorite-btn is-favorite" : "place-favorite-btn"}
                    aria-pressed={p.favorite}
                    aria-label={p.favorite ? "Rimuovi dai preferiti" : "Segna come preferito"}
                    onClick={() => onToggleFavorite(p.id, !p.favorite)}
                  >
                    <StarIcon size={20} filled={p.favorite} />
                  </button>
                  <button type="button" class="place-card-main" onClick={() => onEdit(p.id)}>
                    <span class={hasGps ? "place-card-icon is-gps" : "place-card-icon"} aria-hidden="true">
                      <PinIcon size={18} />
                    </span>
                    <span class="place-card-name">{p.name}</span>
                    {hasGps ? (
                      <span class="place-gps-badge">
                        <span class="place-gps-dot" aria-hidden="true" />
                        GPS · {p.radius} m
                      </span>
                    ) : (
                      <span class="place-manual-badge">Manuale</span>
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p class="places-hint">
        La stella mette il luogo tra i primi chip di Casa. Un luogo senza posizione non viene rilevato dal GPS: si sceglie a
        mano.
      </p>
    </section>
  );
}

/** What the "Luoghi" screen is editing: `null` nothing, "new" a new place, otherwise a place id. */
export type PlaceEditing = string | "new" | null;

/** "Luoghi": list of places, with a sheet to add or edit one. The header is `PlacesHeader`. */
export function Places({ store, editing, onEditing }: { store: Store; editing: PlaceEditing; onEditing(next: PlaceEditing): void }) {
  const { domain } = useStore(store);
  const places = useMemo(() => alphabeticalPlaces(domain.places.values()), [domain]);
  const place = editing && editing !== "new" ? domain.places.get(editing) : undefined;

  return (
    <>
      <PlacesView
        places={places}
        onEdit={(id) => onEditing(id)}
        onToggleFavorite={(id, favorite) => togglePlaceFavorite(store, id, favorite)}
      />
      {editing === "new" || place ? (
        <PlaceSheet key={editing} store={store} place={place} onClose={() => onEditing(null)} />
      ) : null}
    </>
  );
}

function PlaceSheet({ store, place, onClose }: { store: Store; place?: Place; onClose(): void }) {
  const [name, setName] = useState(place?.name ?? "");
  // A radius saved outside the steps is shown, and saved, on the nearest one.
  const [radius, setRadius] = useState(nearestRadiusStep(place?.radius ?? DEFAULT_RADIUS_M));
  const [favorite, setFavorite] = useState(place?.favorite ?? false);
  const currentFavorite = place ? place.favorite : favorite;
  const [lat, setLat] = useState(place?.position ? String(place.position.lat) : "");
  const [lon, setLon] = useState(place?.position ? String(place.position.lon) : "");
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  function handleFavorite(value: boolean) {
    if (place) {
      togglePlaceFavorite(store, place.id, value);
    } else {
      setFavorite(value);
    }
  }

  function useMyPosition() {
    if (!navigator.geolocation) return setError("La posizione non è disponibile su questo dispositivo.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLon(pos.coords.longitude.toFixed(6));
        setError(null);
        setLocating(false);
      },
      () => {
        setError("Non riesco a leggere la posizione.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  function save(e: Event) {
    e.preventDefault();
    const res = savePlace(store, { place, name, radius, favorite: currentFavorite, lat, lon });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onClose();
  }

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section
        class="sheet bottom-sheet place-editor-sheet"
        role="dialog"
        aria-label={place ? `Luogo ${place.name}` : "Nuovo luogo"}
        onClick={(e) => e.stopPropagation()}
      >
        {/* A form cannot take the dialog role; display: contents keeps the sheet's flex layout. */}
        <form class="place-editor-form" onSubmit={save}>
          <div class="sheet-handle-bar" aria-hidden="true">
            <div class="sheet-handle" />
          </div>
          <div class="sheet-header">
            <div class="sheet-header-text">
              <h3 class="sheet-title">{place ? `Modifica · ${place.name}` : "Nuovo luogo"}</h3>
            </div>
            <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
              <CloseIcon size={16} />
            </button>
          </div>

          <div class="sheet-body thin-scroll place-sheet-body">
            <div class="place-name-row">
              <label class="sheet-field">
                <span class="sheet-field-label">Nome</span>
                <input
                  name="name"
                  maxLength={MAX_TEXT}
                  placeholder="es. Conad, Farmacia..."
                  value={name}
                  onInput={(e) => setName(e.currentTarget.value)}
                />
              </label>
              <button
                type="button"
                class={currentFavorite ? "place-favorite-btn is-favorite" : "place-favorite-btn"}
                aria-pressed={currentFavorite}
                aria-label={currentFavorite ? "Rimuovi dai preferiti" : "Segna come preferito"}
                title={currentFavorite ? "Rimuovi dai preferiti" : "Segna come preferito"}
                onClick={() => handleFavorite(!currentFavorite)}
              >
                <StarIcon size={20} filled={currentFavorite} />
              </button>
            </div>

            <div class="place-radius-field">
              <div class="place-radius-head">
                <label class="sheet-field-label" for="place-radius">
                  Raggio di rilevamento
                </label>
                <output for="place-radius" class="place-radius-value">
                  {radius} m
                </output>
              </div>
              <input
                id="place-radius"
                name="radius"
                type="range"
                min={RADIUS_STEPS[0]}
                max={RADIUS_STEPS[RADIUS_STEPS.length - 1]}
                step={RADIUS_STEPS[1] - RADIUS_STEPS[0]}
                value={radius}
                aria-valuetext={`${radius} m`}
                onInput={(e) => setRadius(nearestRadiusStep(Number(e.currentTarget.value)))}
              />
              <div class="place-radius-ticks" aria-hidden="true">
                {RADIUS_STEPS.map((step) => (
                  <span key={step} class={step === radius ? "is-current" : undefined}>
                    {step}
                  </span>
                ))}
              </div>
            </div>

            <div class="place-position-head">
              <span class="sheet-field-label">Posizione</span>
              <button type="button" class="place-loc-btn" disabled={locating} onClick={useMyPosition}>
                <CrosshairIcon size={15} />
                <span>{locating ? "Cerco la posizione…" : "Usa la mia posizione"}</span>
              </button>
            </div>

            <PlaceMap
              position={fieldsPosition(lat, lon)}
              radius={radius}
              onMove={(p) => {
                setLat(p.lat.toFixed(6));
                setLon(p.lon.toFixed(6));
                setError(null);
              }}
            />

            <div class="sheet-grid-2">
              <label class="sheet-field">
                <span class="sheet-field-label">Latitudine</span>
                <input
                  class="place-coord-input"
                  name="lat"
                  inputMode="decimal"
                  placeholder="—"
                  value={lat}
                  onInput={(e) => setLat(e.currentTarget.value)}
                />
              </label>
              <label class="sheet-field">
                <span class="sheet-field-label">Longitudine</span>
                <input
                  class="place-coord-input"
                  name="lon"
                  inputMode="decimal"
                  placeholder="—"
                  value={lon}
                  onInput={(e) => setLon(e.currentTarget.value)}
                />
              </label>
            </div>

            <p class="place-gps-hint">
              Il punto sotto il mirino diventa la posizione. Senza posizione il luogo si sceglie solo a mano.
            </p>

            {error ? (
              <p role="alert" class="error">
                {error}
              </p>
            ) : null}
          </div>

          <div class="sheet-footer">
            <button type="button" class="btn-secondary btn-flex" onClick={onClose}>
              Annulla
            </button>
            <button type="submit" class="btn-primary place-save-btn">
              Salva
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
