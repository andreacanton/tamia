import {
  DomainError,
  applyEvents,
  linkedPlaces,
  plan,
  priceKey,
  quantityUnitsFor,
  suggestedPlace,
  type DomainEvent,
  type DomainState,
  type Intent,
  type Item,
  type ItemState,
  type Place,
  type PlaceChange,
  type PriceValue,
  type SheetFields,
  type Unit,
} from "@tamia/domain";
import { useMemo, useState } from "preact/hooks";
import { centsToInput, inputToCents, localDay } from "./format.ts";
import { useStore, type Store } from "./store/index.ts";

/** What the item sheet shows and edits before Save: the text fields as typed, and the changes to the places. */
export interface ItemDraft {
  name: string;
  quantity: string;
  unit: Unit;
  state: ItemState;
  threshold: string;
  note: string;
  /** One entry per place touched, in the order they were first touched. */
  places: readonly PlaceChange[];
  /** The place given the star by hand; undefined when the preferred place just follows the other changes. */
  preferredPlaceId?: string;
}

export type DraftField = "name" | "quantity" | "unit" | "state" | "threshold" | "note";
type SaveIntent = Extract<Intent, { type: "saveItem" }>;

export const openDraft = (item: Item): ItemDraft => ({
  name: item.name,
  quantity: item.quantity ?? "",
  unit: item.unit,
  state: item.state,
  threshold: centsToInput(item.threshold),
  note: item.note,
  places: [],
});

/** The schedule of a memo; anything else has none, whatever an older app left on it. */
const sheetSchedule = ({ state, dueOn, repeat, noticeDays }: Item): Pick<SheetFields, "dueOn" | "repeat" | "noticeDays"> =>
  state === "reminder" ? { dueOn, repeat, noticeDays } : { dueOn: null, repeat: null, noticeDays: 0 };

const sheetFields = (item: Item): SheetFields => {
  const { name, quantity, unit, state, threshold, note } = item;
  return { name, quantity, unit, state, threshold, note, ...sheetSchedule(item) };
};

/** The unit the item will have after Save: the one chosen here, else the current one (another phone may have changed it). */
export const draftUnit = (domain: DomainState, opened: Item, draft: ItemDraft): Unit =>
  draft.unit !== opened.unit ? draft.unit : (domain.items.get(opened.id)?.unit ?? opened.unit);

/** The place changes that still make sense in `unit`: a price typed in another unit is dropped, its place stays linked. */
function placesFor(draft: ItemDraft, unit: Unit): PlaceChange[] {
  return draft.places.map((change) => {
    if (!change.price || quantityUnitsFor(unit).includes(change.price.quantityUnit)) return change;
    const { price: _, ...rest } = change;
    return { ...rest, available: true };
  });
}

/** The save of the draft. A place deleted on another phone while the sheet was open is left out of it. */
const intentFor = (domain: DomainState, opened: Item, draft: ItemDraft, fields: SheetFields): SaveIntent => ({
  type: "saveItem",
  itemId: opened.id,
  opened: sheetFields(opened),
  fields,
  places: placesFor(draft, draftUnit(domain, opened, draft)).filter((c) => domain.places.has(c.placeId)),
  ...(draft.preferredPlaceId !== undefined && domain.places.has(draft.preferredPlaceId) && { preferredPlaceId: draft.preferredPlaceId }),
});

/** The state as it would be after saving the unit and the places of the draft. Throws a `DomainError` when they cannot be saved. */
export function previewPlaces(domain: DomainState, opened: Item, draft: ItemDraft): DomainState {
  let n = 0;
  const intent = intentFor(domain, opened, draft, { ...sheetFields(opened), unit: draft.unit });
  const ctx = { now: Number.MAX_SAFE_INTEGER, clientId: "draft", newId: () => `draft-${++n}`, today: localDay() };
  return applyEvents(domain, plan(domain, intent, ctx));
}

const withChange = (draft: ItemDraft, placeId: string, next: PlaceChange | null): ItemDraft => {
  const at = draft.places.findIndex((c) => c.placeId === placeId);
  const places = [...draft.places];
  if (at === -1) {
    if (next) places.push(next);
  } else places.splice(at, 1, ...(next ? [next] : []));
  return { ...draft, places };
};

const changeAt = (draft: ItemDraft, placeId: string): PlaceChange => draft.places.find((c) => c.placeId === placeId) ?? { placeId };

/** Links a place with no price. */
export const linkInDraft = (draft: ItemDraft, placeId: string): ItemDraft =>
  withChange(draft, placeId, { ...changeAt(draft, placeId), available: true });

export const priceInDraft = (draft: ItemDraft, placeId: string, price: NonNullable<PlaceChange["price"]>): ItemDraft =>
  withChange(draft, placeId, { ...changeAt(draft, placeId), price });

