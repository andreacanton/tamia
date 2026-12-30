import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { ROW_EASING, reducedMotion } from "./components/list-motion.ts";

/** Vertical travel, in px, that turns a touch into a pull; the same travel sideways or up gives it up. */
const INTENT_PX = 10;
/** The list never goes further down than this, however long the pull. */
const MAX_PX = 90;
/** How far down the list must be for the release to refresh. */
export const ARM_PX = 56;
/** Touches that start here are not pulls: a sheet, the reorder handle, the bottom bars and the suggestions. */
const NOT_THE_LIST = ".sheet-backdrop, .drag-handle, .quick-add-wrapper, .consume-bar";

/** How far down the list goes for a finger that moved by `dy` px: less and less, like a spring. */
export const pullDistance = (dy: number): number => (dy <= 0 ? 0 : MAX_PX * (1 - Math.exp(-dy / 120)));

interface Session {
  startX: number;
  startY: number;
  pulling: boolean;
  distance: number;
}

/**
 * Pulling the list down from its top calls `onRefresh` on release, once past `ARM_PX`. Touch only.
 * `shell` holds the header and `<main>`, the scrolling list: the pull is written on it as `--pull-y` (px) and
 * `--pull` (0 to 1, for the logo) and as the classes `is-pulling` and `is-pull-armed`, not by a render.
 */
export function usePullRefresh(shell: RefObject<HTMLElement | null>, enabled: boolean, onRefresh: () => void): void {
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;

  useEffect(() => {
    const root = shell.current;
    const main = root?.querySelector("main");
    if (!enabled || !root || !main) return;
    let session: Session | null = null;
    let settling: Animation | null = null;

    const place = (distance: number) => {
      root.style.setProperty("--pull-y", `${distance}px`);
      root.style.setProperty("--pull", String(Math.min(1, distance / ARM_PX)));
      root.classList.toggle("is-pull-armed", distance >= ARM_PX);
    };
    const clear = () => {
      root.classList.remove("is-pulling", "is-pull-armed");
      root.style.removeProperty("--pull-y");
      root.style.removeProperty("--pull");
    };

    const end = (commit: boolean) => {
      const s = session;
      session = null;
      if (!s?.pulling) return;
      const armed = commit && s.distance >= ARM_PX;
      clear();
      if (armed) refresh.current();
      if (reducedMotion()) return;
      const from: Record<string, string[]> = { "--pull-y": [`${s.distance}px`, "0px"] };
      // After a refresh the logo goes on by itself (see `useLogoSync`); otherwise it comes back with the list.
      if (!armed) from["--pull"] = [String(Math.min(1, s.distance / ARM_PX)), "0"];
      root.classList.add("is-pulling");
      const slide = root.animate(from, { duration: 260, easing: ROW_EASING });
      settling = slide;
      slide.onfinish = () => {
        settling = null;
        clear();
      };
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length > 1) return end(false);
      // On a phone the page scrolls, in the desktop frame <main> does.
      const atTop = window.scrollY <= 0 && main.scrollTop <= 0;
      if (!atTop || !(e.target instanceof Element) || e.target.closest(NOT_THE_LIST)) return;
      const { clientX, clientY } = e.touches[0]!;
      session = { startX: clientX, startY: clientY, pulling: false, distance: 0 };
    };
    const onMove = (e: TouchEvent) => {
      if (!session) return;
      const dx = e.touches[0]!.clientX - session.startX;
      const dy = e.touches[0]!.clientY - session.startY;
      if (!session.pulling) {
        const sideways = Math.abs(dx);
        // The browser has already taken the touch for a scroll.
        if (!e.cancelable || (dy <= 0 && -dy >= INTENT_PX) || (sideways >= INTENT_PX && sideways >= dy)) {
          session = null;
          return;
        }
        // Undecided: refused from the first move, or the browser starts its own scroll and sends no more.
        if (dy > sideways) e.preventDefault();
        if (dy < INTENT_PX) return;
        session.pulling = true;
        settling?.cancel();
        settling = null;
        root.classList.add("is-pulling");
      }
      if (e.cancelable) e.preventDefault();
      session.distance = pullDistance(dy);
      place(session.distance);
    };
    const onEnd = () => end(true);
    const onCancel = () => end(false);

    main.addEventListener("touchstart", onStart, { passive: true });
    main.addEventListener("touchmove", onMove, { passive: false });
    main.addEventListener("touchend", onEnd);
    main.addEventListener("touchcancel", onCancel);
    return () => {
      main.removeEventListener("touchstart", onStart);
      main.removeEventListener("touchmove", onMove);
      main.removeEventListener("touchend", onEnd);
      main.removeEventListener("touchcancel", onCancel);
      settling?.cancel();
      clear();
    };
  }, [enabled]);
}
