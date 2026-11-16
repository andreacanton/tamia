import { describe, expect, test } from "bun:test";
import {
  TILE_SIZE,
  latLonToScreen,
  latLonToWorld,
  metersPerPixel,
  screenToLatLon,
  toMapBounds,
  visibleTiles,
  worldToLatLon,
} from "../src/map-geometry.ts";

describe("world pixels", () => {
  test("the origin maps to the middle of the world", () => {
    const w = latLonToWorld({ lat: 0, lon: 0 }, 3);
    expect(w.x).toBeCloseTo((TILE_SIZE * 8) / 2, 6);
    expect(w.y).toBeCloseTo((TILE_SIZE * 8) / 2, 6);
  });

  test("round trips at zoom 18 within 1e-6 degrees", () => {
    for (const p of [
      { lat: 45.4642, lon: 9.19 },
      { lat: -33.8688, lon: 151.2093 },
      { lat: 0.000001, lon: -179.9 },
    ]) {
      const back = worldToLatLon(latLonToWorld(p, 18), 18);
      expect(Math.abs(back.lat - p.lat)).toBeLessThan(1e-6);
      expect(Math.abs(back.lon - p.lon)).toBeLessThan(1e-6);
    }
  });
});

describe("screen points", () => {
  const size = { width: 360, height: 640 };
  const centre = { lat: 45.0703, lon: 7.6869 };

  test("the viewport centre is the map centre", () => {
    const ll = screenToLatLon({ x: 180, y: 320 }, centre, 18, size);
    expect(Math.abs(ll.lat - centre.lat)).toBeLessThan(1e-9);
    expect(Math.abs(ll.lon - centre.lon)).toBeLessThan(1e-9);
  });

  test("round trips screen point and lat/lon at zoom 18 within 1e-6 degrees", () => {
    for (const p of [
      { x: 0, y: 0 },
      { x: 359, y: 639 },
      { x: 97.5, y: 411.25 },
    ]) {
      const ll = screenToLatLon(p, centre, 18, size);
      const back = latLonToScreen(ll, centre, 18, size);
      expect(Math.abs(back.x - p.x)).toBeLessThan(1e-6);
      expect(Math.abs(back.y - p.y)).toBeLessThan(1e-6);
      const again = screenToLatLon(back, centre, 18, size);
      expect(Math.abs(again.lat - ll.lat)).toBeLessThan(1e-6);
      expect(Math.abs(again.lon - ll.lon)).toBeLessThan(1e-6);
    }
  });

  test("a point to the right and below is east and south", () => {
    const ll = screenToLatLon({ x: 280, y: 420 }, centre, 18, size);
    expect(ll.lon).toBeGreaterThan(centre.lon);
    expect(ll.lat).toBeLessThan(centre.lat);
  });

  test("longitude wraps across the antimeridian and latitude stays inside the world", () => {
    const ll = screenToLatLon({ x: 280, y: -1e9 }, { lat: 0, lon: 179.9 }, 2, size);
    expect(ll.lon).toBeGreaterThanOrEqual(-180);
    expect(ll.lon).toBeLessThan(0);
    expect(ll.lat).toBeCloseTo(85.0511287798066, 6);
  });
});

describe("toMapBounds", () => {
  test("leaves a point inside the world unchanged", () => {
    const p = { lat: 45.070312, lon: -7.686856 };
    expect(toMapBounds(p)).toEqual(p);
  });

  test("clamps latitudes beyond the projection and wraps longitude", () => {
    expect(toMapBounds({ lat: 89, lon: 10 }).lat).toBeCloseTo(85.0511287798066, 9);
    expect(toMapBounds({ lat: -90, lon: 10 }).lat).toBeCloseTo(-85.0511287798066, 9);
    expect(toMapBounds({ lat: 0, lon: 180 }).lon).toBe(-180);
  });

  test("the clamped centre is the point the map gives back under the crosshair", () => {
    const centre = toMapBounds({ lat: 89, lon: 10 });
    const ll = screenToLatLon({ x: 50, y: 50 }, centre, 17, { width: 100, height: 100 });
    expect(Math.abs(ll.lat - centre.lat)).toBeLessThan(1e-6);
    expect(Math.abs(ll.lon - centre.lon)).toBeLessThan(1e-6);
  });
});

describe("visibleTiles", () => {
  test("covers the viewport with tiles of the right zoom", () => {
    const size = { width: 500, height: 500 };
    const centre = { lat: 0, lon: 0 };
    const r = visibleTiles(centre, 2, size);
    expect(r.xMin).toBeLessThanOrEqual(r.xMax);
    expect(r.yMin).toBeLessThanOrEqual(r.yMax);
    // world is 4x4 tiles at zoom 2, viewport 2x2 tiles centred on the world middle
    expect(r.xMin).toBe(1);
    expect(r.xMax).toBe(2);
    expect(r.yMin).toBe(1);
    expect(r.yMax).toBe(2);
  });

  test("clamps y to the world and leaves x unwrapped-safe", () => {
    const r = visibleTiles({ lat: 80, lon: 0 }, 1, { width: 2000, height: 2000 });
    expect(r.yMin).toBe(0);
    expect(r.yMax).toBe(1);
  });
});

describe("metersPerPixel", () => {
  test("is about 156543 m at zoom 0 on the equator", () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03, 1);
  });

  test("halves per zoom level and shrinks with latitude", () => {
    expect(metersPerPixel(0, 1)).toBeCloseTo(metersPerPixel(0, 0) / 2, 6);
    expect(metersPerPixel(60, 5)).toBeCloseTo(metersPerPixel(0, 5) / 2, 4);
  });
});
