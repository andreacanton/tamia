/** @jsxImportSource preact */
import { MAX_TEXT, textError } from "../limits.ts";
import { DEFAULT_RADIUS_M, DomainError, PLACE_KINDS, compareByName, type Place, type PlaceKind, type Position } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { useStore, type Store } from "../store/index.ts";
import { CloseIcon, CrosshairIcon, MapIcon, PinIcon, PlusIcon, StarIcon } from "../components/icons.tsx";
import { MapPicker } from "../components/map-picker.tsx";

const KIND_LABELS: Record<PlaceKind, string> = { store: "Negozio", other: "Altro" };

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
  kind: PlaceKind;
  radius: string;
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
  const tooLong = textError("Il nome", input.name);
  if (tooLong) return { ok: false, error: tooLong };
  const r = Number(input.radius.trim());
  if (!Number.isInteger(r)) {
    return { ok: false, error: "Il raggio deve essere un numero intero di metri." };
  }
  try {
    if (input.place) {
      store.dispatch({
        type: "editPlace",
        placeId: input.place.id,
        fields: { name: input.name, kind: input.kind, radius: r, position, favorite: input.favorite },
      });
    } else {
      store.dispatch({
        type: "addPlace",
        name: input.name,
        kind: input.kind,
        radius: r,
        position,
        favorite: input.favorite,
      });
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

export interface PlacesViewProps {
  places: Place[];
  onAdd(): void;
  onEdit(placeId: string): void;
  onToggleFavorite(placeId: string, favorite: boolean): void;
}

/** Places in Italian alphabetical order, favorites included: the Luoghi list never reorders. */
export function alphabeticalPlaces(places: Iterable<Place>): Place[] {
  return [...places].sort(compareByName);
}

/** Presentational view for the "Luoghi" screen. */
export function PlacesView({ places, onAdd, onEdit, onToggleFavorite }: PlacesViewProps) {
  const gpsCount = places.filter((p) => p.position !== null).length;
  const placesWord = places.length === 1 ? "luogo" : "luoghi";

  return (
    <section class="places-screen" aria-labelledby="places-title">
      <div class="places-header">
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
      </div>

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
                    <StarIcon size={18} filled={p.favorite} />
                  </button>
                  <button type="button" class="place-card-main" onClick={() => onEdit(p.id)}>
                    <div class="place-card-left">
                      <span class={hasGps ? "place-card-icon is-gps" : "place-card-icon"} aria-hidden="true">
                        <PinIcon size={18} />
                      </span>
                      <div class="place-card-info">
                        <span class="place-card-name">{p.name}</span>
                        <span class={p.kind === "other" ? "place-kind-badge is-other" : "place-kind-badge"}>
                          {KIND_LABELS[p.kind]}
                        </span>
                      </div>
                    </div>
                    <div class="place-card-status">
                      {hasGps ? (
                        <span class="place-gps-badge">
                          <span class="place-gps-dot" aria-hidden="true" />
                          GPS · {p.radius} m
                        </span>
                      ) : (
                        <span class="place-manual-badge">Manuale</span>
                      )}
                    </div>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** "Luoghi": list of places, with a sheet to add or edit one. */
export function Places({ store }: { store: Store }) {
  const { domain } = useStore(store);
  const places = useMemo(() => alphabeticalPlaces(domain.places.values()), [domain]);
  // `null` closed, "new" adding, otherwise the id of the place being edited.
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const place = editing && editing !== "new" ? domain.places.get(editing) : undefined;

  return (
    <>
      <PlacesView
        places={places}
        onAdd={() => setEditing("new")}
        onEdit={(id) => setEditing(id)}
        onToggleFavorite={(id, favorite) => togglePlaceFavorite(store, id, favorite)}
      />
      {editing === "new" || place ? (
        <PlaceSheet key={editing} store={store} place={place} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}

export interface PlaceSheetViewProps {
  place?: Place;
  name: string;
  kind: PlaceKind;
  radius: string;
  favorite: boolean;
  lat: string;
  lon: string;
  error: string | null;
  locating: boolean;
  picking: boolean;
  onName(value: string): void;
  onKind(value: PlaceKind): void;
  onRadius(value: string): void;
  onFavorite(value: boolean): void;
  onLat(value: string): void;
  onLon(value: string): void;
  onUsePosition(): void;
  onStartPicking(): void;
  onPickMap(position: Position): void;
  onCancelMap(): void;
  onSubmit(e: Event): void;
  onClose(): void;
}

/** Presentational bottom sheet for adding or editing a place. */
export function PlaceSheetView({
  place,
  name,
  kind,
  radius,
  favorite,
  lat,
  lon,
  error,
  locating,
  picking,
  onName,
  onKind,
  onRadius,
  onFavorite,
  onLat,
  onLon,
  onUsePosition,
  onStartPicking,
  onPickMap,
  onCancelMap,
  onSubmit,
  onClose,
}: PlaceSheetViewProps) {
  const radiusM = Number(radius.trim());

  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <form
        class="sheet bottom-sheet place-editor-sheet"
        role="dialog"
        aria-label={place ? `Luogo ${place.name}` : "Nuovo luogo"}
        onSubmit={onSubmit}
        onClick={(e) => e.stopPropagation()}
      >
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
          <div class="sheet-field">
            <label class="sheet-field-label" for="place-name-input">
              Nome luogo
            </label>
            <div class="place-name-row">
              <input
                id="place-name-input"
                name="name"
                maxLength={MAX_TEXT}
                placeholder="es. Conad, Farmacia..."
                value={name}
                onInput={(e) => onName(e.currentTarget.value)}
              />
              <button
                type="button"
                class={favorite ? "place-favorite-btn is-favorite" : "place-favorite-btn"}
                aria-pressed={favorite}
                aria-label={favorite ? "Rimuovi dai preferiti" : "Segna come preferito"}
                title={favorite ? "Rimuovi dai preferiti" : "Segna come preferito"}
                onClick={() => onFavorite(!favorite)}
              >
                <StarIcon size={20} filled={favorite} />
              </button>
            </div>
          </div>

          <div class="sheet-grid-2">
            <label class="sheet-field">
              <span class="sheet-field-label">Tipo</span>
              <select name="kind" value={kind} onChange={(e) => onKind(e.currentTarget.value as PlaceKind)}>
                {PLACE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label class="sheet-field">
              <span class="sheet-field-label">Raggio (metri)</span>
              <input
                name="radius"
                inputMode="numeric"
                placeholder={String(DEFAULT_RADIUS_M)}
                value={radius}
                onInput={(e) => onRadius(e.currentTarget.value)}
              />
            </label>
          </div>

          {picking ? (
            <MapPicker
              initial={fieldsPosition(lat, lon)}
              radius={Number.isInteger(radiusM) && radiusM > 0 ? radiusM : DEFAULT_RADIUS_M}
              onPick={onPickMap}
              onCancel={onCancelMap}
            />
          ) : (
            <div class="place-location-actions">
              <button type="button" class="place-loc-btn is-accent" disabled={locating} onClick={onUsePosition}>
                <CrosshairIcon size={16} />
                <span>{locating ? "Cerco la posizione…" : "Usa la mia posizione"}</span>
              </button>
              <button type="button" class="place-loc-btn" onClick={onStartPicking}>
                <MapIcon size={16} />
                <span>Scegli sulla mappa</span>
              </button>
            </div>
          )}

          <div class="sheet-grid-2">
            <label class="sheet-field">
              <span class="sheet-field-label">Latitudine</span>
              <input
                class="place-coord-input"
                name="lat"
                inputMode="decimal"
                placeholder="—"
                value={lat}
                onInput={(e) => onLat(e.currentTarget.value)}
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
                onInput={(e) => onLon(e.currentTarget.value)}
              />
            </label>
          </div>

          <p class="place-gps-hint">Senza posizione il luogo non viene mai rilevato: si sceglie a mano.</p>

          {error ? (
            <p role="alert" class="error">
              {error}
            </p>
          ) : null}
        </div>

        <div class="sheet-footer">
          <button type="button" class="btn-secondary" onClick={onClose}>
            Chiudi
          </button>
          <button type="submit" class="btn-primary btn-flex">
            Salva
          </button>
        </div>
      </form>
    </div>
  );
}

function PlaceSheet({ store, place, onClose }: { store: Store; place?: Place; onClose(): void }) {
  const [name, setName] = useState(place?.name ?? "");
  const [kind, setKind] = useState<PlaceKind>(place?.kind ?? "store");
  const [radius, setRadius] = useState(String(place?.radius ?? DEFAULT_RADIUS_M));
  const [favorite, setFavorite] = useState(place?.favorite ?? false);
  const currentFavorite = place ? place.favorite : favorite;
  const [lat, setLat] = useState(place?.position ? String(place.position.lat) : "");
  const [lon, setLon] = useState(place?.position ? String(place.position.lon) : "");
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [picking, setPicking] = useState(false);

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
    const res = savePlace(store, { place, name, kind, radius, favorite: currentFavorite, lat, lon });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onClose();
  }

  return (
    <PlaceSheetView
      place={place}
      name={name}
      kind={kind}
      radius={radius}
      favorite={currentFavorite}
      lat={lat}
      lon={lon}
      error={error}
      locating={locating}
      picking={picking}
      onName={setName}
      onKind={setKind}
      onRadius={setRadius}
      onFavorite={handleFavorite}
      onLat={setLat}
      onLon={setLon}
      onUsePosition={useMyPosition}
      onStartPicking={() => setPicking(true)}
      onPickMap={(p) => {
        setLat(p.lat.toFixed(6));
        setLon(p.lon.toFixed(6));
        setError(null);
        setPicking(false);
      }}
      onCancelMap={() => setPicking(false)}
      onSubmit={save}
      onClose={onClose}
    />
  );
}
