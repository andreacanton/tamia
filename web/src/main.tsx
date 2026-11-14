import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, type Me } from "./api.ts";
import { Home } from "./screens/home.tsx";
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
import "./style.css";

const store = createStore({
  clientId: loadClientId(),
  transport: createHttpTransport(),
  persistence: "indexedDB" in window ? createIndexedDbPersistence() : createMemoryPersistence(),
});

function SyncIndicator({ store }: { store: Store }) {
  const { status, pending, discarded } = useStore(store);
  return (
    <>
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

const useHash = () => {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
};

function App() {
  const onPlaces = useHash() === "#/luoghi";
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api.me().then(setMe, () => undefined);
  }, []);

  return (
    <main>
      <header>
        <h1>Tamia</h1>
        {me ? <p data-testid="user-name">Ciao, {me.name ?? me.login}</p> : null}
      </header>
      <SyncIndicator store={store} />
      <nav>{onPlaces ? <a href="#/">Indietro</a> : <a href="#/luoghi">Luoghi</a>}</nav>
      {onPlaces ? <Places store={store} /> : <Home store={store} />}
    </main>
  );
}

void store.start();
const resync = () => void store.sync();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") resync();
});
window.addEventListener("online", resync);

registerServiceWorker();
render(<App />, document.getElementById("app")!);
