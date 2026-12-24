import { describe, expect, it } from "vitest";
import { anItem } from "../../flows/stock-fixture.js";
import { asksIfLow, freshness, outcome, queueFor, readRound, sayOutcome, stillLow, titleOf, uncounted } from "./round.js";
import type { Answer } from "./round.js";

const NOW = Date.parse("2026-06-01T12:00:00Z");
const ago = (days: number): string => new Date(NOW - days * 86_400_000).toISOString();
const counted = (id: string, name: string, days: number, location = "Drawer 1") => anItem(id, name, { quantity: 10, confidence: "counted", countedAt: ago(days), location });
const STOCK = [
  counted("I-1", "Fresh", 0.1),
  counted("I-2", "Stale", 200),
  anItem("I-3", "Unknown", { location: "drawer 1" }),
  anItem("I-4", "Plenty of ties", { level: "plenty" }),
  anItem("I-5", "Pliers", { kind: "tool" }),
  anItem("I-6", "Printer", { kind: "machine", location: "Drawer 1" })
];
const GUESS = anItem("I-7", "Guessed", { quantity: 40, confidence: "estimated", location: "Drawer 1" });
const names = (round: Parameters<typeof queueFor>[1], items = STOCK): string[] => queueFor(items, round, NOW).map((item) => item.name);

describe("a counting round", () => {
  it("is read from the address", () => {
    expect(readRound(new URLSearchParams("place=Drawer 1"))).toEqual({ place: "Drawer 1" });
    expect(readRound(new URLSearchParams("round=old"))).toEqual({ kind: "old" });
    expect(readRound(new URLSearchParams("round=sideways"))).toBeNull();
    expect([titleOf({ place: "Box" }), titleOf({ kind: "never" })]).toEqual(["Box", "Not counted yet"]);
  });

  it("goes past what needs a number, and goes on where it stopped", () => {
    expect(names({ place: "Drawer 1" })).toEqual(["Stale", "Unknown"]);
    expect(names({ place: "Drawer 1" }, [STOCK[0]!])).toEqual(["Fresh"]);
    expect(names({ kind: "never" })).toEqual(["Unknown"]);
    expect(names({ kind: "never" }, [...STOCK, GUESS])).toEqual(["Guessed", "Unknown"]);
    expect(names({ kind: "old" })).toEqual(["Stale"]);
    expect(names({ kind: "all" })).toEqual(["Stale", "Unknown", "Plenty of ties", "Pliers"]);
  });

  it("says how fresh a place is", () => {
    expect(uncounted([...STOCK, GUESS])).toEqual({ guesses: 1, without: 1 });
    expect(freshness([...STOCK, GUESS], NOW)).toEqual({ text: "1 only a guess, 1 without a number", done: false });
    expect(freshness([STOCK[2]!], NOW).text).toBe("1 without a number");
    expect(freshness([STOCK[3]!], NOW)).toEqual({ text: "Counting is optional here", done: true });
    expect(freshness([STOCK[0]!], NOW).done).toBe(true);
    expect(freshness([STOCK[0]!, STOCK[1]!], NOW).done).toBe(false);
  });

  it("keeps a thing low that was low without a number", () => {
    expect([anItem("I-1", "Ties", { level: "low" }), anItem("I-1", "Ties", { level: "low", lowAt: 5 }), anItem("I-1", "Ties", { quantity: 3 })].map(asksIfLow)).toEqual([true, false, false]);
    expect([stillLow(18, "pcs"), stillLow(200, "g"), stillLow(1.5, "m")]).toEqual([19, 210, 1.65]);
  });

  it("tells afterwards what was new, different and passed over", () => {
    const queue = [STOCK[0]!, STOCK[1]!, STOCK[2]!, STOCK[4]!];
    const found = outcome(queue, new Map<string, Answer>([["I-1", { count: 10 }], ["I-2", { count: 7 }], ["I-3", { count: 3 }], ["I-5", "skipped"]]));
    expect(found).toMatchObject({ counted: 3, changed: [{ now: 7 }], fresh: [{ now: 3 }] });
    expect(found.skipped).toEqual([STOCK[4]]);
    expect(sayOutcome(found)).toBe("3 things counted. 1 was different from what we thought. 1 had no number before.");
    expect(sayOutcome(outcome([STOCK[0]!], new Map([["I-1", { count: 10 }]])))).toBe("1 thing counted. Every number was right.");
    expect(sayOutcome(outcome([STOCK[2]!], new Map([["I-3", { count: 1 }]])))).toBe("1 thing counted. It had no number before.");
    expect(sayOutcome(outcome([STOCK[3]!], new Map([["I-4", { level: "low" }]])))).toBe("1 thing counted. Every number was right.");
    expect(sayOutcome(outcome([STOCK[0]!], new Map()))).toBe("Nothing was counted this time.");
  });
});
