import { describe, expect, it } from "vitest";
import { anItem } from "../../flows/stock-fixture.js";
import { deal, firstRows, group, groupFound, headline, inState, isFiltered, narrow, ofState, placesOf, readFilters, search, writeFilters } from "./find.js";

const STOCK = [
  anItem("I-1", "M3x12 socket screw", { quantity: 84, confidence: "counted", status: "in_stock", category: "Fasteners", location: "Drawer 10", specs: { thread: "M3" } }),
  anItem("I-2", "M3x8 screw", { quantity: 4, confidence: "counted", status: "low", category: "fasteners", location: "Drawer 2" }),
  anItem("I-3", "PETG orange", { kind: "material", quantity: 400, unit: "g", confidence: "estimated", status: "in_stock", location: "Drawer 2, back", brand: "Prusament" }),
  anItem("I-4", "Heat-set insert", { status: "unknown" }),
  anItem("I-5", "Printer", { kind: "machine", status: "unknown", location: "Garage" }),
  anItem("I-6", "Solder", { kind: "consumable", level: "out", status: "out", onOrder: 1 }),
  anItem("I-7", "Hose", { quantity: 0, confidence: "counted", status: "out", builtInto: "Waterer", location: "Drawer 2" })
];
const names = (items: readonly { name: string }[]): string[] => items.map((item) => item.name);
const at = (address: string) => readFilters(new URLSearchParams(address));

describe("searching stock", () => {
  it("finds things however they are written", () => {
    expect(names(search(STOCK, "m3 x 12"))).toEqual(["M3x12 socket screw"]);
    expect(names(search(STOCK, "heatset"))).toEqual(["Heat-set insert"]);
    expect(names(search(STOCK, "i-3"))).toEqual(["PETG orange"]);
    expect(names(search(STOCK, "prusa"))).toEqual(["PETG orange"]);
    expect(names(search(STOCK, "screw m3"))).toEqual(["M3x8 screw", "M3x12 socket screw"]);
    expect(search(STOCK, " ")).toHaveLength(STOCK.length);
    expect(search(STOCK, "laser")).toEqual([]);
  });

  it("puts the best match first", () => {
    expect(names(search([...STOCK, anItem("I-9", "Screw")], "screw"))[0]).toBe("Screw");
  });

  it("takes the name of a place as a question about that place", () => {
    const stock = [...STOCK, anItem("I-10", "Clips for drawer 2"), anItem("I-11", "Gasket cord, 2 mm", { location: "Drawer 5" }), anItem("I-12", "Fuse 2.5 A", { location: "Drawer 7" })];
    const found = search(stock, "drawer 2");
    // It is the very name of a place, so what only has the words in its own name is not what was asked for.
    expect(names(found).sort()).toEqual(["Hose", "M3x8 screw", "PETG orange"]);
    expect(groupFound(found, "drawer 2").map((one) => [one.title, names(one.items)])).toEqual([["Drawer 2", ["Hose", "M3x8 screw"]], ["Drawer 2, back", ["PETG orange"]]]);
    const inOne = [...stock.filter((one) => one.id !== "I-2" && one.id !== "I-7"), anItem("I-13", "Fuse", { location: "Cabinet B, drawer 2" })];
    expect(groupFound(search(inOne, "drawer 2"), "drawer 2").map((one) => one.title)).toEqual(["Cabinet B, drawer 2", "Drawer 2, back", "Also found"]);
    expect(groupFound(search(stock, "screw"), "screw").map((one) => one.title)).toEqual([null]);
  });
});

