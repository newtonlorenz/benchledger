import { describe, expect, it } from "vitest";
import type { ItemRow, NeedRow } from "../store/tables.js";
import { judgeNeeds } from "./readiness.js";
import type { Shelf } from "./readiness.js";
import { stockStatus } from "./stock.js";
import { closest, covers, maybeSame, sameThing, sieve } from "./match.js";
import { convert, normalUnit, readNumber, say, tidy } from "./units.js";
import { holding, sameNameKey, slugify, words } from "./words.js";

describe("units", () => {
  it("converts metric relatives and nothing else", () => {
    expect(convert(1.2, "kg", "g")).toBe(1200);
    expect(convert(250, "ml", "L")).toBe(0.25);
    expect(convert(3, "pieces", "pcs")).toBe(3);
    expect(convert(3, "pcs", "g")).toBeNull();
    expect(normalUnit(" Metres ")).toBe("m");
    expect(tidy(0.1 + 0.2)).toBe(0.3);
    expect(say(1250.5, "g")).toBe("1,250.5 g");
    expect([say(1, "pcs"), say(2, "pcs"), say(1, "roll"), say(2, "roll"), say(0, "box")]).toEqual(["1 pc", "2 pcs", "1 roll", "2 rolls", "0 boxes"]);
    expect([normalUnit("Bottles"), normalUnit("reels"), normalUnit("scoop")]).toEqual(["bottle", "reel", "scoop"]);
  });
});

describe("numbers people type", () => {
  it.each([
    ["84", "", 84], ["1,5", "", 1.5], ["1.5", "", 1.5], [",5", "", 0.5], ["5.", "", 5], ["-0,125", "", -0.125], ["0", "pcs", 0],
    ["1,000", "pcs", 1000], ["12,000", "", 12_000], ["1,250,000", "", 1_250_000], ["1,250", "kg", 1.25], ["2,500", "m", 2.5], ["1,250", "g", 1250],
    ["1.250", "g", 1.25], ["1.000", "pcs", 1000], ["1.250", "", 1.25], ["1.299", "money", 1299], ["1,299", "money", 1299], ["4,90", "money", 4.9],
    ["1.299,00", "", 1299], ["1,299.50", "", 1299.5], ["1 299,00", "", 1299], ["2 500", "", 2500], ["1'250", "", 1250], ["1\u00a0299,90", "", 1299.9],
    ["1/2", "", 0.5], ["2 1/2", "kg", 2.5], ["1½", "", 1.5], ["¾", "", 0.75]
  ])("reads %s %s as %s", (text, unit, value) => expect(readNumber(text, unit)).toBe(value));

  it.each(["", "  ", "ten", "30 g", "1,2,3", "1.2.3", "1,00,000", "3 x 4", "1/0", "--1", ",", "1e5"])("says that %s is not a number", (text) => expect(readNumber(text)).toBeNull());
});

