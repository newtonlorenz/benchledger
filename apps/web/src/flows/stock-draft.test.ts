import { describe, expect, it } from "vitest";
import { changesTo, draftOf, emptyDraft, filledDetails, inUnit, problemsIn, readRough } from "./stock-draft.js";
import { anItem } from "./stock-fixture.js";

const petg = anItem("I-6", "PETG orange", { kind: "material", quantity: 400, unit: "g", confidence: "estimated", lowAt: 200, unitCost: 0.02499, currency: "EUR", location: "Shelf 2", specs: { nozzle_c: 245, color_hex: "#f07c21" } });

describe("editing", () => {
  it("shows an item the way a person writes it", () => {
    expect(draftOf(petg)).toMatchObject({ amount: "about 400", price: "24.99", lowAt: "200", place: "Shelf 2" });
    expect(draftOf(petg).specs.map((spec) => spec.key)).toEqual(["nozzle_c", "color_hex"]);
  });

  it("sends nothing when nothing changed, and only what did", () => {
    const draft = draftOf(petg);
    expect(changesTo(petg, draft)).toBeNull();
    expect(changesTo(petg, { ...draft, name: "PETG amber", place: "", brand: " Prusament ", price: "30" })).toEqual({ item: "I-6", name: "PETG amber", location: null, brand: "Prusament", unitCost: 0.03 });
    expect(changesTo(petg, { ...draft, amount: "380" })).toEqual({ item: "I-6", count: 380 });
    expect(changesTo(petg, { ...draft, amount: "~350" })).toEqual({ item: "I-6", estimate: 350 });
  });

  it("merges details, and removes one that was cleared", () => {
    const draft = draftOf(petg);
    const specs = [{ ...draft.specs[0]!, value: "" }, draft.specs[1]!, { key: " Max flow ", value: "11", fresh: true }, { key: "half", value: "", fresh: true }];
    expect(changesTo(petg, { ...draft, specs })).toEqual({ item: "I-6", specs: { nozzle_c: null, "Max flow": 11 } });
  });

  it("keeps the real amount when the unit changes", () => {
    const kilos = inUnit(draftOf(petg), "kg");
    expect(kilos).toMatchObject({ amount: "about 0.4", lowAt: "0.2", price: "24.99" });
    expect(changesTo(petg, kilos)).toEqual({ item: "I-6", unit: "kg" });
    expect(changesTo(petg, { ...kilos, lowAt: "0.5" })).toEqual({ item: "I-6", unit: "kg", lowAt: 0.5 });
  });

  it("says the amount again when a unit cannot be converted", () => {
    const screws = anItem("I-7", "Screws", { quantity: 12, confidence: "counted" });
    expect(changesTo(screws, inUnit(draftOf(screws), "box"))).toEqual({ item: "I-7", unit: "box", count: 12 });
  });

  it("turns a part into a machine", () => {
    const thing = anItem("I-8", "Old printer");
    expect(changesTo(thing, { ...draftOf(thing), kind: "machine", machine: "3d_printer", volume: ["220", "220", "250"] })).toEqual({ item: "I-8", kind: "machine", machine: { type: "3d_printer", volume: { x: 220, y: 220, z: 250 } } });
  });
});

describe("what is typed", () => {
  it("tells a guess from a count", () => {
    expect(readRough("about 1.2 kg", "g")).toEqual({ value: 1200, about: true });
    expect(readRough("~ 200", "pcs")).toEqual({ value: 200, about: true });
    expect(readRough("200", "pcs")).toEqual({ value: 200, about: false });
    expect(readRough("a few", "pcs")).toBeNull();
  });

  it("only asks for a name", () => {
    expect(problemsIn(emptyDraft())).toEqual({ name: "Give it a name." });
    expect(problemsIn(emptyDraft({ name: "Washer" }))).toEqual({});
    expect(filledDetails(emptyDraft({ name: "Washer", currency: "EUR" }))).toEqual({});
  });

  it("points at what cannot be read", () => {
    expect(problemsIn(emptyDraft({ name: "x", amount: "some", lowAt: "few", price: "cheap", url: "the shop" }))).toEqual({ amount: "Type a number, or leave it empty.", lowAt: "Type a number.", price: "Type a number.", url: "That does not look like a web address." });
    expect(problemsIn(emptyDraft({ name: "x", kind: "machine", volume: ["220", "", "250"] })).volume).toBe("Give all three sides in millimetres.");
    expect(problemsIn({ ...draftOf(petg), amount: "" }, petg).amount).toBe("If there are none left, type 0.");
    expect(problemsIn({ ...draftOf(petg), amount: "some" }, petg).amount).toBe("Type a number.");
  });

  it("changes no detail that only looks like a number", () => {
    const specs = ["0402", "007", "12345678901234567890", "1.50", "245", "-20", "0.4", "Infinity", "1e5"].map((value, at) => ({ key: `d${at}`, value, fresh: true }));
    expect(Object.values(filledDetails(emptyDraft({ specs })).specs!)).toEqual(["0402", "007", "12345678901234567890", "1.50", 245, -20, 0.4, "Infinity", "1e5"]);
  });

  it("reads a price the way it is written, and gives it back unchanged", () => {
    expect(["1,299", "12,50 €", "0.5"].map((price) => filledDetails(emptyDraft({ price, currency: "EUR" })).unitCost)).toEqual([1299, 12.5, 0.5]);
    const dear = anItem("I-9", "Bearing", { unitCost: 1.125, currency: "EUR" });
    expect(changesTo(dear, draftOf(dear))).toBeNull();
    expect(changesTo(dear, { ...draftOf(dear), currency: "USD" })).toEqual({ item: "I-9", currency: "USD" });
  });

  it("completes a web address", () => {
    expect(filledDetails(emptyDraft({ url: "shop.example/m3-12", supplier: "Shop" }))).toEqual({ url: "https://shop.example/m3-12", supplier: "Shop" });
  });
});
