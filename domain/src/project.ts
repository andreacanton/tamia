import { DEFAULT_RADIUS_M, ENTITIES, currentPrice, type DomainEvent, type Entity, type ItemFields, type PlaceFields, type PriceValue } from "./model.ts";
import { DEFAULT_EXPIRY_NOTICE_DAYS, byExpiry, parseLotKey, readBoughtLots, type Lot } from "./pantry.ts";

/** `lots` is what the log says is at home; `lotsOf` reads it by what is followed of the item. */
export type Item = ItemFields & { id: string; lots: readonly Lot[] };
export type Place = PlaceFields & { id: string };

const NO_LOTS: readonly Lot[] = [];

interface Slot {
  entity: Entity;
  entityId: string;
  field: string;
  value: unknown;
  at: number;
  clientId: string;
  id: string;
}

/** True when `a` comes after `b` in the `(at, clientId, id)` order. */
const wins = (a: Slot, b: Slot): boolean =>
  a.at !== b.at ? a.at > b.at : a.clientId !== b.clientId ? a.clientId > b.clientId : a.id > b.id;

const slotKey = (entity: string, entityId: string, field: string) => `${entity}\u0000${entityId}\u0000${field}`;

/**
 * The log projected into items with their lots, places, prices and routes. Immutable: `applyEvents` returns a new state.
 * The per-field clocks stay private; only the current values are readable.
 */
export class DomainState {
  static readonly empty = new DomainState(new Map());

  readonly #slots: ReadonlyMap<string, Slot>;
  readonly items: ReadonlyMap<string, Item>;
  readonly places: ReadonlyMap<string, Place>;
  /** Lowest of the latest unit prices, whatever the brand, by `priceKey(itemId, placeId)`. */
  readonly prices: ReadonlyMap<string, PriceValue>;
  /** Latest unit price of every brand, lowest first, by `priceKey(itemId, placeId)`. */
  readonly brandPrices: ReadonlyMap<string, readonly PriceValue[]>;
  /** Learned weight by `routeKey(itemId, placeId)`. */
  readonly routes: ReadonlyMap<string, number>;
  /** `priceKey(itemId, placeId)` of every item currently marked as available at a place. */
  readonly available: ReadonlySet<string>;

