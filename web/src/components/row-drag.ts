import type { TargetedKeyboardEvent, TargetedPointerEvent } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { finishRowMotion } from "./list-motion.ts";

/**
 * Index a dragged row lands on. `mids` are the vertical midpoints of all rows
 * at their resting positions, `from` is the dragged row's index and `y` the
 * dragged row's current vertical center, in the same coordinate space.
 * The row moves onto a neighbour's index once its center passes that
 * neighbour's midpoint.
 */
export function landingIndex(mids: readonly number[], from: number, y: number): number {
  let to = from;
  while (to + 1 < mids.length && y > mids[to + 1]!) to++;
  while (to > 0 && y < mids[to - 1]!) to--;
  return to;
}

/** Distance from a viewport edge, in px, within which a drag scrolls the page. */
const EDGE_PX = 48;
/** Scroll speed, in px per frame, with the pointer right at the edge. */
const MAX_SCROLL_PX = 14;

interface Session {
  pointerId: number;
  from: number;
  to: number;
  /** Resting row midpoints, in page coordinates (scroll included). */
  mids: number[];
  /** Pointer position in page coordinates when the drag started. */
  startY: number;
  /** Latest pointer position in viewport coordinates. */
  clientY: number;
  /** How far the other rows shift to make room: the dragged row's height. */
  height: number;
  frame: number;
}

interface DragState {
  from: number;
  to: number;
  dy: number;
  height: number;
}

/**
 * Reordering of a list by dragging a handle, or by ArrowUp/ArrowDown on a focused handle.
 * Rows keep their place in the DOM while dragging: the lifted row and the rows it passes are
 * shifted with `translateY`, and `onMove(from, to)` runs once on drop (never on cancel).
 * The page scrolls when the pointer is within `EDGE_PX` of the top or bottom of the viewport.
 * `boundary` is set when the rows are two groups in one list (Da comprare, then Da tenere d'occhio): it is the
 * index of the first row of the second group, a dashed line sits between them (`line`), and a row dropped on the
 * other side of it reports it through `onMove`'s indexes, which are always in the combined list.
 * `keys` identifies the rows in order: if they change during a drag (a sync, a check from the
 * other phone), the indexes are stale and the drag is cancelled without moving anything.
 */
export function useRowDrag(keys: readonly string[], onMove: (from: number, to: number) => void, boundary?: number) {
  const count = keys.length;
  const listKey = keys.join("\u0000");
  const [drag, setDrag] = useState<DragState | null>(null);
  const rows = useRef<(HTMLElement | null)[]>([]);
  const handles = useRef<(HTMLElement | null)[]>([]);
  const session = useRef<Session | null>(null);
  /** After an arrow-key move, the row whose handle gets the focus back once it is at index `to`. */
  const focusAt = useRef<{ key: string; to: number } | null>(null);

  useEffect(() => {
    const target = focusAt.current;
    if (!target) return;
    // Wait for the render that shows the move: one before it (an undo toast) still has the old order.
    const index = keys.indexOf(target.key);
    if (index === target.to) handles.current[index]?.focus();
    if (index === target.to || index === -1) focusAt.current = null;
  });
  useEffect(() => () => cancelAnimationFrame(session.current?.frame ?? 0), []);
  useEffect(() => finish(false), [listKey]);

  function update() {
    const s = session.current;
    if (!s) return;
    const dy = s.clientY + window.scrollY - s.startY;
    s.to = landingIndex(s.mids, s.from, s.mids[s.from]! + dy);
    setDrag({ from: s.from, to: s.to, dy, height: s.height });
  }

  function tick() {
    const s = session.current;
    if (!s) return;
    const y = s.clientY;
    const bottom = window.innerHeight - EDGE_PX;
    const speed = y < EDGE_PX ? -(EDGE_PX - y) : y > bottom ? y - bottom : 0;
    if (speed !== 0) {
      window.scrollBy(0, Math.max(-1, Math.min(1, speed / EDGE_PX)) * MAX_SCROLL_PX);
      // Scrolling moves the content under a still pointer: the row follows the pointer, not the page.
      update();
    }
    s.frame = requestAnimationFrame(tick);
  }

  function finish(commit: boolean) {
    const s = session.current;
    if (!s) return;
    cancelAnimationFrame(s.frame);
    session.current = null;
    setDrag(null);
    if (commit && s.to !== s.from) onMove(s.from, s.to);
  }

  function start(i: number, e: TargetedPointerEvent<HTMLElement>) {
    if (session.current || e.button !== 0 || count < 2) return;
    finishRowMotion(rows.current);
    const boxes = rows.current.slice(0, count).map((r) => r?.getBoundingClientRect());
    if (boxes.some((b) => !b)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const mids = boxes.map((b) => b!.top + window.scrollY + b!.height / 2);
    session.current = { pointerId: e.pointerId, from: i, to: i, mids, startY: e.clientY + window.scrollY, clientY: e.clientY, height: boxes[i]!.height, frame: 0 };
    session.current.frame = requestAnimationFrame(tick);
    update();
  }

  const mine = (e: PointerEvent) => session.current?.pointerId === e.pointerId;

  function step(i: number, e: TargetedKeyboardEvent<HTMLElement>) {
    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : null;
    if (to === null || session.current) return;
    e.preventDefault();
    if (to < 0 || to >= count) return;
    focusAt.current = { key: keys[i]!, to };
    onMove(i, to);
  }

  function shift(i: number): number {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -drag.height;
    if (drag.to < drag.from && i >= drag.to && i < drag.from) return drag.height;
    return 0;
  }

  const crossing =
    drag && boundary !== undefined ? (drag.from < boundary && drag.to >= boundary ? "down" : drag.from >= boundary && drag.to < boundary ? "up" : null) : null;

  return {
    /** Props for the dashed line between the two groups: it moves with the rows that pass it, and lights up while a row crosses. */
    line: {
      class: crossing ? "drop-line is-crossing" : "drop-line",
      style: drag && crossing ? { transform: `translateY(${crossing === "down" ? -drag.height : drag.height}px)` } : undefined,
    },
    /** Props for row `i`'s list item. */
    rowProps: (i: number) => ({
      ref: (el: HTMLElement | null) => void (rows.current[i] = el),
      class: drag ? (i === drag.from ? "lifted" : "making-room") : undefined,
      style: drag ? { transform: `translateY(${shift(i)}px)` } : undefined,
    }),
    /** Props for row `i`'s drag handle (a button). */
    handleProps: (i: number) => ({
      ref: (el: HTMLElement | null) => void (handles.current[i] = el),
      class: "drag-handle",
      onPointerDown: (e: TargetedPointerEvent<HTMLElement>) => start(i, e),
      onPointerMove: (e: TargetedPointerEvent<HTMLElement>) => {
        if (!mine(e)) return;
        session.current!.clientY = e.clientY;
        update();
      },
      onPointerUp: (e: TargetedPointerEvent<HTMLElement>) => mine(e) && finish(true),
      onPointerCancel: (e: TargetedPointerEvent<HTMLElement>) => mine(e) && finish(false),
      onLostPointerCapture: (e: TargetedPointerEvent<HTMLElement>) => mine(e) && finish(false),
      onKeyDown: (e: TargetedKeyboardEvent<HTMLElement>) => step(i, e),
    }),
  };
}
