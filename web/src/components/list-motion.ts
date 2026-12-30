import { useLayoutEffect, useRef } from "preact/hooks";

export const ROW_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const MOTION_ID = "row-motion";
/** More rows than this coming or going at once (a first sync, a long absence) change without animation. */
const MAX_CHANGES = 6;

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Ends the animations of a list at once, for code that is about to measure its rows. */
export function finishRowMotion(rows: Iterable<Element | null>): void {
  for (const row of rows) for (const a of row?.getAnimations() ?? []) if (a.id === MOTION_ID) a.finish();
}

interface Box {
  el: HTMLElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

const isRow = (key: string) => key.startsWith("item:") || key.startsWith("pantry:") || key.startsWith("cart:") || key.startsWith("putaway:");

/** What to animate between two renders, by `data-motion` key. `null` when too much changed at once. */
export function motionPlan(
  before: ReadonlyMap<string, { top: number }>,
  after: ReadonlyMap<string, { top: number }>,
): { moved: { key: string; dy: number }[]; entered: string[]; left: string[] } | null {
  const entered = [...after.keys()].filter((key) => !before.has(key));
  const left = [...before.keys()].filter((key) => isRow(key) && !after.has(key));
  if (entered.filter(isRow).length + left.length > MAX_CHANGES) return null;
  const moved = [...after]
    .filter(([key]) => before.has(key))
    .map(([key, box]) => ({ key, dy: before.get(key)!.top - box.top }))
    .filter(({ dy }) => Math.abs(dy) >= 1);
  return { moved, entered, left };
}

function measure(stack: HTMLElement): Map<string, Box> {
  const origin = stack.getBoundingClientRect();
  const boxes = new Map<string, Box>();
  for (const el of stack.querySelectorAll<HTMLElement>("[data-motion]")) {
    const r = el.getBoundingClientRect();
    boxes.set(el.dataset.motion!, { el, left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height });
  }
  return boxes;
}

/** Plays a removed row's exit on a copy: ticked if it was checked, on its way out if it was swiped. */
function leave(layer: HTMLElement, box: Box, checked: boolean): void {
  const ghost = box.el.cloneNode(true) as HTMLElement;
  const dx = Number.parseFloat(ghost.style.getPropertyValue("--swipe")) || 0;
  delete ghost.dataset.motion;
  delete ghost.dataset.itemId;
  ghost.classList.add("row-ghost");
  ghost.classList.toggle("is-checked", checked);
  Object.assign(ghost.style, { left: `${box.left - dx}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
  layer.append(ghost);
  const animation = dx
    ? ghost.animate(
        [
          { "--swipe": `${dx}px`, opacity: 1 },
          { "--swipe": `${Math.sign(dx) * (box.width + 16)}px`, opacity: 1, offset: 0.6 },
          { "--swipe": `${Math.sign(dx) * (box.width + 16)}px`, opacity: 0 },
        ],
        { duration: 320, easing: "ease-out", fill: "forwards" },
      )
    : ghost.animate([{ opacity: 1 }, { opacity: 1, offset: checked ? 0.5 : 0 }, { opacity: 0, transform: "scale(0.97)" }], {
        duration: checked ? 360 : 180,
        easing: "ease-out",
        fill: "forwards",
      });
  animation.onfinish = () => ghost.remove();
  animation.oncancel = () => ghost.remove();
}

/**
 * Animates a list when `signature` (its rows, in order) changes: the elements with `data-motion` slide from where
 * they were, new rows fade in with an ochre glow, removed rows leave as copies in `layerRef`. The change itself is
 * immediate: the animation only follows it. Off with `prefers-reduced-motion`.
 */
export function useListMotion(signature: string) {
  const stackRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const last = useRef(signature);
  const before = useRef<Map<string, Box> | null>(null);
  const checked = useRef(new Set<string>());

  // During render, before the DOM changes: the rows are still where the user sees them, also mid-drag or mid-animation.
  if (signature !== last.current) {
    last.current = signature;
    before.current = stackRef.current && !reducedMotion() ? measure(stackRef.current) : null;
  }

  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    const stack = stackRef.current;
    if (!from || !stack || !layerRef.current) return;
    finishRowMotion(stack.querySelectorAll("[data-motion]"));
    const to = measure(stack);
    const plan = motionPlan(from, to);
    if (!plan) return;
    // The rows below wait a moment for the one that leaves.
    const delay = plan.left.length > 0 ? 140 : 0;
    for (const { key, dy } of plan.moved) {
      to.get(key)!.el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], {
        id: MOTION_ID,
        duration: 280,
        delay,
        fill: "backwards",
        easing: ROW_EASING,
      });
    }
    for (const key of plan.entered) {
      const { el } = to.get(key)!;
      el.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { id: MOTION_ID, duration: 260, easing: ROW_EASING });
      if (isRow(key)) el.animate([{ boxShadow: "0 0 0 2px var(--gold)" }, { boxShadow: "0 0 0 2px transparent" }], { duration: 1000, easing: "ease-in" });
    }
    for (const key of plan.left) leave(layerRef.current, from.get(key)!, checked.current.has(key));
  }, [signature]);

  return {
    stackRef,
    layerRef,
    /** Call right before checking an item: its row shows the tick while it leaves, or for a moment if it stays. */
    markChecked(itemId: string) {
      const key = `item:${itemId}`;
      checked.current.add(key);
      requestAnimationFrame(() => {
        checked.current.delete(key);
        const row = stackRef.current?.querySelector<HTMLElement>(`[data-motion="${CSS.escape(key)}"]`);
        if (!row) return;
        row.classList.add("is-checked");
        setTimeout(() => row.classList.remove("is-checked"), 700);
      });
    },
  };
}
