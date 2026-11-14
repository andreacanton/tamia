/** A visit to a place is over when its last check is older than this. */
export const VISIT_GAP_MS = 2 * 60 * 60 * 1000;

interface Visit {
  count: number;
  lastCheckAt: number;
}

// Module level, so leaving Store mode (to "Luoghi" and back) does not restart the count.
const visits = new Map<string, Visit>();

/** Called when a place's Store mode opens: forgets the count if the last check there is too old. */
export function openVisit(placeId: string, now = Date.now()): void {
  const visit = visits.get(placeId);
  if (visit && now - visit.lastCheckAt > VISIT_GAP_MS) visits.delete(placeId);
}

/** Index to give the next check at this place. */
export function nextCheckIndex(placeId: string): number {
  return visits.get(placeId)?.count ?? 0;
}

/** Counts one check at the place. */
export function recordCheck(placeId: string, now = Date.now()): void {
  visits.set(placeId, { count: nextCheckIndex(placeId) + 1, lastCheckAt: now });
}

/** Takes one check back (the user undid it). */
export function undoCheck(placeId: string): void {
  const visit = visits.get(placeId);
  if (!visit) return;
  if (visit.count <= 1) visits.delete(placeId);
  else visits.set(placeId, { ...visit, count: visit.count - 1 });
}

export function resetVisits(): void {
  visits.clear();
}
