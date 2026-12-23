import { beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_CENTS, MAX_TEXT, priceKey, project, recentlyChecked } from "@tamia/domain";
import { eventsAfter } from "../src/db/events.ts";
import { upsertUser } from "../src/db/users.ts";
import { openDb } from "../src/db/index.ts";
import { runImport } from "../src/import/cli.ts";
import { parseLine } from "../src/import/parse-line.ts";
import { validateReview } from "../src/import/review.ts";

describe("parseLine", () => {
  test("name only", () => {
    expect(parseLine("Latte Beta")).toMatchObject({ name: "Latte Beta", prices: [], threshold: null, note: "", status: "parsed" });
  });

  test("name, price, unit and store", () => {
    const p = parseLine("Biscotti Alfa 4,50 €/kg (Store A)");
    expect(p).toMatchObject({ name: "Biscotti Alfa", unit: "kg", status: "parsed", prices: [{ store: "Store A", cents: 450 }] });
  });

  test("a brand in square brackets goes first in the note", () => {
    const parsed = parseLine("Biscotti [Marca X] 4,50 €/kg (Store A)");
    expect(parsed).toMatchObject({ name: "Biscotti", note: "Marca X" });
    expect(parsed).not.toHaveProperty("brand");
    expect(parseLine("Milk [Acme] 1.20 €/l (Store A)")).toMatchObject({ name: "Milk", note: "Acme", prices: [{ store: "Store A", cents: 120 }] });
    expect(parseLine("Uova [Acme] 0,30 €/pz (Store A) max 5 €/kg").note).toBe("Acme · max 5 €/kg");
  });

  test("euro before or after, comma or dot decimals, al kg", () => {
    expect(parseLine("Pane € 1,89/kg (Store A)").prices[0]).toMatchObject({ cents: 189 });
    expect(parseLine("Pane 1.89€ al kg (Store A)")).toMatchObject({ unit: "kg", prices: [{ cents: 189 }] });
  });

  test("units /l, /lt, /pz and cad", () => {
    expect(parseLine("Succo 1,20 €/lt (Store A)").unit).toBe("l");
    expect(parseLine("Succo 1,20 €/l (Store A)").unit).toBe("l");
    expect(parseLine("Uova 0,30 €/pz (Store A)").unit).toBe("piece");
    expect(parseLine("Uova 0,30 € cad (Store A)").unit).toBe("piece");
  });

  test("offerta is dropped: no flag, and not part of the name", () => {
    expect(parseLine("Olio 5,00 €/l offerta (Store A)")).toMatchObject({ name: "Olio", prices: [{ store: "Store A", cents: 500 }] });
    expect(parseLine("Olio 5,00 €/l offerta (Store A)").prices[0]).not.toHaveProperty("offer");
  });

  test("max with the item's unit becomes the threshold", () => {
    expect(parseLine("Succo max 9 €/l")).toMatchObject({ name: "Succo", unit: "l", threshold: 900, status: "parsed" });
    expect(parseLine("Succo 1,20 €/l (Store A) max 9 €/l")).toMatchObject({ threshold: 900, prices: [{ cents: 120 }] });
  });

  test("max with a different unit goes to the note", () => {
    expect(parseLine("Uova 0,30 €/pz (Store A) max 5 €/kg")).toMatchObject({ threshold: null, note: "max 5 €/kg", status: "partial" });
  });

  test("two stores on one line", () => {
    const p = parseLine("Detersivo € 3,20/l (Store A) 2,90 €/l (Store B)");
    expect(p.name).toBe("Detersivo");
    expect(p.prices).toEqual([
      { store: "Store A", cents: 320 },
      { store: "Store B", cents: 290 },
    ]);
  });

  test("a quantity in the name is not a price", () => {
    expect(parseLine("Pasta 500 g 1,29 € (Store A)")).toMatchObject({ name: "Pasta 500 g", prices: [{ cents: 129 }] });
  });

  test("price with no unit is partial", () => {
    expect(parseLine("Pane 1,50 € (Store A)").status).toBe("partial");
  });

  test("garbage is unparsed and kept in the note", () => {
    expect(parseLine("???")).toMatchObject({ name: "", note: "???", status: "unparsed" });
  });
});

