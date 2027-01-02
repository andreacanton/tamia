import {
  DomainError,
  MAX_EVERY,
  MAX_STOCK,
  addInterval,
  applyEvents,
  brandKey,
  brandsOf,
  isCalendarDay,
  isStock,
  linkedPlaces,
  lotsOf,
  plan,
  priceKey,
  pricesAt,
  quantityUnitsFor,
  shortestInterval,
  suggestedPlace,
  tracksCount,
  tracksExpiry,
  type DomainEvent,
  type DomainState,
  type Intent,
  type Item,
  type Lot,
  type ItemState,
  type Place,
  type PlaceChange,
  type PriceEntry,
  type PriceValue,
  type RepeatFrom,
  type RepeatUnit,
  type SheetFields,
  type Track,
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
  /** Saved only while the state is "reminder". */
  schedule: ScheduleDraft;
  /** Saved only while the state is not "reminder". */
  pantry: PantryDraft;
  /** One entry per place touched, in the order they were first touched. */
  places: readonly PlaceChange[];
  /** The place given the star by hand; undefined when the preferred place just follows the other changes. */
  preferredPlaceId?: string;
}

export type DraftField = "name" | "quantity" | "unit" | "state" | "threshold" | "note" | "schedule" | "pantry";
type SaveIntent = Extract<Intent, { type: "saveItem" }>;

export const openDraft = (item: Item): ItemDraft => ({
  name: item.name,
  quantity: item.quantity ?? "",
  unit: item.unit,
  state: item.state,
  threshold: centsToInput(item.threshold),
  note: item.note,
  schedule: openSchedule(item),
  pantry: openPantry(item),
  places: [],
});

type ScheduleFields = Pick<SheetFields, "dueOn" | "repeat" | "noticeDays">;

/** The schedule of a memo; anything else has none, whatever an older app left on it. */
const sheetSchedule = ({ state, dueOn, repeat, noticeDays }: Item): ScheduleFields =>
  state === "reminder" ? { dueOn, repeat, noticeDays } : { dueOn: null, repeat: null, noticeDays: 0 };

type PantryFields = Pick<SheetFields, "track" | "expiryNoticeDays" | "stockMin" | "lots">;

const sheetPantry = (item: Item): PantryFields => ({ track: item.track, expiryNoticeDays: item.expiryNoticeDays, stockMin: item.stockMin, lots: lotsOf(item) });

const sheetFields = (item: Item): SheetFields => {
  const { name, quantity, unit, state, threshold, note } = item;
  return { name, quantity, unit, state, threshold, note, ...sheetSchedule(item), ...sheetPantry(item) };
};

export type ScheduleKind = "none" | "once" | "repeat";

/** The schedule of a memo as the sheet edits it. What a kind does not use is kept, to come back with it. */
export interface ScheduleDraft {
  kind: ScheduleKind;
  /** Value of the date input, "" when empty: the day of a memo done once, the next one of a repeating memo. */
  dueOn: string;
  /** As typed. */
  every: string;
  unit: RepeatUnit;
  from: RepeatFrom;
  /** As chosen; a repetition too short for it saves `effectiveNotice`. */
  noticeDays: number;
  /** True while the date is the one proposed for a new repetition: it follows "Ogni". */
  followsEvery: boolean;
}

export function openSchedule(item: Item): ScheduleDraft {
  const { dueOn, repeat, noticeDays } = sheetSchedule(item);
  return {
    kind: repeat ? "repeat" : dueOn ? "once" : "none",
    dueOn: dueOn ?? "",
    every: String(repeat?.every ?? 1),
    unit: repeat?.unit ?? "month",
    from: repeat?.from ?? "done",
    noticeDays,
    followsEvery: false,
  };
}

/** "3" -> 3; anything but a whole number from 1 to 365 -> undefined. */
export function parseEvery(text: string): number | undefined {
  const t = text.trim();
  const n = Number(t);
  return /^\d+$/.test(t) && n >= 1 && n <= MAX_EVERY ? n : undefined;
}

/** One repetition after `today`, or the current date while "Ogni" is not a number. */
function proposedDay({ every, unit, dueOn }: ScheduleDraft, today: string): string {
  const n = parseEvery(every);
  return n === undefined ? dueOn : addInterval(today, n, unit);
}

/** Switches the kind, proposing a date when there is none; an existing one is kept. */
export function chooseKind(schedule: ScheduleDraft, kind: ScheduleKind, today: string): ScheduleDraft {
  const next = { ...schedule, kind };
  if (kind === schedule.kind || kind === "none" || schedule.dueOn !== "") return next;
  return kind === "once" ? { ...next, dueOn: today, followsEvery: false } : { ...next, dueOn: proposedDay(next, today), followsEvery: true };
}

