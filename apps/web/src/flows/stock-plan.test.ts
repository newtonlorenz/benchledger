import { describe, expect, it } from "vitest";
import { anItem } from "./stock-fixture.js";
import { nameKey } from "./stock-names.js";
import { parseLines } from "./stock-parse.js";
import { amountOf, plan } from "./stock-plan.js";
import type { Fix, Planned } from "./stock-plan.js";

const STOCK = [
  anItem("I-1", "M3x12 screw", { quantity: 84, confidence: "counted", location: "Drawer 4" }),
  anItem("I-2", "PETG black", { quantity: 300, unit: "g", confidence: "estimated", kind: "material", location: "Dry box" }),
  anItem("I-3", "Zip ties"),
  anItem("I-4", "Servo", { quantity: 2, confidence: "counted", location: "Box A" }),
  anItem("I-5", "Servo", { quantity: 1, confidence: "counted", location: "Box B" }),
  anItem("I-6", "Soldering iron", { kind: "tool", location: "Bench" })
];
const known = { places: ["Drawer 4", "Dry box"], names: new Set(STOCK.map((one) => nameKey(one.name))) };

function read(text: string, place: string | null = null, fix?: Fix): Planned[] {
  const lines = parseLines(text, known);
  return plan(lines, new Map(fix ? [[lines[0]!.key, fix]] : []), STOCK, place);
}
const one = (text: string, place: string | null = null, fix?: Fix): Planned => read(text, place, fix)[0]!;

describe("what a list will do", () => {
  it("adds new things, in the general place unless the line names one", () => {
    const [screws, iron] = read("50 M5x20 screws, drawer 4\nHeat gun", "Shelf 2");
    expect(screws!.input).toEqual({ separate: true, name: "M5x20 screws", kind: "part", unit: "pcs", count: 50, location: "Drawer 4" });
    expect(iron!.input).toEqual({ separate: true, name: "Heat gun", kind: "tool", location: "Shelf 2" });
    expect(iron!.says).toBe("Will be added as a tool");
  });

  it("adds to what is in stock and leaves it where it is", () => {
    const row = one("50 M3 x 12 screw", "Shelf 2");
    expect(row.input).toEqual({ item: "I-1", add: 50 });
    expect(row.says).toBe("In stock already, 84\u00a0pcs. Makes 134\u00a0pcs");
  });

  it("moves something in stock only when its own line says where", () => {
    const row = one("M3x12 screw, shelf 9");
    expect(row.input).toEqual({ item: "I-1", location: "Shelf 9" });
    expect(row.says).toContain("Moves here from Drawer 4");
    expect(one("M3x12 screw").input).toBeNull();
    expect(one("Zip ties, drawer 4").says).toContain("Now in Drawer 4");
  });

  it("takes a roll of filament for a kilogram, and says so", () => {
    expect(one("2 rolls PETG black")).toMatchObject({ input: { item: "I-2", add: 2000 }, says: "In stock already, about 300\u00a0g. Makes 2.3\u00a0kg" });
    expect(one("1.5 kg PETG black").input).toEqual({ item: "I-2", add: 1500 });
    expect(one("half a spool PETG white").input).toMatchObject({ name: "PETG white", estimate: 500, unit: "g", kind: "material" });
  });

  it("asks when the amount cannot be added up", () => {
    const row = one("3 rolls M3x12 screw");
    expect(row).toMatchObject({ input: null, problem: "This is kept in pcs. How many pcs is that?" });
    expect(one("3 rolls M3x12 screw", null, { amount: 600, unit: "pcs" }).input).toEqual({ item: "I-1", add: 600 });
  });

  it("never claims a count when nobody knew what was there", () => {
    expect(one("3 packs zip ties")).toMatchObject({ input: { item: "I-3", add: 3, unit: "pack" }, says: "In stock already, not counted. Then about 3\u00a0packs" });
  });

  it("can set the total, or keep it apart", () => {
    expect(one("50 M3x12 screw", null, { way: "count" })).toMatchObject({ input: { item: "I-1", count: 50 }, says: "In stock already, 84\u00a0pcs. Sets it to 50\u00a0pcs" });
    expect(one("about 50 M3x12 screw", null, { way: "count" }).input).toEqual({ item: "I-1", estimate: 50 });
    expect(one("50 M3x12 screw", null, { way: "separate" }).input).toMatchObject({ separate: true, name: "M3x12 screw", count: 50 });
  });

  it("asks which one when several share a name", () => {
    expect(one("2 servo").problem).toBe("There are 2 of these in stock. Which one is it?");
    expect(one("2 servo", null, { use: "I-5" }).input).toEqual({ item: "I-5", add: 2 });
  });

  it("puts two lines for the same new thing together", () => {
    const [first, second] = read("10 brass knobs\n5 brass knobs");
    expect(first!.input).toMatchObject({ name: "Brass knobs", count: 15 });
    expect(second).toMatchObject({ input: null, says: "Also listed above. Makes 15\u00a0pcs" });
  });

  it("keeps the same new thing in two drawers when that is where it is", () => {
    const [first, second, third] = read("50 hex bolts, drawer 4\n30 hex bolts, drawer 5\n20 hex bolts, Drawer 4");
    expect(first!.input).toMatchObject({ count: 70, location: "Drawer 4" });
    expect(second).toMatchObject({ input: { count: 30, location: "Drawer 5" }, says: "Will be added, apart from the one in Drawer 4" });
    expect(third).toMatchObject({ input: null, says: "Also listed above. Makes 70\u00a0pcs" });
    expect(read("50 hex bolts\n30 hex bolts, drawer 5", "Drawer 5")[0]!.input).toMatchObject({ count: 80, location: "Drawer 5" });
  });

  it("keeps rough words rough", () => {
    expect(one("about 200 g wood glue").input).toMatchObject({ estimate: 200, unit: "g", kind: "consumable" });
    expect(one("plenty of washers").input).toMatchObject({ name: "Washers", level: "plenty" });
    expect(one("plenty of zip ties")).toMatchObject({ input: { item: "I-3", level: "plenty" } });
    expect(["about 200 g wood glue", "plenty of washers", "washers"].map((text) => amountOf(one(text).line))).toEqual(["About 200\u00a0g", "Plenty", null]);
  });

  it("asks about a number it left in the name, until somebody answers", () => {
    expect(one("Header 40")).toMatchObject({ asks: "Do you have 40 of these?", input: { name: "Header 40" } });
    expect([{ maybe: null }, { amount: 40, name: "Header" }, { name: "Header 40" }].map((fix) => one("Header 40", null, fix).asks)).toEqual([null, null, null]);
    expect(one("Servo 40", null, { use: "I-4" }).input).toEqual({ item: "I-4", add: 40 });
  });

  it("does not save a line while its amount cannot be read", () => {
    const fix: Fix = { amount: null, about: false, unit: "pcs", unread: "8o" };
    expect(one("7 brass knobs", null, fix)).toMatchObject({ input: null, unread: "8o", problem: "“8o” is not an amount." });
    expect(one("7 M3x12 screw", null, fix)).toMatchObject({ input: null, problem: "“8o” is not an amount." });
    expect(one("7 brass knobs", null, { ...fix, amount: 8, unread: null }).input).toMatchObject({ count: 8 });
  });

  it("does not save a line without a name", () => {
    expect(one("50 washers", null, { name: " " })).toMatchObject({ input: null, problem: "This needs a name." });
  });
});
