/** @jsxImportSource preact */
import { putAwayView } from "@tamia/domain";
import { useState } from "preact/hooks";
import { ChevronLeftIcon } from "../components/icons.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { FloatingUndoToast, ListSkeleton } from "../components/list-sections.tsx";
import { PutAwayBar, PutAwayItemRow, PutAwaySheet, putAwayCount } from "../components/put-away-list.tsx";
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

  /** What is written on each row, for that purchase only; a row nobody touched has the date written at the shop, if any. */
  const cardKey = (row: (typeof rows)[number]) => `${row.item.id}|${row.boughtAt}`;
  const [drafts, setDrafts] = useState<Map<string, CardDraft>>(new Map());
  const draftOf = (row: (typeof rows)[number]) => drafts.get(cardKey(row)) ?? initialDraft(row);
  const ready = rows.flatMap((row) => entryOf(row, draftOf(row), today) ?? []);
  const [openId, setOpenId] = useState<string | null>(null);
  const openRow = rows.find((r) => r.item.id === openId);
  /** The next purchase still to do, after this one and then from the top; null when this is the last. */
  const nextTodo = (() => {
    if (!openRow) return null;
    const at = rows.indexOf(openRow);
    const others = [...rows.slice(at + 1), ...rows.slice(0, at)];
    return others.find((r) => entryOf(r, draftOf(r), today) === null) ?? null;
  })();
  const setDraft = (row: (typeof rows)[number], change: Partial<CardDraft>) =>
    setDrafts((prev) => new Map(prev).set(cardKey(row), { ...(prev.get(cardKey(row)) ?? initialDraft(row)), ...change }));
  const confirm = () => {
    const refused = actions.putAwayMany(ready);
    setOpenId(null);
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
              <p class="putaway-intro">Tocca un articolo e scrivi la data stampata sulla confezione, poi conferma in fondo: ciò che resta senza data resta qui per qualche giorno.</p>
              <ul class="cards-list">
                {rows.map((row) => (
                  <PutAwayItemRow key={row.item.id} row={row} today={today} draft={draftOf(row)} onOpen={setOpenId} onDraft={(change) => setDraft(row, change)} />
                ))}
              </ul>
            </>
          )}
          <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
        </div>
      )}

      {rows.length > 0 ? <PutAwayBar ready={ready.length} waiting={rows.length - ready.length} onConfirm={confirm} /> : null}

      {openRow ? (
        <PutAwaySheet
          key={openRow.item.id}
          row={openRow}
          today={today}
          actions={actions}
          draft={draftOf(openRow)}
          onDraft={(change) => setDraft(openRow, change)}
          next={nextTodo?.item.name ?? null}
          onNext={() => setOpenId(nextTodo?.item.id ?? null)}
          onClose={() => setOpenId(null)}
        />
      ) : null}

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
