import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, type Me } from "./api.ts";
import { Home } from "./screens/home.tsx";
import { useMode, type Mode } from "./mode.ts";
import { Places } from "./screens/places.tsx";
import { registerServiceWorker } from "./pwa.ts";
import {
  createHttpTransport,
  createIndexedDbPersistence,
  createMemoryPersistence,
  createStore,
  loadClientId,
  useStore,
  type Store,
} from "./store/index.ts";
import { StoreMode } from "./screens/store-mode.tsx";
import "./style.css";

const store = createStore({
  clientId: loadClientId(),
  transport: createHttpTransport(),
  persistence: "indexedDB" in window ? createIndexedDbPersistence() : createMemoryPersistence(),
});

function SyncIndicator({ store }: { store: Store }) {
  const { status, pending, discarded, storageUnavailable } = useStore(store);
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
      {pending > 0 && status !== "syncing" ? (
        <button type="button" class="sync-error" data-testid="offline-indicator" onClick={() => void store.sync()}>
          offline · {pending} {pending === 1 ? "modifica" : "modifiche"} da inviare
        </button>
      ) : status === "error" ? (
        <button type="button" class="sync-error" data-testid="sync-error" onClick={() => void store.sync()}>
          Sincronizzazione non riuscita{pending > 0 ? ` (${pending} da inviare)` : ""}. Riprova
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
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
};

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange(mode: Mode): void }) {
  const { domain } = useStore(store);
  const places = [...domain.places.values()].sort((a, b) => a.name.localeCompare(b.name, "it"));
  return (
    <label class="mode-switch">
      Modalità
      <select name="mode" value={mode === "home" ? "home" : mode.placeId} onChange={(e) => onChange(e.currentTarget.value === "home" ? "home" : { placeId: e.currentTarget.value })}>
        <option value="home">Casa</option>
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function App() {
  const { mode, setMode, suggestion, openSuggestion, dismissSuggestion } = useMode(store);
  const onPlaces = useHash() === "#/luoghi";
  const [me, setMe] = useState<Me | null>(null);
  const [update, setUpdate] = useState<(() => void) | null>(null);
  useEffect(() => registerServiceWorker((apply) => setUpdate(() => apply)), []);
  useEffect(() => {
    api.me().then(setMe, () => undefined);
  }, []);

  return (
    <main>
      <header>
        <h1>Tamia</h1>
        {me ? <p data-testid="user-name">Ciao, {me.name ?? me.login}</p> : null}
      </header>
      <UpdateBanner apply={update} />
      <SyncIndicator store={store} />
      <nav>{onPlaces ? <a href="#/">Indietro</a> : <a href="#/luoghi">Luoghi</a>}</nav>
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
      {onPlaces ? null : <ModeSwitch mode={mode} onChange={setMode} />}
      {onPlaces ? <Places store={store} /> : mode === "home" ? <Home store={store} /> : <StoreMode key={mode.placeId} store={store} placeId={mode.placeId} />}
    </main>
  );
}

void store.start();
const resync = () => void store.sync();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") resync();
});
window.addEventListener("online", resync);

render(<App />, document.getElementById("app")!);