/** Unlinks a place; one that was linked only in the draft just leaves it. A star given to it by hand goes too. */
export function unlinkInDraft(domain: DomainState, opened: Item, draft: ItemDraft, placeId: string): ItemDraft {
  const linked = linkedPlaces(domain, opened.id).some((p) => p.id === placeId);
  const next = withChange(draft, placeId, linked ? { placeId, unlink: true } : null);
  return next.preferredPlaceId === placeId ? { ...next, preferredPlaceId: undefined } : next;
}

/** Moves the star; moving it back to where it would be anyway leaves the preferred place untouched. */
export function starInDraft(domain: DomainState, opened: Item, draft: ItemDraft, placeId: string): ItemDraft {
  const free = { ...draft, preferredPlaceId: undefined };
  return previewPlaces(domain, opened, free).items.get(opened.id)?.placeId === placeId ? free : { ...draft, preferredPlaceId: placeId };
}

/** True when saving removes a stored price only because its unit is no longer the item's. */
export function losesPrices(domain: DomainState, opened: Item, draft: ItemDraft): boolean {
  const unit = draftUnit(domain, opened, draft);
  if (unit === domain.items.get(opened.id)?.unit) return false;
  const replaced = new Set(placesFor(draft, unit).filter((c) => c.unlink || c.price).map((c) => c.placeId));
  return [...domain.places.keys()].some((id) => domain.prices.has(priceKey(opened.id, id)) && !replaced.has(id));
}

export type SaveDraftResult = { ok: true; events: DomainEvent[] } | { ok: false; error: string };

/** Saves the whole draft with one `saveItem` intent. No change dispatches no event. */
export function saveDraft(store: Store, opened: Item, draft: ItemDraft): SaveDraftResult {
  const threshold = draft.threshold === centsToInput(opened.threshold) ? opened.threshold : inputToCents(draft.threshold);
  if (threshold === undefined) return { ok: false, error: "La soglia deve essere un importo, ad esempio 9,00." };
  const fields: SheetFields = {
    name: draft.name,
    quantity: draft.quantity === "" ? null : draft.quantity,
    unit: draft.unit,
    state: draft.state,
    threshold,
    note: draft.note,
    // Not edited here yet: passed through as opened.
    ...sheetSchedule(opened),
  };
  try {
    return { ok: true, events: store.dispatch(intentFor(store.getState().domain, opened, draft, fields)) };
  } catch (err) {
    return { ok: false, error: err instanceof DomainError ? err.message : "Salvataggio non riuscito." };
  }
}

export interface DraftPlaceRow {
  place: Place;
  price: PriceValue | null;
  starred: boolean;
}

/**
 * The draft of the item sheet. Nothing reaches the store before `save`; closing the sheet drops it.
 * The rows of the places show the current data with the draft applied, through the same `plan` as Save.
 */
export function useItemDraft(store: Store, item: Item) {
  const { domain } = useStore(store);
  const [opened] = useState(item);
  const [draft, setDraft] = useState(() => openDraft(item));

  const { unit: chosenUnit, places, preferredPlaceId } = draft;
  const preview = useMemo(() => {
    try {
      return previewPlaces(domain, opened, draft);
    } catch {
      return domain;
    }
  }, [domain, opened, chosenUnit, places, preferredPlaceId]);

  // Old data may still lack a preferred place: the star then shows the place the app suggests.
  const starredId = suggestedPlace(preview, opened.id)?.id ?? null;
  const rows: DraftPlaceRow[] = linkedPlaces(preview, opened.id).map((place) => ({
    place,
    price: preview.prices.get(priceKey(opened.id, place.id)) ?? null,
    starred: place.id === starredId,
  }));

  /** Applies `next` unless the domain refuses it; returns the reason. */
  function tryDraft(next: ItemDraft): string | null {
    try {
      previewPlaces(domain, opened, next);
    } catch (err) {
      return err instanceof DomainError ? err.message : "Operazione non riuscita.";
    }
    setDraft(next);
    return null;
  }

  return {
    draft,
    unit: draftUnit(domain, opened, draft),
    rows,
    set: <F extends DraftField>(field: F, value: ItemDraft[F]) => setDraft((d) => ({ ...d, [field]: value })),
    link: (placeId: string) => tryDraft(linkInDraft(draft, placeId)),
    price: (placeId: string, price: NonNullable<PlaceChange["price"]>) => tryDraft(priceInDraft(draft, placeId, price)),
    unlink: (placeId: string) => tryDraft(unlinkInDraft(domain, opened, draft, placeId)),
    star: (placeId: string) => tryDraft(starInDraft(domain, opened, draft, placeId)),
    opened,
  };
}