describe("validateReview", () => {
  const baseEntry = () => ({
    text: "Pane",
    name: "Pane",
    unit: "kg",
    state: "needed",
    threshold: null as number | null,
    prices: [] as { store: string | null; cents: number; offer?: boolean }[],
    place: null as string | null,
    note: "",
    status: "parsed",
  });
  const wrap = (entry: ReturnType<typeof baseEntry>) => ({
    version: 1,
    observedOn: "2026-01-01",
    entries: [entry],
  });

  test("accepts text fields at MAX_TEXT and euro cents at MAX_CENTS", () => {
    const atLimit = "a".repeat(MAX_TEXT);
    const res = validateReview(
      wrap({
        ...baseEntry(),
        name: atLimit,
        note: atLimit,
        place: atLimit,
        threshold: MAX_CENTS,
        // Review files written by older versions still carry the offer flag.
        prices: [{ store: atLimit, cents: MAX_CENTS, offer: true }],
      }),
    );
    expect("review" in res).toBe(true);
  });

  test("rejects text fields longer than MAX_TEXT", () => {
    const overLimit = "a".repeat(MAX_TEXT + 1);
    const res = validateReview(
      wrap({
        ...baseEntry(),
        name: overLimit,
        note: overLimit,
        place: overLimit,
        prices: [{ store: overLimit, cents: 100 }],
      }),
    );
    expect(res).toEqual({
      errors: [
        "entry 0: invalid name (empty: fix or remove the entry)",
        "entry 0: invalid note",
        "entry 0: invalid place",
        "entry 0: invalid price 0 store",
      ],
    });
  });

  test("rejects threshold and price cents above MAX_CENTS", () => {
    const res = validateReview(
      wrap({
        ...baseEntry(),
        threshold: MAX_CENTS + 1,
        prices: [{ store: "Store A", cents: MAX_CENTS + 1 }],
      }),
    );
    expect(res).toEqual({
      errors: [
        "entry 0: invalid threshold",
        "entry 0: invalid price 0 cents",
      ],
    });
  });
});

const FIXTURE = join(import.meta.dir, "fixtures/keep-takeout.json");
const NAMES = ["Biscotti", "Olio", "Latte", "Succo", "Detersivo", "Sarto", "Store A"];

let dir: string;
let review: string;
let dbPath: string;
const run = (args: string[]) => {
  const lines: string[] = [];
  const code = runImport(args, { DATABASE_PATH: dbPath }, (t) => lines.push(t), new Date("2026-02-02T00:00:00Z"));
  return { code, output: lines.join("\n") };
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "keep-import-"));
  review = join(dir, "review.json");
  dbPath = join(dir, "t.db");
});

describe("first pass", () => {
  test("writes the review file and prints counts only", () => {
    const { code, output } = run([FIXTURE, "--out", review]);
    expect(code).toBe(0);
    expect(output).toBe("lines: 7\nparsed: 5\npartial: 1\nunparsed: 1\nstores: 3\nprices: 4");
    for (const name of NAMES) expect(output).not.toContain(name);
    const file = JSON.parse(readFileSync(review, "utf8"));
    expect(file.observedOn).toBe("2026-01-01");
    expect(file.entries[0]).toMatchObject({ text: expect.any(String), name: "Biscotti Alfa", state: "catalog", note: "Marca X" });
    expect(file.entries[0]).not.toHaveProperty("brand");
    expect(file.entries[3]).toMatchObject({ state: "watchlist", threshold: 900 });
    expect(file.entries[2]).toMatchObject({ state: "needed" });
  });

  test("an invalid file prints no content", () => {
    writeFileSync(review, '{"secret": nope');
    const { code, output } = run([review, "--out", join(dir, "x.json")]);
    expect(code).toBe(1);
    expect(output).not.toContain("secret");
  });
});

