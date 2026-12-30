import type { TargetedPointerEvent } from "preact";
import { ROW_EASING, reducedMotion } from "./list-motion.ts";

/** Travel, in px, that turns a press into a drag; the same travel sideways gives it up. */
const INTENT_PX = 10;
/** Share of the panel height that closes it on release, and the most it takes on a tall panel, in px. */
const CLOSE_SHARE = 0.3;
const CLOSE_MAX_PX = 160;
/** A flick down at least this fast, in px per ms, and this long, in px, is enough. */
const FLICK_SPEED = 0.5;
const FLICK_PX = 40;

/** Where a drag starts: the content under it scrolls, and has fields and a map of its own. */
const GRIP = ".sheet-handle-bar, .sheet-header";
const CONTROLS = "button, details";

/** Whether releasing a panel closes it. `dy` is the travel down in px and `speed` the last speed, in px per ms. */
export function dragCloses(dy: number, height: number, speed = 0): boolean {
  return dy >= Math.min(height * CLOSE_SHARE, CLOSE_MAX_PX) || (dy >= FLICK_PX && speed >= FLICK_SPEED);
}

interface Session {
  pointerId: number;
  sheet: HTMLElement;
  startX: number;
  startY: number;
  dragging: boolean;
  dy: number;
  speed: number;
  lastY: number;
  lastAt: number;
}

/** One for the page: only one panel is open, and only the primary pointer drags it. */
let session: Session | null = null;

/** Slides the panel out from where it was left, then closes it. */
function leave(sheet: HTMLElement, dy: number, onClose: () => void): void {
  if (reducedMotion()) return onClose();
  // Nothing in it can be pressed on its way out.
  sheet.inert = true;
  const timing = { duration: 180, easing: "ease-out", fill: "forwards" } as const;
  sheet.parentElement?.animate({ opacity: [1, 0] }, timing);
  const slide = sheet.animate({ translate: [`0 ${dy}px`, `0 ${sheet.offsetHeight}px`] }, timing);
  // Gone already if it was closed another way meanwhile.
  slide.onfinish = () => sheet.isConnected && onClose();
}

function end(e: PointerEvent, onClose: (() => void) | null): void {
  const s = session;
  if (!s || s.pointerId !== e.pointerId) return;
  session = null;
  if (!s.dragging) return;
  const speed = e.timeStamp - s.lastAt > 80 ? 0 : s.speed;
  if (onClose && dragCloses(s.dy, s.sheet.offsetHeight, speed)) return leave(s.sheet, s.dy, onClose);
  s.sheet.style.removeProperty("translate");
  if (!reducedMotion()) s.sheet.animate({ translate: [`0 ${s.dy}px`, "0 0"] }, { duration: 220, easing: ROW_EASING });
}

/**
 * Props for the panel of a sheet: dragging it down by its handle or header closes it, as "Chiudi" does.
 * The panel follows the finger through `translate`, set here and not by a render: `transform` belongs to its entrance.
 */
export const sheetDrag = (onClose: () => void) => ({
  onPointerDown(e: TargetedPointerEvent<HTMLElement>) {
    if (e.button !== 0 || !e.isPrimary || !(e.target instanceof Element)) return;
    if (!e.target.closest(GRIP) || e.target.closest(CONTROLS)) return;
    session = {
      pointerId: e.pointerId,
      sheet: e.currentTarget,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
      dy: 0,
      speed: 0,
      lastY: e.clientY,
      lastAt: e.timeStamp,
    };
  },
  onPointerMove(e: TargetedPointerEvent<HTMLElement>) {
    const s = session;
    if (!s || s.pointerId !== e.pointerId) return;
    const dy = e.clientY - s.startY;
    if (!s.dragging) {
      const dx = Math.abs(e.clientX - s.startX);
      if (Math.max(dx, Math.abs(dy)) < INTENT_PX) return;
      if (dx >= Math.abs(dy)) return void (session = null);
      s.dragging = true;
      s.sheet.setPointerCapture(e.pointerId);
    }
    const elapsed = e.timeStamp - s.lastAt;
    if (elapsed > 0) s.speed = (e.clientY - s.lastY) / elapsed;
    s.lastY = e.clientY;
    s.lastAt = e.timeStamp;
    s.dy = Math.max(0, dy);
    s.sheet.style.translate = `0 ${s.dy}px`;
  },
  onPointerUp: (e: TargetedPointerEvent<HTMLElement>) => end(e, onClose),
  onPointerCancel: (e: TargetedPointerEvent<HTMLElement>) => end(e, null),
  // A touch is first captured by what it hit: moving the capture to the panel also fires this, on that element.
  onLostPointerCapture: (e: TargetedPointerEvent<HTMLElement>) => e.target === session?.sheet && end(e, null),
});
