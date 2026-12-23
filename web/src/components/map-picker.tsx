/** @jsxImportSource preact */
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  TILE_SIZE,
  metersPerPixel,
  screenToLatLon,
  toMapBounds,
  visibleTiles,
  worldToScreen,
  type LatLon,
  type Point,
  type Size,
} from "../map-geometry.ts";

/** Where the map opens when neither the draft nor the device give a position. */
export const DEFAULT_VIEW = { centre: { lat: 42.5, lon: 12.5 }, zoom: 6 } as const;
/** Zoom used when the map opens on a known position. */
const NEAR_ZOOM = 17;
/** How long the map waits for the device position before falling back to the default view. */
const LOCATE_TIMEOUT_MS = 4000;
/** Pixels moved by an arrow key. */
const KEY_STEP = 64;
/** Below this difference in degrees the map centre and the draft position are the same point (the draft keeps 6 decimals). */
const SAME_POINT = 1e-6;

const tileUrl = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

/** Moves `centre` by a screen offset: the new centre is the point `dx, dy` away from the crosshair. */
const panBy = (centre: LatLon, zoom: number, dx: number, dy: number): LatLon =>
  screenToLatLon({ x: dx, y: dy }, centre, zoom, { width: 0, height: 0 });

const samePoint = (a: LatLon, b: LatLon) => Math.abs(a.lat - b.lat) < SAME_POINT && Math.abs(a.lon - b.lon) < SAME_POINT;

/** `rough` is true while the map shows the default view, which says nothing about where the place is. */
interface View {
  centre: LatLon;
  zoom: number;
  rough: boolean;
}

interface PlaceMapProps {
  /** Position of the editor draft; the map recentres when it changes, without reporting it back. */
  position?: LatLon;
  /** Radius in metres drawn around the centre. */
  radius: number;
  /** Called only when the user moves the map: the point now under the crosshair. */
  onMove(position: LatLon): void;
}

/**
 * Hand-written OpenStreetMap map for the place editor: the point under the fixed crosshair is the
 * place's position. Tiles are requested only for the visible area and only while it is mounted.
 */
