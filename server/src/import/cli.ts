import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { openDb } from "../db/index.ts";
import { applyReview } from "./apply.ts";
import { buildReview, readTakeout, reviewCounts, validateReview } from "./review.ts";

export const DEFAULT_REVIEW_PATH = "data/keep-review.json";

const USAGE = `usage:
  bun run import <export.json> [--out data/keep-review.json]
  bun run import --apply <review.json> --author <login> [--replace]   (needs DATABASE_PATH)`;

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const line = (counts: object) => Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join("\n");

/**
 * Runs the import CLI and returns the exit code. Output is counts and error reasons only:
 * the note's contents are never printed.
 */
export function runImport(
  args: string[],
  env: Record<string, string | undefined>,
  out: (text: string) => void,
  now: Date = new Date(),
): number {
  try {
    if (args.includes("--apply")) {
      const file = option(args, "--apply");
      const author = option(args, "--author");
      if (!file || !author) throw new Error(`--apply needs a review file and --author <login>\n${USAGE}`);
      if (!env.DATABASE_PATH) throw new Error("DATABASE_PATH is not set");
      const checked = validateReview(JSON.parse(readFileSync(file, "utf8")));
      if ("errors" in checked) throw new Error(`the review file is not valid:\n${checked.errors.join("\n")}`);
      const db = openDb(env.DATABASE_PATH);
      try {
        out(line(applyReview(db, checked.review, { author, replace: args.includes("--replace") })));
      } finally {
        db.close();
      }
      return 0;
    }
    const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--out");
    if (!file) throw new Error(USAGE);
    const { lines, editedOn } = readTakeout(JSON.parse(readFileSync(file, "utf8")));
    const review = buildReview(lines, editedOn ?? now.toISOString().slice(0, 10));
    const target = option(args, "--out") ?? DEFAULT_REVIEW_PATH;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(review, null, 2) + "\n");
    out(line(reviewCounts(review)));
    return 0;
  } catch (error) {
    // JSON parse errors can quote the file: only say that it could not be read.
    out(error instanceof SyntaxError ? "error: the file is not valid JSON" : `error: ${(error as Error).message}`);
    return 1;
  }
}
