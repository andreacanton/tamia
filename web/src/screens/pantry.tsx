/** @jsxImportSource preact */
import { pantryView } from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { ChevronLeftIcon, PlusIcon } from "../components/icons.tsx";
import { useListMotion } from "../components/list-motion.ts";
import { FloatingUndoToast, ListSkeleton } from "../components/list-sections.tsx";
import { PantryAdd } from "../components/pantry-add.tsx";
import { allPantryRows, ChooseLotsSheet, ConsumeBar, PantryList } from "../components/pantry-list.tsx";
import { pantryActions } from "../pantry-actions.ts";
import { lotsOfItem, selectedPieces, usePantrySelection } from "../pantry-selection.ts";
import { useStore, type Store } from "../store/index.ts";
import { useListActions } from "../use-list-actions.ts";
import { useToday } from "../use-today.ts";
import { ItemSheet } from "./item-sheet.tsx";

/** Sticky header of the "Dispensa" screen, like the "Memo" one. */
export function PantryHeader({ store, onAdd }: { store: Store; onAdd(): void }) {
  const { domain } = useStore(store);
  const today = useToday();
  const { toConsume, stock } = useMemo(() => pantryView(domain, today), [domain, today]);
  return (
    <header class="places-nav">
      <a href="#/" class="places-back" aria-label="Torna a Casa">
        <ChevronLeftIcon size={20} />
      </a>
      <div class="places-header-info">
        <h2 class="places-title">Dispensa</h2>
        <p class="places-subtitle">
          {toConsume.length} da consumare · {stock.length} in scorta
        </p>
      </div>
      <button type="button" class="places-add-btn" aria-label="Aggiungi alla dispensa" onClick={onAdd}>
        <PlusIcon size={16} />
        <span>Aggiungi</span>
      </button>
    </header>
  );
}

/** "Dispensa": what is at home, to consume or buy again. The header is `PantryHeader`. */
export function Pantry({ store, adding, onAdding }: { store: Store; adding: boolean; onAdding(adding: boolean): void }) {
  const { domain, loading } = useStore(store);
  const today = useToday();
  const view = useMemo(() => pantryView(domain, today), [domain, today]);
  const rows = useMemo(() => [...view.toConsume, ...view.stock, ...view.later], [view]);
  const { selection, setItemPieces, setLot, clear } = usePantrySelection(rows);
  const [choosingId, setChoosingId] = useState<string | null>(null);

  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  /** An item picked by "Aggiungi": its sheet opens on the "Dispensa" tab. */
  const [sheetTab, setSheetTab] = useState<"details" | "pantry">("details");
  const openSheet = (id: string, tab: "details" | "pantry" = "details") => {
    setSheetTab(tab);
    setSheetItemId(id);
  };
  const motion = useListMotion([view.toConsume, view.stock, view.later].map((g) => g.map((r) => r.key).join()).join("|"));
  const { error, toast, offer, undo, run } = useListActions(store, motion.markChecked);
  const { consume, rebuy, step } = pantryActions(store, run, offer);

  const sheetItem = sheetItemId ? domain.items.get(sheetItemId) : undefined;

  return (
    <>
      {error ? (
        <p role="alert" class="error">
          {error}
        </p>
      ) : null}

      {adding ? (
        <PantryAdd
          store={store}
          domain={domain}
          onClose={() => onAdding(false)}
          onPick={(id) => {
            onAdding(false);
            openSheet(id, "pantry");
          }}
        />
      ) : null}

      {loading ? (
        <ListSkeleton />
      ) : (
        <div class="sections-stack" ref={motion.stackRef}>
          <PantryList
            view={view}
            today={today}
            selection={selection}
            onSelect={setItemPieces}
            onChoose={setChoosingId}
            onStock={step}
            onOpen={openSheet}
            onRebuy={(id) => rebuy([id])}
          />
          <div class="row-ghosts" ref={motion.layerRef} aria-hidden="true" />
        </div>
      )}

      <ConsumeBar pieces={selectedPieces(selection)} onConsume={() => consume(selection, clear)} onClear={clear} />

      {choosingId ? (
        <ChooseLotsSheet
          name={domain.items.get(choosingId)?.name ?? ""}
          lots={lotsOfItem(allPantryRows(view), choosingId)}
          today={today}
          selection={selection}
          onSet={setLot}
          onClose={() => setChoosingId(null)}
        />
      ) : null}

      {sheetItem ? (
        <ItemSheet
          key={sheetItem.id}
          store={store}
          item={sheetItem}
          initialTab={sheetTab}
          onClose={() => setSheetItemId(null)}
          onSaved={(name, events) => offer(`Modificato: ${name}`, events)}
          onDeleted={(name, events) => offer(`Eliminato: ${name}`, events)}
        />
      ) : null}

      <FloatingUndoToast toast={toast} onUndo={undo} />
    </>
  );
}
