/** @jsxImportSource preact */
import { putAwayView } from "@tamia/domain";
import { useState } from "preact/hooks";
import { ChevronLeftIcon } from "../components/icons.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { FloatingUndoToast, ListSkeleton } from "../components/list-sections.tsx";
import { PutAwayBar, PutAwayCard, putAwayCount } from "../components/put-away-list.tsx";
import { entryOf, initialDraft, putAwayActions, type CardDraft } from "../put-away.ts";
import { useStore, type Store } from "../store/index.ts";
import { useUndoToast } from "../use-undo-toast.ts";
import { useToday } from "../use-today.ts";
import { ItemSheet } from "./item-sheet.tsx";

/** Sticky header of "Metti via la spesa", like the "Dispensa" one. */
export function PutAwayHeader({ store }: { store: Store }) {
  const { domain } = useStore(store);
  useToday();
  return (
    <header class="places-nav">
      <a href="#/" class="places-back" aria-label="Torna a Casa">
        <ChevronLeftIcon size={20} />
      </a>
      <div class="places-header-info">
        <h2 class="places-title">Metti via la spesa</h2>
        <p class="places-subtitle">{putAwayCount(putAwayView(domain, Date.now()).length)}</p>
      </div>
    </header>
  );
}

/** One card per recent purchase, newest first. The header is `PutAwayHeader`. */
export function PutAway({ store }: { store: Store }) {
  const { domain, loading } = useStore(store);
  const today = useToday();
  // Not memoised: it depends on the time of day, and is cheap.
  const rows = putAwayView(domain, Date.now());

  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  const motion = useListMotion(rows.map((r) => r.item.id).join());
  const { toast, offer, undo } = useUndoToast(store);
  const actions = putAwayActions(store, offer);

  /** What is chosen on each card, for that purchase only; a card nobody touched has the proposal of last time. */
  const cardKey = (row: (typeof rows)[number]) => `${row.item.id}|${row.boughtAt}`;
  const [drafts, setDrafts] = useState<Map<string, CardDraft>>(new Map());
  const draftOf = (row: (typeof rows)[number]) => drafts.get(cardKey(row)) ?? initialDraft(row);
  const ready = rows.flatMap((row) => entryOf(row, draftOf(row)) ?? []);
  const confirm = () => {
    const refused = actions.putAwayMany(ready);
    if (refused.size === 0) return;
    setDrafts((prev) => {
      const next = new Map(prev);
      for (const row of rows) if (refused.has(row.item.id)) next.set(cardKey(row), { ...draftOf(row), error: refused.get(row.item.id)! });
      return next;
    });
  };

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      {loading ? (
        <ListSkeleton />
      ) : (
        <div class="sections-stack" ref={motion.stackRef}>
          {rows.length === 0 ? (
            <div class="empty-card">
              Tutto a posto. <a href="#/dispensa">Vai alla dispensa</a>
            </div>
          ) : (
            <>
              <p class="putaway-intro">Scegli quando scade ogni articolo, poi conferma in fondo: ciò che non scegli resta qui. «Salta» lo lascia fuori.</p>
              <ul class="cards-list">
              {rows.map((row) => (
                <PutAwayCard
                  key={row.item.id}
                  row={row}
                  today={today}
                  actions={actions}
                  onOpen={setSheetItemId}
                  draft={draftOf(row)}
                  onDraft={(change) => setDrafts((prev) => new Map(prev).set(cardKey(row), { ...(prev.get(cardKey(row)) ?? initialDraft(row)), ...change }))}
                />
              ))}
              </ul>
            </>
          )}
          <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
        </div>
      )}

      {rows.length > 0 ? <PutAwayBar ready={ready.length} onConfirm={confirm} /> : null}

      {sheetItem ? (
        <ItemSheet
          key={sheetItem.id}
          store={store}
          item={sheetItem}
          onClose={() => setSheetItemId(null)}
          onSaved={(name, events) => offer(`Modificato: ${name}`, events)}
          onDeleted={(name, events) => offer(`Eliminato: ${name}`, events)}
        />
      ) : null}

      <FloatingUndoToast toast={toast} onUndo={undo} />
    </>
  );
}
