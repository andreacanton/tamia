import { useEffect, useState } from "preact/hooks";

/** A sync shorter than this never moves the logo, so a quick one does not flicker. */
export const LOGO_SYNC_DELAY_MS = 400;

/**
 * Whether the header logo redraws itself. It starts once a sync has lasted `LOGO_SYNC_DELAY_MS` and, when the
 * sync ends, goes on until `onCycle` (the end of a CSS cycle, where the logo is whole), so it is never cut halfway.
 */
export function useLogoSync(syncing: boolean): { drawing: boolean; onCycle(): void } {
  const [drawing, setDrawing] = useState(false);
  useEffect(() => {
    if (!syncing) return;
    const timer = setTimeout(() => setDrawing(true), LOGO_SYNC_DELAY_MS);
    return () => clearTimeout(timer);
  }, [syncing]);
  return {
    drawing,
    onCycle: () => {
      if (!syncing) setDrawing(false);
    },
  };
}