describe("--apply", () => {
  const reviewed = () => {
    run([FIXTURE, "--out", review]);
    const file = JSON.parse(readFileSync(review, "utf8"));
    file.entries[6].name = "Rubrica Eta";
    file.entries[5].state = "reminder";
    writeFileSync(review, JSON.stringify(file));
  };
  const state = () => {
    const db = openDb(dbPath);
    const { events } = eventsAfter(db, 0, 10_000);
    db.close();
    return { events, state: project(events) };
  };
  const byName = (s: ReturnType<typeof state>["state"], name: string) => [...s.items.values()].find((i) => i.name === name)!;

  test("refuses an unreviewed file with an unnamed entry", () => {
    run([FIXTURE, "--out", review]);
    const { code, output } = run(["--apply", review, "--author", "alice@example.com"]);
    expect(code).toBe(1);
    expect(output).toContain("entry 6");
  });

  test("creates items, places and prices", () => {
    reviewed();
    const { code, output } = run(["--apply", review, "--author", "alice@example.com"]);
    expect(code).toBe(0);
    expect(output).toBe("items: 7\nplaces: 3\nprices: 4\npricesSkipped: 0\nmoved: 0");
    const { events, state: s } = state();
    expect(events.every((e) => e.clientId === "keep-import" && e.author === "alice@example.com")).toBe(true);
    const oil = byName(s, "Olio Zeta");
    expect(oil).toMatchObject({ state: "catalog", unit: "kg" });
    const storeB = [...s.places.values()].find((p) => p.name === "Store B")!;
    expect(s.prices.get(priceKey(oil.id, storeB.id))).toEqual({ cents: 189, observedOn: "2026-01-01" });
    expect(byName(s, "Succo Gamma")).toMatchObject({ state: "watchlist", unit: "l", threshold: 900 });
    expect(byName(s, "Biscotti Alfa").note).toBe("Marca X");
    const tailor = byName(s, "Sarto Epsilon");
    expect(tailor.state).toBe("reminder");
    expect(s.places.get(tailor.placeId!)).toMatchObject({ name: "Store C", position: null });
    expect(events.some((e) => e.entity === "place" && (e.field as string) === "kind")).toBe(false);
  });

  test("a second apply without --replace is refused", () => {
    reviewed();
    run(["--apply", review, "--author", "alice@example.com"]);
    const before = state().events.length;
    const { code, output } = run(["--apply", review, "--author", "alice@example.com"]);
    expect(code).toBe(1);
    expect(output).toContain("--replace");
    expect(state().events.length).toBe(before);
  });

  test("--replace keeps previous items in the log, moved to catalog", () => {
    reviewed();
    run(["--apply", review, "--author", "alice@example.com"]);
    const before = state().events.length;
    const file = JSON.parse(readFileSync(review, "utf8"));
    file.entries = [{ ...file.entries[2], name: "Pane Theta" }];
    writeFileSync(review, JSON.stringify(file));
    const { code, output } = run(["--apply", review, "--author", "alice@example.com", "--replace"]);
    expect(code).toBe(0);
    expect(output).toContain("moved: 4");
    const { events, state: s } = state();
    expect(events.length).toBeGreaterThan(before);
    expect(s.items.size).toBe(8);
    expect(byName(s, "Succo Gamma").state).toBe("catalog");
    expect(byName(s, "Latte Beta").state).toBe("catalog");
    expect(byName(s, "Pane Theta").state).toBe("needed");
  });

  test("every imported item with a price has a preferred place", () => {
    reviewed();
    run(["--apply", review, "--author", "alice@example.com"]);
    const { state: s } = state();
    const detergent = byName(s, "Detersivo Delta");
    expect(detergent.placeId).not.toBeNull();
    for (const item of s.items.values()) {
      const priced = [...s.places.keys()].some((placeId) => s.prices.has(priceKey(item.id, placeId)));
      if (priced) expect(item.placeId).not.toBeNull();
    }
  });

  test("--replace with an entry without a place keeps the preferred place of an existing priced item", () => {
    reviewed();
    run(["--apply", review, "--author", "alice@example.com"]);
    const before = byName(state().state, "Detersivo Delta").placeId;
    const file = JSON.parse(readFileSync(review, "utf8"));
    file.entries = [{ ...file.entries[4], prices: [], place: null }];
    writeFileSync(review, JSON.stringify(file));
    const { code } = run(["--apply", review, "--author", "alice@example.com", "--replace"]);
    expect(code).toBe(0);
    expect(byName(state().state, "Detersivo Delta").placeId).toBe(before);
  });

  test("catalog items get exactly one state event and nothing shows in recently checked", () => {
    reviewed();
    run(["--apply", review, "--author", "alice@example.com"]);
    const { events, state: s } = state();
    const oil = byName(s, "Olio Zeta");
    expect(oil.state).toBe("catalog");
    expect(events.filter((e) => e.entity === "item" && e.field === "state" && e.entityId === oil.id)).toHaveLength(1);
    expect(recentlyChecked(events, 50)).toEqual([]);
  });

  test("a name with a trailing max N is imported, and an existing user keeps their name", () => {
    reviewed();
    const db = openDb(dbPath);
    upsertUser(db, "alice@example.com", "Alice");
    db.close();
    const file = JSON.parse(readFileSync(review, "utf8"));
    file.entries = [{ ...file.entries[2], name: "Pane Theta max 2" }];
    writeFileSync(review, JSON.stringify(file));
    const { code } = run(["--apply", review, "--author", "alice@example.com"]);
    expect(code).toBe(0);
    expect(byName(state().state, "Pane Theta").state).toBe("needed");
    const db2 = openDb(dbPath);
    expect(upsertUser(db2, "alice@example.com", null).name).toBe("Alice");
    db2.close();
  });
});