/**
 * The "Si ripete" switch: on proposes a date when there is none; off goes back to the date alone, or to none.
 * A date the switch proposed and nobody wrote goes with it, so on and off again leaves nothing behind.
 */
export function setRepeats(schedule: ScheduleDraft, repeats: boolean, today: string): ScheduleDraft {
  if (repeats) return chooseKind(schedule, "repeat", today);
  if (schedule.followsEvery) return { ...schedule, kind: "none", dueOn: "", followsEvery: false };
  return { ...schedule, kind: schedule.dueOn === "" ? "none" : "once" };
}

export function changeSchedule(
  schedule: ScheduleDraft,
  patch: Partial<Pick<ScheduleDraft, "dueOn" | "every" | "unit" | "from" | "noticeDays">>,
  today: string,
): ScheduleDraft {
  const next = { ...schedule, ...patch };
  if (patch.dueOn !== undefined) {
    // The date alone turns "no date" into "once" and back; a repeating memo stays one.
    const kind = next.kind === "repeat" ? "repeat" : patch.dueOn === "" ? "none" : "once";
    return { ...next, kind, followsEvery: false };
  }
  const newInterval = patch.every !== undefined || patch.unit !== undefined;
  return newInterval && next.followsEvery && next.kind === "repeat" ? { ...next, dueOn: proposedDay(next, today) } : next;
}

const NOTICE_CHOICES = [0, 1, 2, 3, 7, 14, 30];
/** The usual notices and `others`, so that a stored or chosen value outside them is never lost. */
export const withUsualNotices = (...others: number[]): number[] => [...new Set([...NOTICE_CHOICES, ...others])].sort((a, b) => a - b);

/**
 * The notices offered: the usual ones, plus the stored one and the chosen one so they are never lost.
 * A repeating memo only gets those shorter than its repetition.
 */
export function noticeChoices({ kind, every, unit, from, noticeDays }: ScheduleDraft, stored: number): number[] {
  const all = withUsualNotices(stored, noticeDays);
  const n = kind === "repeat" ? parseEvery(every) : undefined;
  return n === undefined ? all : all.filter((days) => days < shortestInterval({ every: n, unit, from }));
}

/** The chosen notice, else the longest one the repetition allows. The choice itself stays in the draft. */
export function effectiveNotice(schedule: ScheduleDraft, stored: number): number {
  const choices = noticeChoices(schedule, stored);
  return choices.includes(schedule.noticeDays) ? schedule.noticeDays : choices.at(-1)!;
}

const sameSchedule = (a: ScheduleDraft, b: ScheduleDraft): boolean =>
  a.kind === b.kind &&
  (a.kind === "none" ||
    (a.dueOn === b.dueOn &&
      a.noticeDays === b.noticeDays &&
      (a.kind === "once" || (a.every === b.every && a.unit === b.unit && a.from === b.from))));

/** The fields an edited schedule saves, or why it cannot be saved. The anchor is the domain's own. */
export function scheduleFields(schedule: ScheduleDraft, stored: number): ScheduleFields | string {
  const { kind, dueOn, unit, from } = schedule;
  if (kind === "none") return { dueOn: null, repeat: null, noticeDays: 0 };
  const every = parseEvery(schedule.every);
  if (kind === "repeat" && every === undefined) return `Scrivi ogni quanto si ripete: un numero intero da 1 a ${MAX_EVERY}.`;
  if (dueOn === "") return kind === "once" ? "Scrivi il giorno del promemoria." : "Scrivi la data della prossima volta.";
  return { dueOn, repeat: kind === "repeat" ? { every: every!, unit, from } : null, noticeDays: effectiveNotice(schedule, stored) };
}

/** One expiry date of an item as the sheet edits it, with its pieces. */
export interface LotFields {
  /** Value of the date input, "" when empty. */
  expiresOn: string;
  /** True while the date input holds part of a date, which its value does not show. */
  halfDate: boolean;
  /** As typed. Used only when the pieces are counted. */
  pieces: string;
}

export const NEW_LOT: LotFields = { expiresOn: "", halfDate: false, pieces: "1" };

/** The pantry of an item as the sheet edits it. What a choice does not use is kept, to come back with it. */
export interface PantryDraft {
  /** Null until something is chosen. */
  track: Track | null;
  /** At least one, edited while the dates are followed. */
  lots: readonly LotFields[];
  noticeDays: number;
  /** Pieces at home, as typed, edited while only they are followed. */
  stock: string;
  /** As typed, "" for none. */
  stockMin: string;
}

export function openPantry(item: Item): PantryDraft {
  const lots = lotsOf(item).map(({ expiresOn, pieces }) => ({ expiresOn: expiresOn ?? "", halfDate: false, pieces: String(pieces) }));
  if (lots.length === 0) lots.push({ ...NEW_LOT, pieces: tracksCount(item.track) ? "0" : "1" });
  return { track: item.track, lots, noticeDays: item.expiryNoticeDays, stock: totalOf(lots), stockMin: String(item.stockMin ?? "") };
}

