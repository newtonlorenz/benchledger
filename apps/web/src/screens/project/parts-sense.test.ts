import { describe, expect, it } from "vitest";
import type { ItemBrief, Need, Order } from "@benchledger/core/contract";
import { decisionOf, eachOf, haveEnough, itemFor, namesOf, newItem, reasonOf, standsIn, unitsDiffer, verdictOf } from "./parts-sense.js";

const item = (over: Partial<ItemBrief> = {}): ItemBrief => ({ id: "I-1", name: "M3 screw", kind: "part", quantity: 6, available: 6, unit: "pcs", level: null, confidence: "counted", location: "Drawer 4", status: "in_stock", ...over }) as ItemBrief;
const need = (over: Partial<Need> = {}): Need => ({ id: "L-1", name: "Screw", quantity: 8, unit: "pcs", spec: null, item: null, use: null, make: false, wentInto: null, alternatives: [], optional: false, reusable: false, setAside: 0, used: 0, undecided: null, state: "have", because: "", short: 0, offers: [], note: null, ...over }) as Need;

describe("the finding above the parts list", () => {
  it("says what is in the way, the decisions first", () => {
    expect(verdictOf([need()], [])).toBe("Everything is here. You can build this now.");
    expect(verdictOf([need(), need({ state: "buy", optional: true })], [])).toBe("Everything you need is here. Only optional extras are missing.");
    expect(verdictOf([need({ state: "buy" })], [])).toBe("1 part to buy before you can build this.");
    expect(verdictOf([need({ state: "buy" }), need({ state: "buy" }), need({ state: "decide" }), need({ state: "ordered" })], [])).toBe("1 part to decide, 2 to buy and 1 on the way before you can build this.");
  });

  it("counts what is optional too, because the list to buy does", () => {
    const [buy, extra] = [need({ state: "buy" }), need({ state: "buy", optional: true })];
    expect(verdictOf([buy, extra], [])).toBe("1 part to buy, and 1 that is optional.");
    expect(verdictOf([buy, buy, extra, extra], [])).toBe("2 parts to buy, and 2 that are optional.");
    expect(verdictOf([buy, extra, need({ state: "decide" })], [])).toBe("1 part to decide and 1 to buy before you can build this. 1 more to buy is optional.");
    expect(verdictOf([extra, need({ state: "ordered" })], [])).toBe("1 part on the way. Everything else you need is here.");
  });

  it("names the day when all that is missing is on its way", () => {
    const order = (needId: string, expectedAt: string | null): Order => ({ status: "shipped", expectedAt, lines: [{ needId, quantity: 1, received: 0 }] }) as Order;
    const now = new Date("2026-03-02T10:00:00");
    const both = [need({ id: "L-1", state: "ordered" }), need({ id: "L-2", state: "ordered" })];
    expect(verdictOf(both, [order("L-1", "2026-03-03T10:00:00"), order("L-2", "2026-03-05T10:00:00")], now)).toBe("2 parts on the way, expected Thursday. Everything else is here.");
    expect(verdictOf(both, [order("L-1", "2026-03-03T10:00:00")], now)).toBe("2 parts on the way. Everything else is here.");
  });

  it("gives the reason without the place, and how many are missing", () => {
    expect(reasonOf(need({ item: item(), because: "84 pcs free, Drawer 4" }))).toBe("84 pcs free");
    expect(reasonOf(need({ item: item(), state: "buy", because: "Only 6 pcs", short: 2 }))).toBe("Only 6 pcs, 2\u00a0pcs short");
  });

  it("uses what stands in for the item of the line, when the server says so", () => {
    const [own, other] = [item(), item({ id: "I-7", name: "Longer screw" })];
    const swapped = need({ item: own, use: other, alternatives: [other], because: "Use Longer screw (I-7) instead. 9 pcs free" });
    expect(itemFor(swapped)).toBe(other);
    expect(standsIn(swapped)).toBe(true);
    expect(reasonOf(swapped)).toBe("9 pcs free");
    expect(itemFor(need({ item: own }))).toBe(own);
    expect(itemFor(need())).toBeNull();
  });

  it("gives a part the name it has on the shelf, and says for what it is when that is something else", () => {
    const linked = (name: string, stocked: string, state: Need["state"] = "have") => namesOf(need({ name, state, item: item({ name: stocked }) }));
    expect(linked("M4 x 12 screws", "M3 x 10 socket head screws")).toEqual({ name: "M3 x 10 socket head screws", listed: "M4 x 12 screws" });
    expect(linked("M3 x 10 screws", "M3 x 10 socket head screws")).toEqual({ name: "M3 x 10 socket head screws", listed: null });
    expect(linked("Cable gland, PG7", "Cable glands PG7")).toEqual({ name: "Cable gland, PG7", listed: null });
    // Nobody has chosen yet, so nothing is given away.
    expect(linked("Sensor", "SCD41", "decide")).toEqual({ name: "Sensor", listed: null });
    expect(namesOf(need())).toEqual({ name: "Screw", listed: null });
  });

  it("shows a decision once", () => {
    expect(decisionOf(need({ decided: "SCD41, about 38 EUR" }), "Carbon dioxide sensor")).toBe("SCD41, about 38 EUR");
    expect(decisionOf(need({ decided: "Barrel jack" }), "Barrel jacks")).toBeNull();
    expect(decisionOf(need({ decided: null }), "Screw")).toBeNull();
  });

  it("says that a part went into the version before", () => {
    expect(reasonOf(need({ item: item(), use: item(), state: "buy", wentInto: "v3", because: "None free", short: 8 }))).toBe("Built into v3");
  });
});

