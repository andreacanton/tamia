/** @jsxImportSource preact */
import { comparePlaces, recentlyChecked } from "@tamia/domain";
import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "./components/app-header.tsx";
import { RECENT_LIMIT, RecentlyCheckedSheet } from "./components/recently-checked-sheet.tsx";
import { useMode } from "./mode.ts";
import { registerServiceWorker } from "./pwa.ts";
import { Home } from "./screens/home.tsx";
import { Places, PlacesHeader, alphabeticalPlaces, normalizeRadii, type PlaceEditing } from "./screens/places.tsx";
import { StoreMode } from "./screens/store-mode.tsx";
import {
  createHttpTransport,
  createIndexedDbPersistence,
  createMemoryPersistence,
  createStore,
  loadClientId,
  useStore,
  type Store,
} from "./store/index.ts";
import "./tokens.css";
import "./style.css";

interface Me {
  login: string;
  name: string | null;
}

const store = createStore({
  clientId: loadClientId(),
  transport: createHttpTransport(),
  persistence: typeof window !== "undefined" && "indexedDB" in window ? createIndexedDbPersistence() : createMemoryPersistence(),
});

function SyncAlerts({ store }: { store: Store }) {
  const { discarded, storageUnavailable } = useStore(store);
  return (
    <>
      {storageUnavailable ? (
        <p class="sync-error" role="status" data-testid="storage-unavailable">
          Salvataggio locale non disponibile
        </p>
      ) : null}
      {discarded > 0 ? (
        <button type="button" class="sync-error" data-testid="discarded-indicator" onClick={() => store.dismissDiscarded()}>
          {discarded} {discarded === 1 ? "modifica rifiutata" : "modifiche rifiutate"} dal server
        </button>
      ) : null}
    </>
  );
}

/** Shown when a new version of the app is installed and waiting; the reload happens only on the tap. */
function UpdateBanner({ apply }: { apply: (() => void) | null }) {
  if (!apply) return null;
  return (
    <p class="suggestion" role="status" data-testid="update-banner">
      Nuova versione disponibile ·{" "}
      <button type="button" class="chip" onClick={apply}>
        Aggiorna
      </button>
    </p>
  );
}

const useHash = () => {
  const [hash, setHash] = useState(typeof location !== "undefined" ? location.hash : "");
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
};

function App() {
  const { domain, log, status, pending } = useStore(store);
  const { mode, setMode, suggestion, openSuggestion, dismissSuggestion } = useMode(store);
  const onPlaces = useHash() === "#/luoghi";
  const [me, setMe] = useState<Me | null>(null);
  const [update, setUpdate] = useState<(() => void) | null>(null);
  const [recentOpen, setRecentOpen] = useState(false);
  const [placeEditing, setPlaceEditing] = useState<PlaceEditing>(null);
  useEffect(() => {
    if (!onPlaces) setPlaceEditing(null);
  }, [onPlaces]);

  const places = useMemo(() => [...domain.places.values()].sort(comparePlaces), [domain]);
  const placesByName = useMemo(() => alphabeticalPlaces(domain.places.values()), [domain]);
  const recentCount = useMemo(() => recentlyChecked(log, RECENT_LIMIT).length, [log]);

  useEffect(() => registerServiceWorker((apply) => setUpdate(() => apply)), []);
  useEffect(() => {
    fetch("/api/me")
      .then((res) => (res.ok ? (res.json() as Promise<Me>) : null))
      .then((data) => {
        if (data) setMe(data);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div class="app-shell">
      {onPlaces ? (
        <PlacesHeader places={placesByName} onAdd={() => setPlaceEditing("new")} />
      ) : (
        <AppHeader
          mode={mode}
          places={places}
          syncStatus={status}
          pendingCount={pending}
          recentCount={recentCount}
          detectedPlaceId={suggestion?.placeId ?? null}
          userName={me ? (me.name ?? me.login) : null}
          onSync={() => void store.sync()}
          onOpenHistory={() => setRecentOpen(true)}
          onSelectMode={setMode}
        />
      )}

      <main class="app-main thin-scroll">
        <UpdateBanner apply={update} />
        <SyncAlerts store={store} />
        {suggestion && !onPlaces && !(mode !== "home" && mode.placeId === suggestion.placeId) ? (
          <p class="suggestion" data-testid="mode-suggestion">
            Sei da {suggestion.name}?{" "}
            <button type="button" class="chip" onClick={openSuggestion}>
              Apri
            </button>
            <button type="button" class="chip" aria-label="Chiudi suggerimento" onClick={dismissSuggestion}>
              ×
            </button>
          </p>
        ) : null}
        {onPlaces ? (
          <Places store={store} editing={placeEditing} onEditing={setPlaceEditing} />
        ) : mode === "home" ? <Home store={store} /> : <StoreMode key={mode.placeId} store={store} placeId={mode.placeId} />}
      </main>

      <RecentlyCheckedSheet store={store} open={recentOpen} onClose={() => setRecentOpen(false)} />
    </div>
  );
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  // Once per page load, after the saved log and the first sync: radii left off the steps move to the nearest one.
  // Skipped when that sync failed, because the local log may then be behind the server's.
  void store.start().then(() => {
    if (store.getState().status !== "error") normalizeRadii(store);
  });
  const resync = () => void store.sync();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") resync();
  });
  window.addEventListener("online", resync);

  const root = document.getElementById("app");
  if (root) render(<App />, root);
}
