import { useEffect, useState } from "preact/hooks";

/** A sync shorter than this never moves the logo, so a quick one does not flicker. */
export const LOGO_SYNC_DELAY_MS = 400;

/** Still, drawing for a sync, or drawing after a pull, which has already erased the logo. */
export type LogoDrawing = false | "sync" | "pull";

/**
 * Whether the header logo redraws itself. It starts once a sync has lasted `LOGO_SYNC_DELAY_MS`, or at once with
 * `startFromPull`, and when the sync ends goes on until `onCycle` (the end of a CSS cycle, where the logo is
 * whole), so it is never cut halfway.
 */
export function useLogoSync(syncing: boolean): { drawing: LogoDrawing; startFromPull(): void; onCycle(): void } {
  const [drawing, setDrawing] = useState<LogoDrawing>(false);
  useEffect(() => {
    if (!syncing) return;
    const timer = setTimeout(() => setDrawing((d) => d || "sync"), LOGO_SYNC_DELAY_MS);
    return () => clearTimeout(timer);
  }, [syncing]);
  return {
    drawing,
    startFromPull: () => setDrawing((d) => d || "pull"),
    onCycle: () => {
      if (!syncing) setDrawing(false);
    },
  };
}