describe("names of things", () => {
  it("knows one thing under two spellings", () => {
    expect(sameThing("Cable gland, PG7", "Cable glands PG7")).toBe(true);
    expect(sameThing("M3 x 10 socket head screws", "Socket head screw M3x10")).toBe(true);
    expect(sameThing("Heat-set inserts M3", "M3 heat-set insert")).toBe(true);
    expect(sameThing("Hardwax oil", "Hardwax oil, clear")).toBe(false);
    expect(sameThing("M3 x 10 screws", "M3 x 12 screws")).toBe(false);
    expect(sameThing("PLA+ black", "PLA black")).toBe(false);
    expect(sameThing("", "")).toBe(false);
  });

  it("never takes one letter for another, or one way round for the other", () => {
    const apart = [
      ["5 V to 12 V converter", "12 V to 5 V converter"], ["M6 to M8 adapter", "M8 to M6 adapter"], ["Male to female wires", "Female to male wires"], ["USB-C cable", "USB-A to USB-C cable"], ["USB cable", "USB-A cable"],
      ["Bracket A", "Bracket"], ["Side panel A", "Side panel I"], ["Box with lid", "Box lid"], ["Hose without clamp", "Hose clamp"], ["Used bearing", "Bearing"]
    ] as const;
    expect(apart.filter(([one, other]) => sameThing(one, other))).toEqual([]);
    // Which of them it is, a person can say. A left side is never a right one.
    expect(apart.filter(([one, other]) => !maybeSame(one, other)).map(([one]) => one)).toEqual(["Side panel A"]);
    const same = [["Jumper wires, male to female", "Male to female jumper wire"], ["PETG black", "Black PETG"], ["Case for the Pi 4", "Pi 4 case"], ["Roll of tape", "Tape roll"], ["Nuts and bolts", "Bolts, nuts"], ["Screws M3x8", "M3 x 8 screw"]] as const;
    expect(same.filter(([one, other]) => !sameThing(one, other))).toEqual([]);
  });

  it("asks when one name says more than the other, and never across sizes or colours", () => {
    expect(maybeSame("Hardwax oil", "Hardwax oil, clear")).toBe(true);
    expect(maybeSame("Soil moisture sensors", "Soil moisture sensor, capacitive")).toBe(true);
    expect(maybeSame("M4 x 12 screws", "M3 x 10 socket head screws")).toBe(false);
    expect([covers("M3 x 10 socket head screws", "M3 x 10 screws"), covers("M3 x 10 screws", "M3 x 10 socket head screws"), covers("M3 x 10 socket head screws", "M4 x 12 screws")]).toEqual([true, false, false]);
    expect(maybeSame("PLA black", "PLA white")).toBe(false);
    expect(maybeSame("M3", "M3 x 10 screws")).toBe(false);
  });

  it("finds the same in a sorted list as in the whole one", () => {
    const stock = ["Hardwax oil, clear", "Hardwax oil, black", "Cable glands PG7", "M3 x 10 socket head screws", "M3 x 16 screws", "Soil moisture sensor, capacitive"].map((name) => ({ name }));
    const near = sieve(stock, ({ name }) => name);
    for (const name of ["Hardwax oil", "Cable gland, PG7", "M3 x 10 screws", "M4 x 12 screws", "Sensor", "Soil moisture sensors", "Black hardwax oil for the tray", "Paint"]) expect(closest(name, near(name))).toEqual(closest(name, stock));
    expect(near("M4 x 12 screws")).toEqual([]);
  });

  it("offers a thing only when there is one that fits", () => {
    const shelf = [{ name: "Cable glands PG7" }, { name: "Cable glands PG9" }, { name: "Hardwax oil, clear" }];
    expect(closest("Cable gland, PG7", shelf)).toEqual({ thing: shelf[0], same: true });
    expect(closest("Hardwax oil", shelf)).toEqual({ thing: shelf[2], same: false });
    expect(closest("Cable gland", shelf)).toBeNull();
    expect(closest("Superglue", shelf)).toBeNull();
  });
});

describe("words", () => {
  it("treats common spellings of one thing alike", () => {
    expect(sameNameKey("M3 × 8 Screw")).toBe(sameNameKey("m3x8  screw"));
    expect(sameNameKey("Nozzle 0.4 mm")).toBe(sameNameKey("nozzle, 0.4mm"));
    expect(words("Tête-à-tête, 5V/3A")).toEqual(["tete", "a", "tete", "5v", "3a"]);
    expect(slugify("Globe Lamp (v2)!")).toBe("globe-lamp-v2");
    expect(slugify("***")).toBe("project");
  });

  it("keeps names apart that differ only in a sign", () => {
    const apart = [["PLA", "PLA+"], ["+5 V regulator", "-5 V regulator"], ["5 V regulator", "-5V regulator"], ["\u2605", "\u2606"]] as const;
    for (const [one, other] of apart) expect(sameNameKey(one)).not.toBe(sameNameKey(other));
    expect(sameNameKey("pla+ black")).toBe(sameNameKey("PLA+  Black"));
    expect(sameNameKey("\u22125 V rail")).toBe(sameNameKey("-5V rail"));
    // A hyphen or a range is not a sign.
    expect(sameNameKey("Heat-set insert, 3-5 mm")).toBe(sameNameKey("heat set insert 3 5mm"));
  });

  it("takes a word as the start of another, but never one size for another", () => {
    const holds = (name: string, wanted: string) => holding(sameNameKey(wanted))(sameNameKey(name));
    expect(holds("M3 heat-set inserts", "insert heat")).toBe(true);
    expect(holds("M2.5x6 screws", "M2 screws")).toBe(false);
    expect(holds("M20 screws", "M2 screws")).toBe(false);
    expect(holds("M2 screws", "M2 screw")).toBe(true);
  });
});

