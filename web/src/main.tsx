/** @jsxImportSource preact */
import { comparePlaces } from "@tamia/domain";
import { render } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { AppHeader } from "./components/app-header.tsx";
import { Toast } from "./components/toast.tsx";
import { useMode } from "./mode.ts";
import { useLogoSync } from "./use-logo-sync.ts";
import { usePullRefresh } from "./use-pull-refresh.ts";
import { checkForUpdate, listenForNotificationTap, onHomeAsked, registerServiceWorker } from "./pwa.ts";
import { push } from "./push.ts";
import { Home } from "./screens/home.tsx";
import { Memo, MemoHeader } from "./screens/memo.tsx";
import { Pantry, PantryHeader } from "./screens/pantry.tsx";
import { PutAway, PutAwayHeader } from "./screens/put-away.tsx";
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
  const { domain, status, pending } = useStore(store);
  const { mode, setMode, detected, suggestion, openSuggestion, autoSwitched, undoAutoSwitch } = useMode(store);
  const logo = useLogoSync(status === "syncing");
  const hash = useHash();
  const onPlaces = hash === "#/luoghi";
  const onMemo = hash === "#/memo";
  const onPantry = hash === "#/dispensa";
  const onPutAway = hash === "#/metti-via";
  /** Home or Store mode, the screens that the mode and its offers belong to. */
  const onList = !onPlaces && !onMemo && !onPantry && !onPutAway;
  const shell = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  // A screen opened from far down the list starts at its top.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    main.current?.scrollTo(0, 0);
  }, [onPlaces, onMemo, onPantry, onPutAway]);
  usePullRefresh(shell, onList, () => {
    logo.startFromPull();
    void store.sync();
    checkForUpdate();
  });
  const [me, setMe] = useState<Me | null>(null);
  const [update, setUpdate] = useState<(() => void) | null>(null);
  const [placeEditing, setPlaceEditing] = useState<PlaceEditing>(null);
  const [pantryAdding, setPantryAdding] = useState(false);
  useEffect(() => {
    if (!onPantry) setPantryAdding(false);
  }, [onPantry]);
  useEffect(() => {
    if (!onPlaces) setPlaceEditing(null);
  }, [onPlaces]);

  const places = useMemo(() => [...domain.places.values()].sort(comparePlaces), [domain]);
  const placesByName = useMemo(() => alphabeticalPlaces(domain.places.values()), [domain]);

  useEffect(() => registerServiceWorker((apply) => setUpdate(() => apply)), []);
  useEffect(() => ("serviceWorker" in navigator ? onHomeAsked(navigator.serviceWorker, () => setMode("home")) : undefined), []);
  useEffect(() => {
    fetch("/api/me")
      .then((res) => (res.ok ? (res.json() as Promise<Me>) : null))
      .then((data) => {
        if (data) setMe(data);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div class="app-shell" ref={shell}>
      {onPlaces ? (
        <PlacesHeader places={placesByName} onAdd={() => setPlaceEditing("new")} />
      ) : onMemo ? (
        <MemoHeader store={store} />
      ) : onPantry ? (
        <PantryHeader store={store} onAdd={() => setPantryAdding(true)} />
      ) : onPutAway ? (
        <PutAwayHeader store={store} />
      ) : (
        <AppHeader
          mode={mode}
          places={places}
          syncStatus={status}
          pendingCount={pending}
          logoDrawing={logo.drawing}
          onLogoCycle={logo.onCycle}
          detectedPlaceId={detected?.placeId ?? null}
          userName={me ? (me.name ?? me.login) : null}
          onSelectMode={setMode}
        />
      )}

      {/* Before <main>: an undo toast of the same spot is later in the DOM and covers it. */}
      {onList && autoSwitched ? (
        <Toast pin actionLabel="Annulla" onAction={undoAutoSwitch} testId="gps-switch-toast">
          Sei al <strong>{autoSwitched.name}</strong>: Modalità Negozio attivata dal GPS
        </Toast>
      ) : null}
      {onList && suggestion && !(mode !== "home" && mode.placeId === suggestion.placeId) ? (
        <Toast pin actionLabel="Apri" onAction={openSuggestion} testId="mode-suggestion">
          Sei al <strong>{suggestion.name}</strong>?
        </Toast>
      ) : null}

      <main class="app-main thin-scroll" ref={main}>
        <UpdateBanner apply={update} />
        <SyncAlerts store={store} />
        {/* Shown by a pull, in the space the list leaves. */}
        {!onList ? null : (
          <p class="pull-hint" aria-hidden="true">
            <span class="pull-hint-idle">Tira per aggiornare</span>
            <span class="pull-hint-armed">Rilascia per aggiornare</span>
          </p>
        )}
        {onPlaces ? (
          <Places store={store} editing={placeEditing} onEditing={setPlaceEditing} />
        ) : onMemo ? (
          <Memo store={store} />
        ) : onPantry ? (
          <Pantry store={store} adding={pantryAdding} onAdding={setPantryAdding} />
        ) : onPutAway ? (
          <PutAway store={store} />
        ) : mode === "home" ? <Home store={store} /> : <StoreMode key={mode.placeId} store={store} placeId={mode.placeId} />}
      </main>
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
  // Fails at once and turns on the offline icon, also when nothing is waiting to be sent.
  window.addEventListener("offline", resync);
  if ("serviceWorker" in navigator) listenForNotificationTap(navigator.serviceWorker, location);
  void push.resync();

  const root = document.getElementById("app");
  if (root) render(<App />, root);
}