/** The pieces of all the dates; what is typed in the first while one of them is not a number. */
function totalOf(lots: readonly LotFields[]): string {
  const pieces = lots.map((lot) => parseStock(lot.pieces));
  return lots.length === 1 || pieces.includes(undefined) ? lots[0]!.pieces : String(pieces.reduce((sum: number, n) => sum + n!, 0));
}

/** Switches what to follow. The number typed goes from the pieces alone to the dates and back. */
export function chooseTrack(pantry: PantryDraft, track: Track): PantryDraft {
  const total = totalOf(pantry.lots);
  const next = { ...pantry, track };
  if (tracksExpiry(pantry.track)) next.stock = total;
  // Another number is no longer that of these dates: the first keeps it all.
  else if (tracksCount(pantry.track) && pantry.stock !== total) next.lots = [{ ...pantry.lots[0]!, pieces: pantry.stock }];
  // A date input that comes back comes back empty of what was half typed.
  if (!tracksExpiry(pantry.track)) next.lots = next.lots.map((lot) => ({ ...lot, halfDate: false }));
  return next;
}

/** "3" -> 3; anything but a whole number of pieces -> undefined. */
export function parseStock(text: string): number | undefined {
  const t = text.trim();
  return /^\d+$/.test(t) && isStock(Number(t)) ? Number(t) : undefined;
}

/** One piece more or less, from 1 when there is no number; undefined when there is no such step. */
export function stepStock(text: string, delta: 1 | -1): string | undefined {
  const n = text.trim() === "" ? 0 : parseStock(text);
  return n !== undefined && isStock(n + delta) ? String(n + delta) : undefined;
}

/** True for a date whose counted pieces are none: there is nothing to expire. */
export const nothingToExpire = (track: Track | null, lot: LotFields): boolean => tracksCount(track) && parseStock(lot.pieces) === 0;

const samePantry = (a: PantryDraft, b: PantryDraft): boolean => JSON.stringify(a) === JSON.stringify(b);

const NOT_WHOLE = `I pezzi in casa devono essere un numero intero da 0 a ${MAX_STOCK}.`;

/** The lots an edited pantry saves, or why it cannot be saved. */
function savedLots({ track, lots, stock }: PantryDraft, opened: Item): Lot[] | string {
  const counted = tracksCount(track);
  const typed = tracksExpiry(track) ? lots : [{ ...NEW_LOT, pieces: stock }];
  const out: Lot[] = [];
  for (const lot of typed) {
    const pieces = counted ? parseStock(lot.pieces) : 1;
    if (counted && lot.pieces.trim() === "") return "Scrivi quanti pezzi ci sono in casa.";
    if (pieces === undefined) return NOT_WHOLE;
    if (pieces === 0) continue;
    if (lot.halfDate) return "La data di scadenza è incompleta: riscrivila o lasciala vuota.";
    const day = lot.expiresOn || null;
    if (day !== null && !opened.lots.some((l) => l.expiresOn === day) && !(isCalendarDay(day) && day >= "2000-01-01" && day <= "2100-12-31")) {
      return "La data di scadenza deve essere tra il 2000 e il 2100.";
    }
    // Not counted, no date is nothing at home.
    if (counted || day !== null) out.push({ expiresOn: day, pieces });
  }
  return out;
}

/** The fields an edited pantry saves, or why it cannot be saved. What the choice does not use stays as stored. */
export function pantryFields(pantry: PantryDraft, opened: Item): PantryFields | string {
  const stored = sheetPantry(opened);
  // Untouched goes back as opened, so that a change made meanwhile elsewhere is not written over.
  if (samePantry(pantry, openPantry(opened))) return stored;
  const { track } = pantry;
  const fields: PantryFields = { ...stored, track };
  if (!tracksCount(track) && !tracksExpiry(track)) return fields;
  const lots = savedLots(pantry, opened);
  if (typeof lots === "string") return lots;
  fields.lots = lots;
  if (tracksCount(track)) {
    const min = pantry.stockMin.trim() === "" ? null : parseStock(pantry.stockMin);
    if (min === undefined) return `La soglia dei pezzi deve essere un numero intero da 0 a ${MAX_STOCK}, o vuota.`;
    fields.stockMin = min;
  }
  if (tracksExpiry(track)) fields.expiryNoticeDays = pantry.noticeDays;
  return fields;
}

/** The unit the item will have after Save: the one chosen here, else the current one (another phone may have changed it). */
export const draftUnit = (domain: DomainState, opened: Item, draft: ItemDraft): Unit =>
  draft.unit !== opened.unit ? draft.unit : (domain.items.get(opened.id)?.unit ?? opened.unit);

