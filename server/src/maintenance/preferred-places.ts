import { fallbackPlace, linkedPlaces, plan, type DomainEvent } from "@tamia/domain";
import { runMaintenance, type Fix } from "./run.ts";

const USAGE = "usage: bun run preferred-places --author <login>   (needs DATABASE_PATH)";

/**
 * Gives a preferred place to every item tied to places but without one (data written before
 * the rule existed): the cheapest place, else the first available one by name. Idempotent.
 */
export const fillPreferredPlaces: Fix = (state, ctx) => {
  const events: DomainEvent[] = [];
  let checked = 0;
  for (const item of state.items.values()) {
    if (linkedPlaces(state, item.id).length === 0) continue;
    checked++;
    if (item.placeId !== null) continue;
    const place = fallbackPlace(state, item.id);
    if (place) events.push(...plan(state, { type: "editItem", itemId: item.id, fields: { placeId: place.id } }, ctx));
  }
  return { events, counts: { linkedItems: checked, preferredSet: events.length } };
};

if (import.meta.main) {
  process.exit(runMaintenance(process.argv.slice(2), process.env, (text) => console.log(text), USAGE, fillPreferredPlaces));
}
