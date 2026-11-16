// Pure Web Mercator geometry for the hand-written map picker. No I/O, no DOM.

export const TILE_SIZE = 256;
export const MIN_ZOOM = 0;
export const MAX_ZOOM = 19;
const MAX_LAT = 85.0511287798066;
const EARTH_CIRCUMFERENCE_M = 40075016.68557849;

export interface LatLon {
  lat: number;
  lon: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface TileRange {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

const worldSize = (zoom: number) => TILE_SIZE * 2 ** zoom;

/** Lat/lon to absolute pixel coordinates of the whole world at `zoom`. */
export function latLonToWorld({ lat, lon }: LatLon, zoom: number): Point {
  const size = worldSize(zoom);
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Inverse of `latLonToWorld`. */
export function worldToLatLon({ x, y }: Point, zoom: number): LatLon {
  const size = worldSize(zoom);
  return {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI,
    lon: (x / size) * 360 - 180,
  };
}

/** Inclusive range of tiles covering the viewport; y is clamped to the world, x is not wrapped. */
export function visibleTiles(centre: LatLon, zoom: number, size: Size): TileRange {
  const c = latLonToWorld(centre, zoom);
  const last = 2 ** zoom - 1;
  const tile = (v: number) => Math.floor(v / TILE_SIZE);
  return {
    xMin: tile(c.x - size.width / 2),
    xMax: tile(c.x + size.width / 2),
    yMin: Math.max(0, tile(c.y - size.height / 2)),
    yMax: Math.min(last, tile(c.y + size.height / 2)),
  };
}

/** Ground metres covered by one screen pixel at a latitude and zoom. */
export function metersPerPixel(lat: number, zoom: number): number {
  return (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / worldSize(zoom);
}

const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/**
 * The same point brought inside the projected world: latitude clamped to ±85.0511°, longitude in
 * [-180, 180). Points already inside come back unchanged, so the map centre and the picked point agree.
 */
export function toMapBounds({ lat, lon }: LatLon): LatLon {
  return { lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon: lon >= -180 && lon < 180 ? lon : wrapLon(lon) };
}

/**
 * Screen point (pixels from the viewport's top-left corner) to lat/lon, for a map of `size`
 * centred on `centre`. Latitude stays inside the projected world, longitude in [-180, 180).
 */
export function screenToLatLon(point: Point, centre: LatLon, zoom: number, size: Size): LatLon {
  const c = latLonToWorld(centre, zoom);
  const y = Math.max(0, Math.min(worldSize(zoom), c.y + point.y - size.height / 2));
  const ll = worldToLatLon({ x: c.x + point.x - size.width / 2, y }, zoom);
  return { lat: ll.lat, lon: wrapLon(ll.lon) };
}

/** World pixel to screen point, for a map of `size` centred on `centre`. */
export function worldToScreen(world: Point, centre: LatLon, zoom: number, size: Size): Point {
  const c = latLonToWorld(centre, zoom);
  return { x: world.x - c.x + size.width / 2, y: world.y - c.y + size.height / 2 };
}

/** Lat/lon to screen point; inverse of `screenToLatLon` inside the projected world. */
export function latLonToScreen(position: LatLon, centre: LatLon, zoom: number, size: Size): Point {
  return worldToScreen(latLonToWorld(position, zoom), centre, zoom, size);
}