/** The place changes that still make sense in `unit`: a price typed in another unit is dropped, its place stays linked. */
function placesFor(draft: ItemDraft, unit: Unit): PlaceChange[] {
  return draft.places.map((change) => {
    const prices = change.prices?.filter((p) => quantityUnitsFor(unit).includes(p.quantityUnit));
    return prices?.length === change.prices?.length ? change : { ...change, prices, available: true };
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

const sameBrand = (a: string | undefined, b: string | undefined) => brandKey(a) === brandKey(b);

/** Sets the price of one brand at a place, in place of the one it had in the draft. */
export function priceInDraft(draft: ItemDraft, placeId: string, price: PriceEntry): ItemDraft {
  const change = changeAt(draft, placeId);
  return withChange(draft, placeId, { ...change, prices: [...(change.prices ?? []).filter((p) => !sameBrand(p.brand, price.brand)), price] });
}

/** Removes the price of one brand ("" is the one with no brand). The place stays linked, also with no price left. */
export function clearPriceInDraft(domain: DomainState, opened: Item, draft: ItemDraft, placeId: string, brand: string): ItemDraft {
  const change = changeAt(draft, placeId);
  const next = withChange(draft, placeId, {
    ...change,
    clear: [...(change.clear ?? []).filter((b) => !sameBrand(b, brand)), brand],
    prices: change.prices?.filter((p) => !sameBrand(p.brand, brand)),
  });
  return pricesAt(previewPlaces(domain, opened, next), opened.id, placeId).length > 0 ? next : linkInDraft(next, placeId);
}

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
  const changes = new Map(placesFor(draft, unit).map((c) => [c.placeId, c]));
  return [...domain.places.keys()].some((id) => {
    const { unlink = false, clear = [], prices = [] } = changes.get(id) ?? {};
    const handled = [...clear, ...prices.map((p) => p.brand)];
    return !unlink && pricesAt(domain, opened.id, id).some((stored) => !handled.some((brand) => sameBrand(brand, stored.brand)));
  });
}

/** `tab` is the one of the sheet that holds what was refused. */
export type SaveDraftResult = { ok: true; events: DomainEvent[] } | { ok: false; error: string; tab: "details" | "pantry" };

/** Saves the whole draft with one `saveItem` intent. No change dispatches no event. */
export function saveDraft(store: Store, opened: Item, draft: ItemDraft): SaveDraftResult {
  const threshold = draft.threshold === centsToInput(opened.threshold) ? opened.threshold : inputToCents(draft.threshold);
  if (threshold === undefined) return { ok: false, error: "La soglia deve essere un importo, ad esempio 9,00.", tab: "details" };
  // An untouched schedule goes back as opened, so that one changed meanwhile elsewhere is not written over.
  let schedule = sheetSchedule(opened);
  if (draft.state === "reminder" && !sameSchedule(draft.schedule, openSchedule(opened))) {
    const edited = scheduleFields(draft.schedule, schedule.noticeDays);
    if (typeof edited === "string") return { ok: false, error: edited, tab: "details" };
    schedule = edited;
  }
  // A memo has no pantry: what was typed there before choosing it is dropped.
  const pantry = draft.state === "reminder" ? sheetPantry(opened) : pantryFields(draft.pantry, opened);
  if (typeof pantry === "string") return { ok: false, error: pantry, tab: "pantry" };
  const fields: SheetFields = {
    name: draft.name,
    quantity: draft.quantity === "" ? null : draft.quantity,
    unit: draft.unit,
    state: draft.state,
    threshold,
    note: draft.note,
    ...schedule,
    ...pantry,
  };
  try {
    return { ok: true, events: store.dispatch(intentFor(store.getState().domain, opened, draft, fields)) };
  } catch (err) {
    return { ok: false, error: err instanceof DomainError ? err.message : "Salvataggio non riuscito.", tab: "details" };
  }
}

export interface DraftPlaceRow {
  place: Place;
  /** The lowest price at the place. */
  price: PriceValue | null;
  /** The price of every brand there, lowest first. */
  prices: readonly PriceValue[];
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
    prices: pricesAt(preview, opened.id, place.id),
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
    brands: brandsOf(preview, opened.id),
    set: <F extends DraftField>(field: F, value: ItemDraft[F]) => setDraft((d) => ({ ...d, [field]: value })),
    link: (placeId: string) => tryDraft(linkInDraft(draft, placeId)),
    price: (placeId: string, price: PriceEntry) => tryDraft(priceInDraft(draft, placeId, price)),
    clearPrice: (placeId: string, brand: string) => tryDraft(clearPriceInDraft(domain, opened, draft, placeId, brand)),
    unlink: (placeId: string) => tryDraft(unlinkInDraft(domain, opened, draft, placeId)),
    star: (placeId: string) => tryDraft(starInDraft(domain, opened, draft, placeId)),
    opened,
  };
}