describe("the address", () => {
  it("keeps search and filters", () => {
    const address = writeFilters(new URLSearchParams("round=x"), { text: "m3", state: "low", place: "" });
    expect(address.toString()).toBe("round=x&q=m3&status=low&place=");
    expect(at(address.toString())).toEqual({ text: "m3", state: "low", kind: null, category: null, place: "" });
    expect(writeFilters(address, { text: "", state: null, place: null }).toString()).toBe("round=x");
  });

  it("reads links from other screens and ignores nonsense", () => {
    expect(at("status=out").state).toBe("low");
    expect(at("status=purple&kind=animal")).toMatchObject({ state: null, kind: null });
    expect(isFiltered(at(""))).toBe(false);
    expect(isFiltered(at("place="))).toBe(true);
  });
});

describe("narrowing down", () => {
  it("takes a place with everything inside it, but not its neighbour with a longer number", () => {
    expect(names(narrow(STOCK, at("place=Drawer 2")))).toEqual(["M3x8 screw", "PETG orange", "Hose"]);
    expect(names(narrow(STOCK, at("place=drawer 1")))).toEqual([]);
    expect(names(narrow(STOCK, at("place=")))).toEqual(["Heat-set insert", "Solder"]);
  });

  it("combines kind, category and words", () => {
    expect(names(narrow(STOCK, at("category=Fasteners")))).toHaveLength(2);
    expect(names(narrow(STOCK, at("category=")))).not.toContain("M3x8 screw");
    expect(names(narrow(STOCK, at("kind=part&q=insert")))).toEqual(["Heat-set insert"]);
  });

  it("leaves machines to their own page until they are asked for", () => {
    expect(names(narrow(STOCK, at("")))).not.toContain("Printer");
    expect(names(narrow(STOCK, at("q=print")))).toEqual(["Printer"]);
    expect(names(narrow(STOCK, at("kind=machine")))).toEqual(["Printer"]);
  });

  it("knows what is low or coming", () => {
    // What went into a project is settled, and so is what is on its way. Whoever goes to fetch that still finds it.
    expect(names(STOCK.filter((item) => inState(item, "low")))).toEqual(["M3x8 screw"]);
    expect(names(ofState(STOCK, "low").forNow)).toEqual(["Solder"]);
    expect(names(STOCK.filter((item) => inState(item, "on_order")))).toEqual(["Solder"]);
  });
});

describe("arranging", () => {
  it("groups by place in shelf order, with the homeless last", () => {
    expect(group(STOCK, "place").map((one) => one.title)).toEqual(["Drawer 2", "Drawer 2, back", "Drawer 10", "Garage", "No place yet"]);
    expect(placesOf(STOCK)[0]).toEqual({ name: "Drawer 2", count: 2 });
  });

  it("puts what is used up before what is only there", () => {
    const tools = [anItem("I-7", "Awl", { kind: "tool", location: "Bench" }), anItem("I-8", "Tape", { quantity: 2, location: "Bench" }), anItem("I-9", "Drill bit", { kind: "tool", quantity: 3, location: "Bench" })];
    expect(names(group(tools, "place")[0]!.items)).toEqual(["Drill bit", "Tape", "Awl"]);
  });

  it("groups by category without minding capitals, and by kind where there is none", () => {
    const groups = group(STOCK, "category");
    expect(groups.find((one) => one.key === "fasteners")!.items).toHaveLength(2);
    expect(groups.map((one) => one.title)).toContain("Materials");
    expect(group(STOCK, "none")).toHaveLength(1);
    expect(group([], "none")).toEqual([]);
  });

  it("draws the first rows and fills two columns evenly", () => {
    const groups = group(STOCK, "place");
    expect(firstRows(groups, 2).flatMap((one) => one.items)).toHaveLength(2);
    expect(firstRows(group(STOCK, "none"), 4)[0]!.items).toHaveLength(4);
    const [left, right] = deal(groups, 2);
    expect(Math.abs(left!.length - right!.length)).toBeLessThanOrEqual(1);
  });

  it("says how things stand in one line", () => {
    expect(headline([])).toBe("What you own, how much, and where it is.");
    expect(headline(STOCK)).toBe("6 things in 3 places, 1 low or out.");
  });
});
