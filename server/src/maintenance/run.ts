import { project, validateEvent, type DomainEvent, type DomainState, type PlanContext } from "@tamia/domain";
import { openDb } from "../db/index.ts";
import { allEvents, appendEvents } from "../db/events.ts";
import { upsertUser } from "../db/users.ts";

export const MAINTENANCE_CLIENT_ID = "maintenance";

/** What a one-off fix writes: its events and the counts to print (never the data itself). */
export interface FixResult {
  events: DomainEvent[];
  counts: Record<string, number>;
}

export type Fix = (state: DomainState, ctx: PlanContext) => FixResult;

/**
 * Runs a one-off fix of existing data: projects the log of `DATABASE_PATH`, lets `fix` plan the
 * events, and appends them in one transaction, authored by `--author <login>`. The events are
 * timestamped after the latest one in the log, so they win over everything already there.
 * Prints counts only and returns the exit code.
 */
export function runMaintenance(
  args: string[],
  env: Record<string, string | undefined>,
  out: (text: string) => void,
  usage: string,
  fix: Fix,
  now: number = Date.now(),
): number {
  try {
    const i = args.indexOf("--author");
    const author = i >= 0 ? args[i + 1] : undefined;
    if (!author) throw new Error(usage);
    if (!env.DATABASE_PATH) throw new Error("DATABASE_PATH is not set");
    const db = openDb(env.DATABASE_PATH);
    try {
      const existing = allEvents(db);
      const at = Math.max(now, ...existing.map((e) => e.at + 1));
      const result = fix(project(existing), { now: at, clientId: MAINTENANCE_CLIENT_ID, newId: () => crypto.randomUUID() });
      for (const e of result.events) {
        const checked = validateEvent(e);
        if ("error" in checked) throw new Error(`generated an invalid event (${checked.error})`);
      }
      if (result.events.length > 0) appendEvents(db, result.events, upsertUser(db, author, null).id);
      out(Object.entries(result.counts).map(([k, v]) => `${k}: ${v}`).join("\n"));
    } finally {
      db.close();
    }
    return 0;
  } catch (error) {
    out(`error: ${(error as Error).message}`);
    return 1;
  }
}
