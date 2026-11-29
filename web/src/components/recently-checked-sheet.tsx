/** @jsxImportSource preact */
import { recentlyChecked, type DomainEvent, type ItemState } from "@tamia/domain";
import { useMemo } from "preact/hooks";
import { formatUnitPrice } from "../format.ts";
import { useStore, type Store } from "../store/index.ts";
import { CloseIcon } from "./icons.tsx";
import { bestPriceForItem } from "./quick-add.tsx";

export const RECENT_LIMIT = 30;

export interface RecentEntry {
  event: DomainEvent;
  itemName: string;
  meta: string;
}

export interface RecentlyCheckedViewProps {
  entries: readonly RecentEntry[];
  onClose(): void;
  onRestore(entry: RecentEntry): void;
}

export interface RecentlyCheckedSheetProps {
  store: Store;
  open: boolean;
  onClose(): void;
  onRestored?(itemName: string, events: DomainEvent[]): void;
}

/** Dispatches the intent that puts a recently checked item back into its previous state. */
export function restoreCheckedItem(store: Store, itemId: string, event: DomainEvent): DomainEvent[] {
  if (event.field === "state") {
    return store.dispatch({ type: "setState", itemId, state: (event.prev as ItemState | undefined) ?? "needed" });
  }
  return store.dispatch({ type: "editItem", itemId, fields: { boughtAt: (event.prev as number | undefined) ?? null } });
}

function formatCheckedAt(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return `Oggi, ${time}`;
  const day = `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
  return `${day} ${time}`;
}

/** Presentational bottom sheet for recently checked items. */
export function RecentlyCheckedView({ entries, onClose, onRestore }: RecentlyCheckedViewProps) {
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <section
        class="sheet bottom-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Spuntati di recente"
        onClick={(e) => e.stopPropagation()}
      >
        <div class="sheet-handle-bar">
          <div class="sheet-handle" />
        </div>
        <div class="sheet-header">
          <div>
            <h3 class="sheet-title">Spuntati di recente</h3>
            <p class="sheet-subtitle">Recupera in un tocco gli articoli archiviati</p>
          </div>
          <button type="button" class="sheet-close" aria-label="Chiudi" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div class="sheet-body thin-scroll">
          {entries.length === 0 ? (
            <p class="sheet-empty">Nessun articolo spuntato di recente.</p>
          ) : (
            <ul class="history-list">
              {entries.map((entry) => (
                <li key={entry.event.id} class="history-card">
                  <div class="history-card-info">
                    <p class="history-card-name">{entry.itemName}</p>
                    <p class="history-card-meta">{entry.meta}</p>
                  </div>
                  <button
                    type="button"
                    class="restore-btn"
                    aria-label={`Rimetti ${entry.itemName} com'era`}
                    onClick={() => onRestore(entry)}
                  >
                    Ripristina
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

/** Bottom sheet listing recently checked items with one-tap restore. */
export function RecentlyCheckedSheet({ store, open, onClose, onRestored }: RecentlyCheckedSheetProps) {
  const { domain, log } = useStore(store);
  const recent = useMemo(() => recentlyChecked(log, RECENT_LIMIT), [log]);

  if (!open) return null;

  const entries: RecentEntry[] = [];
  for (const event of recent) {
    const item = domain.items.get(event.entityId);
    if (!item) continue;
    const best = bestPriceForItem(domain, item.id);
    const parts = [formatCheckedAt(event.at), event.author];
    if (best) parts.push(`${best.placeName} ${formatUnitPrice(best.cents, item.unit)}`);
    entries.push({ event, itemName: item.name, meta: parts.join(" · ") });
  }

  return (
    <RecentlyCheckedView
      entries={entries}
      onClose={onClose}
      onRestore={(entry) => {
        const events = restoreCheckedItem(store, entry.event.entityId, entry.event);
        onRestored?.(entry.itemName, events);
        onClose();
      }}
    />
  );
}
