/** Separator between a moved-in prefix (a brand) and the rest of a note. */
export const NOTE_SEPARATOR = " · ";

/** `prefix` put first in `note` (alone when the note is empty), cut to `max` characters. */
export const prependToNote = (prefix: string, note: string, max: number): string =>
  (note.trim() === "" ? prefix : `${prefix}${NOTE_SEPARATOR}${note}`).slice(0, max);

/** Lowercase, accent-free, whitespace-collapsed form used to compare names and queries. */
export const normalizeText = (text: string): string =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

const collator = new Intl.Collator("it");
/** Italian collation, ties broken by id so that orders are stable. */
export const compareByName = (a: { id: string; name: string }, b: { id: string; name: string }): number =>
  collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Favorite places first, then Italian collation, ties broken by id. */
export const comparePlaces = (
  a: { id: string; name: string; favorite: boolean },
  b: { id: string; name: string; favorite: boolean },
): number => (a.favorite === b.favorite ? compareByName(a, b) : a.favorite ? -1 : 1);
