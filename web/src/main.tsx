import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { api, type Me } from "./api.ts";
import { allStateLabels } from "./labels.ts";
import "./style.css";

function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.me().then(setMe, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <main>
      <h1>Tamia</h1>
      {error ? <p role="alert">{error}</p> : null}
      {me ? <p data-testid="user-name">Ciao, {me.name ?? me.login}</p> : error ? null : <p>Caricamento…</p>}
      <ul>
        {allStateLabels().map(({ state, label }) => (
          <li key={state} data-state={state}>
            {label}
          </li>
        ))}
      </ul>
    </main>
  );
}

render(<App />, document.getElementById("app")!);
