import { describe, expect, test } from "bun:test";
import { motionPlan } from "../src/components/list-motion.ts";
import { swipeAction } from "../src/components/row-swipe.ts";
import { dragCloses } from "../src/components/sheet-drag.ts";
import { ARM_PX, pullDistance } from "../src/use-pull-refresh.ts";

describe("swipeAction", () => {
  test("right checks from 30% of the width, left archives from 40%", () => {
    expect(swipeAction(100, 360)).toBeNull();
    expect(swipeAction(108, 360)).toBe("check");
    expect(swipeAction(-108, 360)).toBeNull();
    expect(swipeAction(-144, 360)).toBe("archive");
  });

  test("a row with no check archives both ways, from 40%", () => {
    expect(swipeAction(108, 360, 0, true)).toBeNull();
    expect(swipeAction(144, 360, 0, true)).toBe("archive");
    expect(swipeAction(-144, 360, 0, true)).toBe("archive");
  });

  test("a flick is enough only when long and in the direction of the swipe", () => {
    expect(swipeAction(60, 360, 0.8)).toBe("check");
    expect(swipeAction(-60, 360, -0.8)).toBe("archive");
    expect(swipeAction(30, 360, 2)).toBeNull();
    expect(swipeAction(60, 360, -0.8)).toBeNull();
    expect(swipeAction(60, 360, 0.2)).toBeNull();
  });
});

describe("dragCloses", () => {
  test("from 30% of a short sheet, from 160 px on a tall one", () => {
    expect(dragCloses(89, 300)).toBe(false);
    expect(dragCloses(90, 300)).toBe(true);
    expect(dragCloses(159, 750)).toBe(false);
    expect(dragCloses(160, 750)).toBe(true);
  });

  test("a flick is enough only when long and downwards", () => {
    expect(dragCloses(50, 750, 0.8)).toBe(true);
    expect(dragCloses(20, 750, 2)).toBe(false);
    expect(dragCloses(50, 750, 0.2)).toBe(false);
    expect(dragCloses(100, 750, -0.8)).toBe(false);
  });
});

describe("motionPlan", () => {
  const at = (entries: Record<string, number>) => new Map(Object.entries(entries).map(([key, top]) => [key, { top }]));

  test("a removed row leaves and what is below slides up from where it was", () => {
    const plan = motionPlan(at({ title: 0, "item:a": 30, "item:b": 100 }), at({ title: 0, "item:b": 30 }));
    expect(plan).toEqual({ moved: [{ key: "item:b", dy: 70 }], entered: [], left: ["item:a"] });
  });

  test("a checked row goes from the list to the cart; only rows leave as copies", () => {
    const plan = motionPlan(at({ "item:a": 30 }), at({ empty: 30, cart: 90, "cart:a": 130 }));
    expect(plan).toEqual({ moved: [], entered: ["empty", "cart", "cart:a"], left: ["item:a"] });
    expect(motionPlan(at({ empty: 30 }), at({ "item:a": 30 }))?.left).toEqual([]);
  });

  test("many rows changing at once are not animated", () => {
    const rows = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`item:${i}`, i * 70]));
    expect(motionPlan(at({}), at(rows))).toBeNull();
  });
});

test("a pull follows the finger less and less, never upwards, and arms after about a sixth of a phone", () => {
  expect(pullDistance(-30)).toBe(0);
  expect(pullDistance(60)).toBeLessThan(ARM_PX);
  expect(pullDistance(130)).toBeGreaterThan(ARM_PX);
  expect(pullDistance(300) - pullDistance(200)).toBeLessThan(pullDistance(200) - pullDistance(100));
  expect(pullDistance(5000)).toBeLessThanOrEqual(90);
});