  private constructor(slots: ReadonlyMap<string, Slot>) {
    this.#slots = slots;
    const groups: Record<Entity, Map<string, Record<string, unknown>>> = {
      item: new Map(),
      lot: new Map(),
      place: new Map(),
      price: new Map(),
      route: new Map(),
      availability: new Map(),
    };
    /** Time of the winning `item.state` event, the fallback of `reminderSince`. */
    const stateAt = new Map<string, number>();
    for (const slot of slots.values()) {
      if (slot.entity === "item" && slot.field === "state") stateAt.set(slot.entityId, slot.at);
      const group = groups[slot.entity];
      const fields = group.get(slot.entityId) ?? {};
      fields[slot.field] = slot.value;
      group.set(slot.entityId, fields);
    }
    // Ids are sorted so that the maps do not depend on the order events arrived in.
    const build = <T>(group: Map<string, Record<string, unknown>>, make: (id: string, f: Record<string, unknown>) => T | undefined) => {
      const out = new Map<string, T>();
      for (const id of [...group.keys()].sort()) {
        const made = make(id, group.get(id)!);
        if (made !== undefined) out.set(id, made);
      }
      return out;
    };
    const lots = new Map<string, Lot[]>();
    for (const [key, pieces] of build(groups.lot, (_, f) => (f.pieces as number) || undefined)) {
      const { itemId, expiresOn } = parseLotKey(key)!;
      lots.set(itemId, [...(lots.get(itemId) ?? []), { expiresOn, pieces }]);
    }
    for (const list of lots.values()) list.sort(byExpiry);
    /** Deleting a place leaves its items with no preferred place, whatever their events say. */
    const preferredPlace = (id: string | null) => (id !== null && groups.place.get(id)?.deleted === true ? null : id);
    this.items = build(groups.item, (id, f) =>
      typeof f.name === "string" && f.deleted !== true
        ? {
            id,
            name: f.name,
            unit: (f.unit as Item["unit"]) ?? "piece",
            state: (f.state as Item["state"]) ?? "catalog",
            threshold: (f.threshold as number | null) ?? null,
            placeId: preferredPlace((f.placeId as string | null) ?? null),
            note: (f.note as string) ?? "",
            quantity: (f.quantity as string | null) ?? null,
            boughtAt: (f.boughtAt as number | null) ?? null,
            homeOrder: (f.homeOrder as number | null) ?? null,
            reminderOrder: (f.reminderOrder as number | null) ?? null,
            checkPlace: (f.checkPlace as string | null) ?? null,
            dueOn: (f.dueOn as string | null) ?? null,
            repeat: (f.repeat as Item["repeat"]) ?? null,
            noticeDays: (f.noticeDays as number) ?? 0,
            doneOn: (f.doneOn as string | null) ?? null,
            reminderSince: (f.reminderSince as number | null) ?? (f.state === "reminder" ? stateAt.get(id)! : null),
            track: (f.track as Item["track"]) ?? null,
            expiryNoticeDays: (f.expiryNoticeDays as number) ?? DEFAULT_EXPIRY_NOTICE_DAYS,
            stockMin: (f.stockMin as number | null) ?? null,
            shelfDays: (f.shelfDays as number | null) ?? null,
            putAwayAt: (f.putAwayAt as number | null) ?? null,
            boughtExpiry: readBoughtLots(f.boughtExpiry) ?? null,
            boughtPieces: (f.boughtPieces as number | null) ?? null,
            lots: lots.get(id) ?? NO_LOTS,
          }
        : undefined,
    );
    this.places = build(groups.place, (id, f) =>
      typeof f.name === "string" && f.deleted !== true
        ? {
            id,
            name: f.name,
            position: (f.position as Place["position"]) ?? null,
            radius: (f.radius as number) ?? DEFAULT_RADIUS_M,
            favorite: (f.favorite as boolean) ?? false,
          }
        : undefined,
    );
    const brandPrices = new Map<string, PriceValue[]>();
    for (const [key, { cents, observedOn, brand }] of build(groups.price, (_, f) => (f.price as PriceValue | null | undefined) ?? undefined)) {
      const [itemId, placeId, ...rest] = key.split("|");
      // The key says whether there is a brand; an older app that undoes a change writes the price without its name.
      const suffix = rest.join("|");
      const price: PriceValue = suffix === "" ? { cents, observedOn } : { cents, observedOn, brand: brand ?? suffix };
      const at = `${itemId}|${placeId}`;
      brandPrices.set(at, [...(brandPrices.get(at) ?? []), price]);
    }
    // Keys are sorted, so equal prices stay in the order of their brands, none first.
    for (const prices of brandPrices.values()) prices.sort((a, b) => a.cents - b.cents);
    this.brandPrices = brandPrices;
    this.prices = new Map([...brandPrices].map(([key, prices]) => [key, prices[0]!]));
    this.routes = build(groups.route, (_, f) => (typeof f.weight === "number" ? f.weight : undefined));
    this.available = new Set(build(groups.availability, (_, f) => (f.available === true ? true : undefined)).keys());
  }

  /** Raw current value of a field, undefined when it has never been set. */
  get(entity: Entity, entityId: string, field: string): unknown {
    return this.#slots.get(slotKey(entity, entityId, field))?.value;
  }

  /** State after applying `events`; equal to projecting the union of all events. */
  with(events: Iterable<DomainEvent>): DomainState {
    let slots: Map<string, Slot> | undefined;
    for (const e of events) {
      if (!(ENTITIES as readonly string[]).includes(e.entity)) continue;
      const key = slotKey(e.entity, e.entityId, e.field);
      const value = e.entity === "price" ? currentPrice(e.value) : e.value;
      const next: Slot = { entity: e.entity, entityId: e.entityId, field: e.field, value, at: e.at, clientId: e.clientId, id: e.id };
      const current = (slots ?? this.#slots).get(key);
      if (current && !wins(next, current)) continue;
      slots ??= new Map(this.#slots);
      slots.set(key, next);
    }
    return slots ? new DomainState(slots) : this;
  }
}

/** Per-field last-write-wins projection: same result for any order and for duplicates. */
export const project = (events: Iterable<DomainEvent>): DomainState => DomainState.empty.with(events);

/** Incremental projection, equal to `project` of the union of the earlier and the new events. */
export const applyEvents = (state: DomainState, events: Iterable<DomainEvent>): DomainState => state.with(events);
