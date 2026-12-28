import { useEffect, useState } from "preact/hooks";
import { localDay } from "./format.ts";

/** The longest wait between two looks at the clock: a timer can run late after the device has slept. */
const MAX_WAIT_MS = 60 * 60 * 1000;

/** Milliseconds from `now` to the next local midnight. */
export function msUntilNextDay(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

export interface DayEnv {
  now(): Date;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
  /** Calls `wake` whenever the app may be back after a while; returns how to stop. */
  onWake(wake: () => void): () => void;
}

const browser: DayEnv = {
  now: () => new Date(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  onWake(wake) {
    const visible = () => document.visibilityState === "visible" && wake();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", wake);
    window.addEventListener("focus", wake);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", wake);
      window.removeEventListener("focus", wake);
    };
  },
};

/** Reports the local day at once, then on every wake and at midnight. Returns how to stop. */
export function watchDay(onDay: (day: string) => void, env: DayEnv = browser): () => void {
  let timer: unknown;
  const look = () => {
    env.clearTimeout(timer);
    const now = env.now();
    onDay(localDay(now));
    timer = env.setTimeout(look, Math.min(msUntilNextDay(now), MAX_WAIT_MS));
  };
  look();
  const stop = env.onWake(look);
  return () => {
    env.clearTimeout(timer);
    stop();
  };
}

/** The local day, kept current while the screen is open. */
export function useToday(): string {
  const [today, setToday] = useState(() => localDay());
  useEffect(() => watchDay(setToday), []);
  return today;
}