describe("a list in pieces and a shelf in grams", () => {
  const grams = item({ name: "PETG", unit: "g", quantity: 500 });
  it("asks for one of them, and works out the line", () => {
    const clips = need({ name: "Clips", quantity: 4, state: "check", item: grams, use: grams });
    expect(unitsDiffer(clips)).toBe(true);
    const { question, unit, line } = eachOf(clips, grams);
    expect([question, unit]).toEqual(["How many g for one?", "g"]);
    expect(line(15)).toEqual({ quantity: 60, unit: "g", note: "4\u00a0pcs, 15\u00a0g each" });
  });

  it("fills in the answer when the part says it already", () => {
    const written = (over: Partial<Need>): number | null => eachOf(need({ quantity: 4, state: "check", use: grams, ...over }), grams).written;
    expect(written({ name: "Clip, 15 g each" })).toBe(15);
    expect(written({ spec: "White PETG, 0.02 kg per piece" })).toBe(20);
    expect(written({ note: "7.5g apiece" })).toBe(7.5);
    expect(written({ spec: "One for each pot, 15 g" })).toBeNull();
    expect(written({ spec: "30 cm each" })).toBeNull();
    expect(written({})).toBeNull();
  });

  it("asks the other way round when the list has the weight", () => {
    const rolls = item({ name: "PETG", unit: "roll", quantity: 2 });
    const { question, line } = eachOf(need({ quantity: 500, unit: "g", state: "check", use: rolls }), rolls);
    expect(question).toBe("How many g in one roll?");
    expect(line(1000).quantity).toBe(0.5);
  });

  it("asks nothing when one can be turned into the other", () => {
    expect(unitsDiffer(need({ quantity: 1, unit: "kg", state: "check", use: grams }))).toBe(false);
  });
});

describe("I have it", () => {
  it("records enough for the line as an estimate, and leaves what others hold alone", () => {
    expect(haveEnough(need({ item: item(), short: 2 }))).toEqual({ item: "I-1", estimate: 8 });
    expect(haveEnough(need({ item: item({ quantity: 10, available: 3 }), short: 5 }))).toEqual({ item: "I-1", estimate: 15 });
    expect(haveEnough(need({ item: item({ quantity: null }) }))).toEqual({ item: "I-1", estimate: 8 });
  });

  it("asks for no more than what still has to go in", () => {
    expect(haveEnough(need({ used: 6, short: 2, item: item({ quantity: 0, available: 0 }) }))).toEqual({ item: "I-1", estimate: 2 });
    expect(haveEnough(need({ used: 6, state: "check", item: item({ quantity: null }) }))).toEqual({ item: "I-1", estimate: 2 });
  });

  it("does not guess across units", () => {
    expect(haveEnough(need({ item: item({ quantity: null, unit: "g" }) }))).toEqual({ item: "I-1", level: "plenty" });
    expect(haveEnough(need({ quantity: 1, unit: "kg", item: item({ quantity: 400, unit: "g" }), short: 0.6 }))).toEqual({ item: "I-1", add: 0.6, unit: "kg" });
    expect(haveEnough(need({ unit: "m", item: item({ quantity: 400, unit: "g" }) }))).toEqual({ item: "I-1", estimate: 400 });
  });

  it("has the clamps that were missing, whoever else needs them", () => {
    expect(haveEnough(need({ reusable: true, quantity: 4, short: 3, item: item({ quantity: 1, available: 0 }) }))).toEqual({ item: "I-1", estimate: 4 });
  });

  it("makes a new item of the right kind when there is none", () => {
    expect(haveEnough(need({ spec: "M3x12" }))).toEqual({ name: "Screw", kind: "part", unit: "pcs", notes: "M3x12", estimate: 8 });
    expect(haveEnough(need({ name: "Hex driver", reusable: true }))).toEqual({ name: "Hex driver", kind: "tool" });
    expect(newItem(need({ unit: "g" }))).toMatchObject({ kind: "material" });
  });
});
