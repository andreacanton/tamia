import { MAX_TEXT, plan, prependToNote, type DomainEvent } from "@tamia/domain";
import { runMaintenance, type Fix } from "./run.ts";

const USAGE = "usage: bun run brand-to-note --author <login>   (needs DATABASE_PATH)";

/**
 * Moves every item's brand (a field the items no longer have) first into its note, then clears
 * the brand in the log so that a second run changes nothing. Historic events stay as they are.
 */
export const brandToNote: Fix = (state, ctx) => {
  const events: DomainEvent[] = [];
  let moved = 0;
  for (const item of state.items.values()) {
    const brand = state.get("item", item.id, "brand");
    if (typeof brand !== "string" || brand.trim() === "") continue;
    events.push(...plan(state, { type: "editItem", itemId: item.id, fields: { note: prependToNote(brand.trim(), item.note, MAX_TEXT) } }, ctx));
    // `brand` is a legacy field: no intent writes it any more, so the clearing event is built here.
    events.push({ id: ctx.newId(), entity: "item", entityId: item.id, field: "brand", value: null, prev: brand, at: ctx.now, clientId: ctx.clientId } as unknown as DomainEvent);
    moved++;
  }
  return { events, counts: { brandsMoved: moved } };
};

if (import.meta.main) {
  process.exit(runMaintenance(process.argv.slice(2), process.env, (text) => console.log(text), USAGE, brandToNote));
}
