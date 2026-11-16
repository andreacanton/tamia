import { MAX_TEXT, textError } from "../limits.ts";
import { DEFAULT_RADIUS_M, DomainError, PLACE_KINDS, type Place, type PlaceKind, type Position } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { useStore, type Store } from "../store/index.ts";
import { MapPicker } from "../components/map-picker.tsx";

const KIND_LABELS: Record<PlaceKind, string> = { store: "Negozio", other: "Altro" };

const message = (err: unknown) => (err instanceof DomainError ? err.message : "Salvataggio non riuscito.");

/** "Luoghi": list of places, with a sheet to add or edit one. */
export function Places({ store }: { store: Store }) {
  const { domain } = useStore(store);
  const places = useMemo(() => [...domain.places.values()].sort((a, b) => a.name.localeCompare(b.name, "it")), [domain]);
  // `null` closed, "new" adding, otherwise the id of the place being edited.
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const place = editing && editing !== "new" ? domain.places.get(editing) : undefined;

  return (
    <section aria-labelledby="places-title">
      <h2 id="places-title">Luoghi</h2>
      {places.length === 0 ? <p class="muted">Nessun luogo.</p> : null}
      <ul class="rows">
        {places.map((p) => (
          <li key={p.id}>
            <button type="button" class="name" onClick={() => setEditing(p.id)}>
              {p.name}
            </button>
            <span class="badge">{KIND_LABELS[p.kind]}</span>
            <span class="muted">{p.position ? `${p.radius} m` : "senza posizione"}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setEditing("new")}>
        Aggiungi luogo
      </button>
      {editing === "new" || place ? <PlaceSheet key={editing} store={store} place={place} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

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

function PlaceSheet({ store, place, onClose }: { store: Store; place?: Place; onClose(): void }) {
  const [name, setName] = useState(place?.name ?? "");
  const [kind, setKind] = useState<PlaceKind>(place?.kind ?? "store");
  const [radius, setRadius] = useState(String(place?.radius ?? DEFAULT_RADIUS_M));
  const [lat, setLat] = useState(place?.position ? String(place.position.lat) : "");
  const [lon, setLon] = useState(place?.position ? String(place.position.lon) : "");
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [picking, setPicking] = useState(false);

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
    let position: Position | null = null;
    if (lat.trim() !== "" || lon.trim() !== "") {
      const la = parseCoordinate(lat, -90, 90);
      const lo = parseCoordinate(lon, -180, 180);
      if (la === undefined || lo === undefined) return setError("Latitudine e longitudine devono essere numeri validi.");
      position = { lat: la, lon: lo };
    }
    const tooLong = textError("Il nome", name);
    if (tooLong) return setError(tooLong);
    const r = Number(radius.trim());
    if (!Number.isInteger(r)) return setError("Il raggio deve essere un numero intero di metri.");
    try {
      if (place) store.dispatch({ type: "editPlace", placeId: place.id, fields: { name, kind, radius: r, position } });
      else store.dispatch({ type: "addPlace", name, kind, radius: r, position });
      onClose();
    } catch (err) {
      setError(message(err));
    }
  }

  const radiusM = Number(radius.trim());
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <form class="sheet" role="dialog" aria-label={place ? `Luogo ${place.name}` : "Nuovo luogo"} onSubmit={save} onClick={(e) => e.stopPropagation()}>
        <label>
          Nome
          <input name="name" maxLength={MAX_TEXT} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <div class="row-fields">
          <label>
            Tipo
            <select name="kind" value={kind} onChange={(e) => setKind(e.currentTarget.value as PlaceKind)}>
              {PLACE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Raggio (metri)
            <input name="radius" inputMode="numeric" value={radius} onInput={(e) => setRadius(e.currentTarget.value)} />
          </label>
        </div>
        <div class="row-fields">
          <label>
            Latitudine
            <input name="lat" inputMode="decimal" value={lat} onInput={(e) => setLat(e.currentTarget.value)} />
          </label>
          <label>
            Longitudine
            <input name="lon" inputMode="decimal" value={lon} onInput={(e) => setLon(e.currentTarget.value)} />
          </label>
        </div>
        {picking ? (
          <MapPicker
            initial={fieldsPosition(lat, lon)}
            radius={Number.isInteger(radiusM) && radiusM > 0 ? radiusM : DEFAULT_RADIUS_M}
            onPick={(p) => {
              setLat(p.lat.toFixed(6));
              setLon(p.lon.toFixed(6));
              setError(null);
              setPicking(false);
            }}
            onCancel={() => setPicking(false)}
          />
        ) : (
          <div class="row-buttons">
            <button type="button" class="secondary" disabled={locating} onClick={useMyPosition}>
              {locating ? "Cerco la posizione…" : "Usa la mia posizione"}
            </button>
            <button type="button" class="secondary" onClick={() => setPicking(true)}>
              Scegli sulla mappa
            </button>
          </div>
        )}
        <p class="muted">Senza posizione il luogo non viene mai rilevato: si sceglie a mano.</p>
        {error ? <p role="alert" class="error">{error}</p> : null}
        <div class="actions">
          <button type="button" class="secondary" onClick={onClose}>
            Chiudi
          </button>
          <button type="submit">Salva</button>
        </div>
      </form>
    </div>
  );
}
