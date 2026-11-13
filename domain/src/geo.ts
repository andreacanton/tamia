import type { Position } from "./model.ts";
import type { DomainState, Place } from "./project.ts";

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export function distanceMeters(a: Position, b: Position): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The place whose radius contains `position`, nearest centre first; places without a position are ignored. */
export function nearestPlace(state: DomainState, position: Position): Place | null {
  let best: Place | null = null;
  let bestDistance = Infinity;
  for (const place of state.places.values()) {
    if (!place.position) continue;
    const d = distanceMeters(place.position, position);
    if (d <= place.radius && d < bestDistance) {
      best = place;
      bestDistance = d;
    }
  }
  return best;
}