export function PlaceMap({ position, radius, onMove }: PlaceMapProps) {
  const [view, setViewState] = useState<View | null>(() =>
    position ? { centre: toMapBounds(position), zoom: NEAR_ZOOM, rough: false } : null,
  );
  // Latest view, read by drag handlers that run more often than renders.
  const viewRef = useRef(view);
  const setView = (next: View) => {
    viewRef.current = next;
    setViewState(next);
  };
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  // Outcome of each tile image by URL; the offline message depends on the tiles visible now.
  const [tileStates, setTileStates] = useState<Record<string, "loaded" | "failed">>({});
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; last: Point } | null>(null);

  // With no position the map tries the device position, then the default view. Only for centring:
  // the draft position stays empty until the user moves the map, so a place can still be saved without one.
  useEffect(() => {
    if (viewRef.current) return;
    let done = false;
    const settle = (next: View) => {
      if (done) return;
      done = true;
      // A position set or dragged meanwhile wins over a late answer.
      if (!viewRef.current) setView(next);
    };
    const fallback = setTimeout(() => settle({ ...DEFAULT_VIEW, rough: true }), LOCATE_TIMEOUT_MS);
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          settle({ centre: toMapBounds({ lat: pos.coords.latitude, lon: pos.coords.longitude }), zoom: NEAR_ZOOM, rough: false }),
        () => settle({ ...DEFAULT_VIEW, rough: true }),
        { timeout: LOCATE_TIMEOUT_MS, maximumAge: 60000 },
      );
    } else settle({ ...DEFAULT_VIEW, rough: true });
    return () => {
      done = true;
      clearTimeout(fallback);
    };
    // Runs once: the initial centre is decided when the map opens.
  }, []);

  // A position set from the device or by "Usa la mia posizione" moves the map.
  useEffect(() => {
    if (!position) return;
    const centre = toMapBounds(position);
    const v = viewRef.current;
    if (v && samePoint(v.centre, centre)) return;
    setView({ centre, zoom: v && !v.rough ? v.zoom : NEAR_ZOOM, rough: false });
  }, [position?.lat, position?.lon]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function pan(dx: number, dy: number) {
    const v = viewRef.current;
    if (!v) return;
    const centre = panBy(v.centre, v.zoom, dx, dy);
    setView({ centre, zoom: v.zoom, rough: false });
    onMove(centre);
  }
  function zoomBy(step: number) {
    const v = viewRef.current;
    if (v) setView({ ...v, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom + step)) });
  }

  function onPointerDown(e: PointerEvent) {
    if (!viewRef.current || drag.current) return;
    // Ignore presses on the zoom buttons and the attribution link.
    if ((e.target as Element).closest("button, a")) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, last: { x: e.clientX, y: e.clientY } };
  }
  function onPointerMove(e: PointerEvent) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    pan(d.last.x - e.clientX, d.last.y - e.clientY);
    d.last = { x: e.clientX, y: e.clientY };
  }
  function onPointerEnd(e: PointerEvent) {
    if (drag.current?.id === e.pointerId) drag.current = null;
  }
  function onKeyDown(e: KeyboardEvent) {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    };
    const move = moves[e.key];
    if (move) {
      e.preventDefault();
      pan(...move);
    } else if (e.key === "+" || e.key === "-") {
      e.preventDefault();
      zoomBy(e.key === "+" ? 1 : -1);
    }
  }

  const tiles: { key: string; src: string; left: number; top: number }[] = [];
  let circle = 0;
  if (view && size.width > 0 && size.height > 0) {
    const { centre, zoom } = view;
    const range = visibleTiles(centre, zoom, size);
    const count = 2 ** zoom;
    for (let x = range.xMin; x <= range.xMax; x++) {
      for (let y = range.yMin; y <= range.yMax; y++) {
        const wrapped = ((x % count) + count) % count;
        const at = worldToScreen({ x: x * TILE_SIZE, y: y * TILE_SIZE }, centre, zoom, size);
        tiles.push({
          key: `${zoom}/${x}/${y}`,
          src: tileUrl(zoom, wrapped, y),
          left: Math.round(at.x),
          top: Math.round(at.y),
        });
      }
    }
    circle = (2 * radius) / metersPerPixel(centre.lat, zoom);
  }
  // The map counts as unavailable when more visible tiles failed than loaded, so one late failure
  // does not cover a drawn map and one late success does not hide a mostly blank one.
  let loaded = 0;
  let failedTiles = 0;
  for (const t of tiles) {
    if (tileStates[t.src] === "loaded") loaded++;
    else if (tileStates[t.src] === "failed") failedTiles++;
  }
  const failed = failedTiles > loaded;
  const settleTile = (src: string, state: "loaded" | "failed") =>
    setTileStates((s) => (s[src] === state ? s : { ...s, [src]: state }));

  return (
    <div
      ref={viewport}
      class="map-viewport"
      role="application"
      aria-label="Mappa"
      aria-roledescription="mappa trascinabile"
      aria-description="Trascina per spostare il punto sotto il mirino"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      {tiles.map((t) => (
        <img
          key={t.key}
          class="map-tile"
          src={t.src}
          alt=""
          draggable={false}
          style={{ left: `${t.left}px`, top: `${t.top}px` }}
          onLoad={() => settleTile(t.src, "loaded")}
          onError={() => settleTile(t.src, "failed")}
        />
      ))}
      {view ? (
        <>
          {circle >= 4 ? <div class="map-radius" style={{ width: `${circle}px`, height: `${circle}px` }} /> : null}
          <svg class="map-crosshair" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <path d="M18 2v10M18 24v10M2 18h10M24 18h10" />
            <circle cx="18" cy="18" r="5" />
          </svg>
        </>
      ) : (
        <p class="map-status">Cerco la posizione…</p>
      )}
      <span class="map-radius-label">Raggio {radius} m</span>
      {failed ? (
        <p class="map-status" role="alert">
          Mappa non disponibile senza rete.
        </p>
      ) : null}
      <div class="map-zoom">
        <button type="button" aria-label="Avvicina" disabled={!view || view.zoom >= MAX_ZOOM} onClick={() => zoomBy(1)}>
          +
        </button>
        <button type="button" aria-label="Allontana" disabled={!view || view.zoom <= MIN_ZOOM} onClick={() => zoomBy(-1)}>
          −
        </button>
      </div>
      <p class="map-attribution">
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
          © OpenStreetMap contributors
        </a>
      </p>
    </div>
  );
}