describe("stock status", () => {
  const status = (over: Partial<ItemRow>, onOrder = 0) => stockStatus({ kind: "part", quantity: null, level: null, lowAt: null, ...over }, onOrder);
  it("prefers a number, then a level, then what is on its way", () => {
    expect(status({ quantity: 5 })).toBe("in_stock");
    expect(status({ quantity: 4, lowAt: 5 })).toBe("low");
    expect(status({ quantity: 5, lowAt: 5 })).toBe("in_stock");
    expect(status({ quantity: 0 })).toBe("out");
    expect(status({ quantity: 0 }, 3)).toBe("on_order");
    expect(status({ level: "plenty" })).toBe("in_stock");
    expect(status({ level: "low" })).toBe("low");
    expect(status({ level: "out" }, 1)).toBe("on_order");
    expect(status({ level: "out" })).toBe("out");
    expect(status({ kind: "tool" })).toBe("in_stock");
    expect(status({})).toBe("unknown");
    expect(status({}, 2)).toBe("on_order");
  });
});

describe("readiness", () => {
  const need = (over: Partial<NeedRow>): NeedRow => ({
    id: "L-1", rev: 1, createdAt: "", updatedAt: "", deletedAt: null, projectId: "P-1", name: "Insert", quantity: 4, unit: "pcs", spec: null, itemId: "I-1", alternativeIds: [], optional: false,
    reusable: false, make: false, setAside: 0, undecided: null, decided: null, offers: [], note: null, position: 0, ...over
  });
  const item = (over: Partial<ItemRow> = {}): ItemRow => ({
    id: "I-1", rev: 1, createdAt: "", updatedAt: "", deletedAt: null, name: "Insert", kind: "part", category: null, quantity: 10, unit: "pcs", level: null, confidence: "counted", countedAt: null,
    location: "Drawer 4", lowAt: null, want: null, brand: null, model: null, specs: {}, tags: [], notes: null, url: null, supplier: null, unitCost: null, currency: null, photoIds: [], machine: null,
    archivedAt: null, ...over
  });
  const judge = (needs: NeedRow[], items: ItemRow[], over: Partial<Shelf> = {}) => {
    const shelf: Shelf = { item: (id) => items.find((row) => row.id === id), heldElsewhere: () => 0, usedHere: () => 0, usedBefore: () => null, incoming: () => 0, incomingFor: () => 0, incomingToLend: () => 0, ...over };
    const result = judgeNeeds(needs, shelf);
    return needs.map((row) => result.get(row.id)!);
  };

  it("says have, check, buy, ordered or decide, and why", () => {
    expect(judge([need({})], [item()])).toEqual([{ state: "have", because: "10 pcs in stock, Drawer 4", short: 0, used: 0, itemId: "I-1" }]);
    expect(judge([need({})], [item({ confidence: "unverified" })])[0]).toMatchObject({ state: "check", because: "10 pcs on record, not counted" });
    expect(judge([need({})], [item({ quantity: null })])[0]).toMatchObject({ state: "check", because: "Never counted" });
    expect(judge([need({ quantity: 12 })], [item()])[0]).toMatchObject({ state: "buy", because: "Only 10 pcs", short: 2 });
    expect(judge([need({})], [item({ quantity: 0 })])[0]).toMatchObject({ state: "buy", because: "None left", short: 4 });
    expect(judge([need({ itemId: null })], [])[0]).toMatchObject({ state: "buy", because: "Not in stock", short: 4 });
    expect(judge([need({ itemId: null })], [], { incomingFor: () => 4 })[0]).toMatchObject({ state: "ordered", short: 0 });
    expect(judge([need({ quantity: 12 })], [item()], { incoming: () => 5 })[0]).toMatchObject({ state: "ordered", short: 0 });
    // Some of it came already, and the person who wrote that down wants to see it.
    expect(judge([need({ itemId: null })], [], { incomingFor: () => 4 })[0]!.because).toBe("On its way");
    expect(judge([need({ quantity: 12 })], [item()], { incoming: () => 5 })[0]!.because).toBe("10 of 12, the others are on their way");
    expect(judge([need({ quantity: 2 })], [item({ quantity: 1 })], { incoming: () => 1 })[0]!.because).toBe("1 of 2, the other is on its way");
    expect(judge([need({ quantity: 165, unit: "g" })], [item({ quantity: 120, unit: "g" })], { incoming: () => 500 })[0]!.because).toBe("120 of 165 g, the rest is on its way");
    expect(judge([need({ quantity: 20 })], [item()], { incoming: () => 5 })[0]).toMatchObject({ state: "buy", short: 5 });
    expect(judge([need({ undecided: "Brass or steel?" })], [item()])[0]).toMatchObject({ state: "decide", because: "Brass or steel?" });
    // Nothing to find, so it must not stop the build.
    expect(judge([need({ itemId: null, quantity: 0 })], [])[0]).toMatchObject({ state: "have", because: "None needed", short: 0 });
  });

  it("does not promise what another project holds, or the same pieces twice", () => {
    expect(judge([need({ quantity: 6 })], [item()], { heldElsewhere: () => 7 })[0]).toMatchObject({ state: "buy", because: "3 pcs free, the rest is reserved", short: 3 });
    // "Free" is a word for what others leave over.
    expect(judge([need({})], [item()], { heldElsewhere: () => 4 })[0]!.because).toBe("6 pcs free, Drawer 4");
    const [first, second] = judge([need({ id: "L-1", quantity: 6 }), need({ id: "L-2", quantity: 6 })], [item()]);
    expect(first!.state).toBe("have");
    expect(second).toMatchObject({ state: "buy", because: "4 pcs free, the rest is needed for another part", short: 2 });
  });

  it("adds up to what is really missing when lines share stock and deliveries", () => {
    const lines = [need({ id: "L-1", quantity: 8 }), need({ id: "L-2", quantity: 12 })];
    expect(judge(lines, [item({ quantity: 6 })]).map((line) => line.short)).toEqual([2, 12]);
    expect(judge(lines, [item({ quantity: 6 })], { incoming: () => 5 }).map(({ state, short }) => [state, short])).toEqual([["ordered", 0], ["buy", 9]]);
  });

  it("does not go looking for what is already built in", () => {
    expect(judge([need({})], [item({ quantity: 0 })], { usedHere: () => 4 })[0]).toEqual({ state: "have", because: "Already used", short: 0, used: 4, itemId: "I-1" });
    expect(judge([need({})], [item({ quantity: 0 })], { usedHere: () => 1 })[0]).toMatchObject({ state: "buy", short: 3, used: 1, because: "1 pc used already, none left" });
    expect(judge([need({})], [item({ quantity: 3 })], { usedHere: () => 1 })[0]).toMatchObject({ state: "have", used: 1, because: "1 pc used already, 3 pcs in stock, Drawer 4" });
    // Nor for all of it again, when the rest is known to be gone.
    expect(judge([need({})], [item({ quantity: null, level: "out" })], { usedHere: () => 1 })[0]).toMatchObject({ state: "buy", short: 3, because: "1 pc used already, none left" });
    // Four were used, and two lines each need three: one line is done, the other still needs two more.
    const [first, second] = judge([need({ id: "L-1", quantity: 3 }), need({ id: "L-2", quantity: 3 })], [item({ quantity: 0 })], { usedHere: () => 4 });
    expect(first!.state).toBe("have");
    expect(second).toMatchObject({ state: "buy", short: 2 });
  });

  it("has nothing left to find for a finished project", () => {
    const shelf: Shelf = { item: () => undefined, heldElsewhere: () => 0, usedHere: () => 0, usedBefore: () => null, incoming: () => 0, incomingFor: () => 0, incomingToLend: () => 0 };
    const judged = judgeNeeds([need({ itemId: null }), need({ id: "L-2", undecided: "Brass or steel?" })], shelf, true);
    expect([judged.get("L-1")!.state, judged.get("L-2")!.state]).toEqual(["have", "decide"]);
  });

  it("gives what there is to the parts that are needed before the optional ones", () => {
    const parts = [need({ optional: true }), need({ id: "L-2" })];
    expect(judge(parts, [item({ quantity: 4 })])).toMatchObject([{ state: "buy", short: 4, because: "0 pcs free, the rest is needed for another part" }, { state: "have" }]);
    expect(judge(parts, [item({ quantity: 0 })], { incoming: () => 4 })).toMatchObject([{ state: "buy", short: 4 }, { state: "ordered" }]);
    expect(judge(parts, [item({ quantity: 0 })], { usedHere: () => 4 })).toMatchObject([{ state: "buy" }, { state: "have", because: "Already used" }]);
  });

  it("asks for as many of a tool as the list says, and lends them to everybody", () => {
    const clamps = need({ name: "Clamp", reusable: true, quantity: 4 });
    expect(judge([clamps], [item({ quantity: 1 })])[0]).toMatchObject({ state: "buy", short: 3, because: "Only 1 pc in the workshop" });
    // Nobody uses them up, so it does not matter who else needs them, or that they are on the list twice.
    expect(judge([clamps, need({ ...clamps, id: "L-2" })], [item({ quantity: 4 })], { heldElsewhere: () => 4 }).map(({ state }) => state)).toEqual(["have", "have"]);
    // What comes for another project serves this one as well.
    expect(judge([clamps, need({ ...clamps, id: "L-2" })], [item({ quantity: 1 })], { incomingToLend: () => 3 })).toMatchObject([{ state: "ordered", short: 0, because: "1 of 4, the others are on their way" }, { state: "ordered", short: 0 }]);
    expect(judge([clamps], [item({ quantity: 1 })], { incomingToLend: () => 1, incomingFor: () => 1 })[0]).toMatchObject({ state: "buy", short: 1 });
    // One set holds many keys, and nobody can say how many of them are meant.
    expect(judge([clamps], [item({ quantity: 1, unit: "set" })])[0]!.state).toBe("have");
  });

  it("converts units, accepts levels and tools, and offers substitutes", () => {
    expect(judge([need({ quantity: 0.3, unit: "kg" })], [item({ quantity: 500, unit: "g" })])[0]!.state).toBe("have");
    expect(judge([need({})], [item({ unit: "g" })])[0]).toMatchObject({ state: "check", because: "Stock is in g, this list is in pcs" });
    expect(judge([need({})], [item({ quantity: null, level: "plenty" })])[0]!.state).toBe("have");
    expect(judge([need({})], [item({ quantity: null, level: "low" })])[0]!.state).toBe("check");
    expect(judge([need({})], [item({ quantity: null, level: "out" })])[0]!.state).toBe("buy");
    expect(judge([need({ reusable: true, quantity: 1 })], [item({ kind: "tool", quantity: null })])[0]!.state).toBe("have");
    expect(judge([need({ reusable: true })], [item({ quantity: 0 })])[0]!.state).toBe("buy");
    const swap = item({ id: "I-2", name: "Longer insert", location: null });
    expect(judge([need({ alternativeIds: ["I-2"] })], [item({ quantity: 1 }), swap])[0]).toMatchObject({ state: "have", because: "Use Longer insert (I-2) instead. 10 pcs in stock", itemId: "I-2" });
  });
});
