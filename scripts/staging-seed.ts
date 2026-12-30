// Invented data for the staging deployment, sent through the API of the server on PORT.
// scripts/staging.sh runs it inside the container, from standard input: no imports.
// It does nothing when the log already holds events.
const url = `http://127.0.0.1:${process.env.PORT ?? 3200}/api/events`;
const identity = { "Tailscale-User-Login": "seed@example.com", "Tailscale-User-Name": "Dati di prova" };
const today = new Date().toISOString().slice(0, 10);

const events: object[] = [];
const start = Date.now() - 60_000;
/** One event per field, a millisecond apart. */
function set(entity: string, entityId: string, fields: Record<string, unknown>) {
  for (const [field, value] of Object.entries(fields)) {
    events.push({ id: crypto.randomUUID(), entity, entityId, field, value, at: start + events.length, clientId: "staging-seed" });
  }
}

set("place", "store-a", { name: "Negozio A", position: null, radius: 100, favorite: true });
set("place", "store-b", { name: "Negozio B", position: null, radius: 100, favorite: true });
set("place", "store-c", { name: "Negozio C", position: null, radius: 100, favorite: false });

interface Row {
  name: string;
  unit: "kg" | "l" | "piece";
  state: "needed" | "watchlist" | "catalog";
  place?: string;
  quantity?: string;
  threshold?: number;
  /** Place, euro cents per unit, brand. */
  prices?: [place: string, cents: number, brand?: string][];
}

const rows: Row[] = [
  { name: "Mele di prova", unit: "kg", state: "needed", place: "store-a", quantity: "2", prices: [["store-a", 220], ["store-b", 195]] },
  { name: "Pasta finta", unit: "kg", state: "needed", place: "store-a", quantity: "3", prices: [["store-a", 180, "Marca Uno"], ["store-a", 240, "Marca Due"]] },
  { name: "Latte immaginario", unit: "l", state: "needed", place: "store-b", prices: [["store-b", 145]] },
  { name: "Pane inventato", unit: "kg", state: "needed", quantity: "500 g" },
  { name: "Sapone d'esempio", unit: "piece", state: "needed", place: "store-c", prices: [["store-c", 199]] },
  { name: "Olio di prova", unit: "l", state: "watchlist", place: "store-a", threshold: 700, prices: [["store-a", 890], ["store-b", 650]] },
  { name: "Caffè finto", unit: "kg", state: "watchlist", place: "store-b", threshold: 1200, prices: [["store-b", 1390]] },
  { name: "Riso d'esempio", unit: "kg", state: "catalog", place: "store-a", prices: [["store-a", 260]] },
  { name: "Biscotti inventati", unit: "kg", state: "catalog", place: "store-b" },
];
rows.forEach(({ name, unit, state, place = null, quantity = null, threshold = null, prices = [] }, i) => {
  const id = `item-${i + 1}`;
  set("item", id, { name, unit, state, placeId: place, quantity, threshold, note: "" });
  for (const [store, cents, brand] of prices) {
    // As `priceKey` in the domain module writes it.
    const key = brand ? `${id}|${store}|${brand.toLowerCase()}` : `${id}|${store}`;
    set("price", key, { price: { cents, observedOn: today, ...(brand && { brand }) } });
  }
});
set("item", "memo-1", { name: "Promemoria di prova", state: "reminder", dueOn: today, noticeDays: 0 });
set("item", "memo-2", { name: "Memo ricorrente finto", state: "reminder", dueOn: today, noticeDays: 0, repeat: { every: 1, unit: "month", from: "done" } });

async function call(input: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(input, { ...init, headers: { ...identity, "Content-Type": "application/json" } });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

const log = (await call(`${url}?limit=1`)) as { events: unknown[] };
if (log.events.length > 0) {
  console.log("data kept: the log is not empty");
} else {
  await call(url, { method: "POST", body: JSON.stringify({ events }) });
  console.log(`${events.length} invented events stored`);
}

export {};
