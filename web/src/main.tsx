import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, type Me } from "./api.ts";
import { Home } from "./screens/home.tsx";
import { createHttpTransport, createStore, loadClientId, useStore, type Store } from "./store/index.ts";
import "./style.css";

const store = createStore({ clientId: loadClientId(), transport: createHttpTransport() });

function SyncIndicator({ store }: { store: Store }) {
  const { status, pending } = useStore(store);
  if (status !== "error") return null;
  return (
    <button type="button" class="sync-error" data-testid="sync-error" onClick={() => void store.sync()}>
      Sincronizzazione non riuscita{pending > 0 ? ` (${pending} da inviare)` : ""}. Riprova
    </button>
  );
}

function App() {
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
      <Home store={store} />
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
