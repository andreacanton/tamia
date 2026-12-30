import type { TargetedMouseEvent, TargetedPointerEvent } from "preact";
import { useRef } from "preact/hooks";
import { ROW_EASING, reducedMotion } from "./list-motion.ts";

export type SwipeAction = "check" | "archive";

/** Horizontal travel, in px, that turns a press into a swipe; the same travel up or down gives it up. */
const INTENT_PX = 10;
/** Share of the row width that arms each action. Archiving needs more. */
const ARM = { check: 0.3, archive: 0.4 } as const;
/** A flick at least this fast, in px per ms, and this long, in px, is enough. */
const FLICK_SPEED = 0.5;
const FLICK_PX = 56;

/**
 * What releasing a row does. `dx` is the travel in px (right is positive) and `speed` the last speed, in px per ms.
 * With `archiveOnly` both ways archive.
 */
export function swipeAction(dx: number, width: number, speed = 0, archiveOnly = false): SwipeAction | null {
  const action = dx > 0 && !archiveOnly ? "check" : "archive";
  const far = Math.abs(dx) >= width * ARM[action];
  const flick = Math.abs(dx) >= FLICK_PX && Math.abs(speed) >= FLICK_SPEED && Math.sign(speed) === Math.sign(dx);
  return far || flick ? action : null;
}

interface Session {
  pointerId: number;
  row: HTMLElement;
  itemId: string;
  startX: number;
  startY: number;
  width: number;
  archiveOnly: boolean;
  swiping: boolean;
  dx: number;
  speed: number;
  lastX: number;
  lastAt: number;
}

const place = (row: HTMLElement, dx: number) => row.style.setProperty("--swipe", `${dx}px`);

/** Slides a row that stays in the list back to its place. */
function settle(row: HTMLElement, dx: number): void {
  const clear = () => {
    row.classList.remove("is-swiping", "is-armed");
    row.style.removeProperty("--swipe");
  };
  row.classList.remove("is-armed");
  if (reducedMotion()) return clear();
  place(row, 0);
  const slide = row.animate({ "--swipe": [`${dx}px`, "0px"] }, { duration: 220, easing: ROW_EASING });
  slide.onfinish = clear;
  slide.oncancel = clear;
}

/**
 * Swiping the rows of a list: right to check, left to archive, or both ways to archive on a row with
 * `data-swipe="archive"`. The handlers go on an ancestor of the rows, which
 * are the elements with `data-item-id`, except the pantry ones. The row follows the finger through the `--swipe` property, set here and not
 * by a render. Vertical moves are left to the page scroll (`touch-action: pan-y`) and the handle to `useRowDrag`.
 */
export function useRowSwipe(onAction: (itemId: string, action: SwipeAction) => void) {
  const session = useRef<Session | null>(null);
  /** A swipe with a mouse ends in a click on the row: it must not open the item. */
  const swiped = useRef(false);

  function end(e: PointerEvent, commit: boolean) {
    const s = session.current;
    if (!s || s.pointerId !== e.pointerId) return;
    session.current = null;
    if (!s.swiping) return;
    // The click, if any, comes right after this event.
    setTimeout(() => (swiped.current = false), 50);
    const speed = e.timeStamp - s.lastAt > 80 ? 0 : s.speed;
    const action = commit ? swipeAction(s.dx, s.width, speed, s.archiveOnly) : null;
    if (action) onAction(s.itemId, action);
    // Rendered by then: a row that left the list is gone, any other goes back.
    requestAnimationFrame(() => s.row.isConnected && settle(s.row, s.dx));
  }

  return {
    onPointerDown(e: TargetedPointerEvent<HTMLElement>) {
      swiped.current = false;
      if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Element) || e.target.closest(".drag-handle")) return;
      const row = e.target.closest<HTMLElement>("[data-item-id]");
      // Pantry rows are on Home too, and nothing is consumed by a gesture.
      if (!row || row.classList.contains("pantry-card") || row.classList.contains("is-swiping")) return;
      session.current = {
        pointerId: e.pointerId,
        row,
        itemId: row.dataset.itemId!,
        startX: e.clientX,
        startY: e.clientY,
        width: row.offsetWidth,
        archiveOnly: row.dataset.swipe === "archive",
        swiping: false,
        dx: 0,
        speed: 0,
        lastX: e.clientX,
        lastAt: e.timeStamp,
      };
    },
    onPointerMove(e: TargetedPointerEvent<HTMLElement>) {
      const s = session.current;
      if (!s || s.pointerId !== e.pointerId) return;
      if (!s.row.isConnected) return void (session.current = null);
      const dx = e.clientX - s.startX;
      if (!s.swiping) {
        const dy = Math.abs(e.clientY - s.startY);
        if (Math.max(Math.abs(dx), dy) < INTENT_PX) return;
        if (Math.abs(dx) <= dy) return void (session.current = null);
        s.swiping = swiped.current = true;
        s.row.setPointerCapture(e.pointerId);
        s.row.classList.add("is-swiping");
      }
      const elapsed = e.timeStamp - s.lastAt;
      if (elapsed > 0) s.speed = (e.clientX - s.lastX) / elapsed;
      s.lastX = e.clientX;
      s.lastAt = e.timeStamp;
      s.dx = Math.max(-s.width, Math.min(s.width, dx));
      place(s.row, s.dx);
      s.row.classList.toggle("is-armed", swipeAction(s.dx, s.width, 0, s.archiveOnly) !== null);
    },
    onPointerUp: (e: TargetedPointerEvent<HTMLElement>) => end(e, true),
    onPointerCancel: (e: TargetedPointerEvent<HTMLElement>) => end(e, false),
    // A touch is first captured by what it hit: moving the capture to the row also fires this, on that element.
    onLostPointerCapture: (e: TargetedPointerEvent<HTMLElement>) => e.target === session.current?.row && end(e, false),
    onClickCapture(e: TargetedMouseEvent<HTMLElement>) {
      if (!swiped.current) return;
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
