import { describe, expect, it } from "vitest";
import type { OpInput } from "../contract/index.js";
import { workshop } from "../testing/bench.js";

type Items = OpInput<"save_stock">["items"];

async function stocked(items: Items) {
  const w = await workshop();
  await w.ai("save_stock", { items });
  const find = async (query: string) => (await w.ai("find_stock", { queries: [query] })).results[0]!;
  const names = async (query: string) => (await find(query)).items.map((item) => item.name);
  return { ...w, find, names };
}

describe("asking for something", () => {
  const drawers: Items = [
    { name: "Heat-set insert tip, M3", kind: "tool" }, { name: "M3 heat-set inserts, 5.7 mm", count: 112, specs: { pilot_hole_mm: 4 } }, { name: "M3 x 8 button head screws", count: 40 }, { name: "M5 x 30 screws", count: 8 },
    { name: "Birch plywood, 9 mm", kind: "material", category: "Wood and sheet", unit: "sheet", count: 1 }, { name: "Clear acrylic sheet, 3 mm", kind: "material", category: "Wood and sheet", unit: "sheet", count: 1 },
    { name: "Soil sensor", specs: { supply_v: 5 } }, { name: "Shapeoko", kind: "machine", location: "Back wall" }, { name: "Sensor cable", count: 2, notes: "Fits the pressure port" }
  ];

  it("says when nothing has every word, and shows only what comes near", async () => {
    const { find, names } = await stocked(drawers);
    expect(await find("M4 screw")).toMatchObject({ partial: true, total: 2 });
    expect(await names("M4 screw")).toEqual(["M5 x 30 screws", "M3 x 8 button head screws"].sort((a, b) => (a < b ? 1 : -1)));
    expect(await find("M4 heat-set insert")).toMatchObject({ partial: true });
    expect((await names("M4 heat-set insert"))[0]).toBe("M3 heat-set inserts, 5.7 mm");
    expect(await find("3 mm plywood")).toMatchObject({ partial: true, items: [{ name: "Birch plywood, 9 mm" }] });
    expect(await find("pressure sensor")).toMatchObject({ partial: true });
    // Sharing only a size or a unit is no likeness.
    expect(await names("3 mm sprocket")).toEqual([]);
    expect(await names("5 V sprocket")).toEqual([]);
  });

  it("does not take the name of a spec, a place or a category for the thing itself", async () => {
    const { names } = await stocked(drawers);
    expect(await names("5 V supply")).toEqual([]);
    expect(await names("wall plug")).toEqual([]);
    expect(await names("wood glue")).toEqual([]);
  });

  it("knows plurals, spellings and sizes, and puts the part before its tool", async () => {
    const { find, names } = await stocked(drawers);
    expect(await find("M3 heat-set insert")).toMatchObject({ partial: false, total: 2 });
    expect(await names("M3 heat-set insert")).toEqual(["M3 heat-set inserts, 5.7 mm", "Heat-set insert tip, M3"]);
    expect(await names("m3 heatset inserts")).toHaveLength(2);
    expect(await names("M3 screw")).toEqual(["M3 x 8 button head screws"]);
    expect(await names("4 mm insert")).toEqual(["M3 heat-set inserts, 5.7 mm"]);
    expect(await names("sheets")).toEqual(["Clear acrylic sheet, 3 mm", "Birch plywood, 9 mm"]);
  });

  it("does not mix up short words that only start alike", async () => {
    const { find, names } = await stocked([{ name: "Plant pot" }, { name: "M30 nut" }, { name: "PLA white", kind: "material" }]);
    expect(await names("PLA")).toEqual(["PLA white"]);
    expect(await find("M3 nut")).toMatchObject({ partial: true });
  });

  it("does not take a single letter for a word", async () => {
    const { ai, find, names } = await stocked([{ name: "OLED display" }, { name: "Hardwax oil" }, { name: "PETG ocean blue" }, { name: "Diaphragm pump" }, { name: "USB-C cable" }, { name: "Pine board" }]);
    expect(await names("O-ring 10 mm")).toEqual([]);
    expect(await names("D-sub plug")).toEqual([]);
    expect(await names("USB-C hub")).toEqual(["USB-C cable"]);
    expect((await ai("search", { query: "O-ring 10 mm" })).results).toEqual([]);
    expect(await find("USB-C cable")).toMatchObject({ partial: false, total: 1 });
  });

  it("finds something while its name is still being typed", async () => {
    const { names } = await stocked([{ name: "Black PETG", kind: "material" }]);
    expect(await names("pet")).toEqual(["Black PETG"]);
  });
});

describe("things on their way", () => {
  it("are found by name even when they were never in stock", async () => {
    const { ai, find } = await stocked([{ name: "Power drill", kind: "tool" }, { name: "M3 nut", count: 4 }, { name: "M4 nut", count: 4 }]);
    await ai("save_project", { name: "Lamp", parts: [{ name: "LED strip", quantity: 0.6, unit: "m" }] });
    await ai("save_order", { supplier: "Light shop", expectedAt: "2026-12-25", lines: [{ name: "LED strip, warm white 12 V", need: "L-1", quantity: 5, unit: "m" }, { item: "M3 nut", quantity: 100 }] });
    expect(await find("LED strip")).toEqual({
      query: "LED strip", items: [], total: 0, partial: false,
      onOrder: [{ orderId: "O-1", supplier: "Light shop", status: "ordered", expectedAt: "2026-12-25", name: "LED strip, warm white 12 V", itemId: null, needId: "L-1", projectId: "P-1", projectName: "Lamp", quantity: 5, unit: "m" }]
    });
    expect(await find("M3 nut")).toMatchObject({ items: [{ quantity: 4, onOrder: 100 }], onOrder: [{ quantity: 100 }] });
    const { results: [coming] } = await ai("find_stock", { status: "on_order" });
    expect(coming!.items.map((item) => item.name)).toEqual(["M3 nut"]);
    expect(coming!.onOrder.map((line) => line.name)).toEqual(["LED strip, warm white 12 V", "M3 nut"]);
    expect((await ai("find_stock", { kind: "tool" })).results[0]!.onOrder).toEqual([]);
    await ai("save_order", { order: "O-1", status: "arrived" });
    expect((await ai("find_stock", { status: "on_order" })).results[0]).toMatchObject({ items: [], onOrder: [] });
  });
});

it("knows whether an amount still is what was counted", async () => {
  const { ai, me, later } = await stocked([{ name: "Black PETG", kind: "material", unit: "g", count: 800 }]);
  const item = async () => (await ai("get_item", { item: "I-1" })).item;
  expect(await item()).toMatchObject({ confidence: "counted", sinceCount: 0 });
  later(60);
  await ai("save_stock", { items: [{ item: "I-1", use: 95 }] });
  expect(await item()).toMatchObject({ quantity: 705, sinceCount: -95 });
  await me("undo", { activity: "A-2" });
  expect(await item()).toMatchObject({ quantity: 800, sinceCount: 0 });
  await ai("save_stock", { items: [{ item: "I-1", use: 95 }] });
  // Kept in another unit from now on, it is still the same amount that was used.
  await ai("save_stock", { items: [{ item: "I-1", unit: "kg" }] });
  expect(await item()).toMatchObject({ quantity: 0.705, unit: "kg", sinceCount: -0.095 });
  await ai("save_stock", { items: [{ item: "I-1", use: 5, unit: "g" }] });
  expect(await item()).toMatchObject({ quantity: 0.7, sinceCount: -0.1 });
});

describe("what came or went since the count, when it all is saved at once", () => {
  const screws = "M3 x 8 screws";
  async function saved(...items: Items) {
    const w = await stocked(items);
    return { ...w, item: async () => (await w.ai("get_item", { item: "I-1" })).item };
  }

  it("takes what is named after the count for used or added since", async () => {
    const used = await saved({ name: screws, count: 10 }, { name: screws, use: 3 });
    expect(await used.item()).toMatchObject({ quantity: 7, confidence: "counted", sinceCount: -3 });
    const added = await saved({ name: screws, count: 10 }, { name: screws, add: 5 });
    expect(await added.item()).toMatchObject({ quantity: 15, confidence: "counted", sinceCount: 5 });
  });

  it("leaves out what came before the count, and the count itself", async () => {
    const { item, ai } = await saved({ name: screws, count: 50 });
    await ai("save_stock", { items: [{ name: screws, use: 3 }, { name: screws, count: 40 }] });
    expect(await item()).toMatchObject({ quantity: 40, sinceCount: 0 });
    await ai("save_stock", { items: [{ name: screws, count: 30 }, { name: screws, count: 20 }, { name: screws, use: 1 }] });
    expect(await item()).toMatchObject({ quantity: 19, sinceCount: -1 });
  });

  it("goes back to the count before when the last one is undone", async () => {
    const { item, ai, me } = await saved({ name: screws, count: 10 }, { name: screws, use: 3 });
    await ai("save_stock", { items: [{ name: screws, count: 20 }, { name: screws, use: 5 }] });
    expect(await item()).toMatchObject({ quantity: 15, sinceCount: -5 });
    await me("undo", { activity: "A-2" });
    expect(await item()).toMatchObject({ quantity: 7, sinceCount: -3 });
  });

  it("takes a parcel somebody looked through for seen as a whole", async () => {
    const { ai, later } = await workshop();
    const item = async () => (await ai("get_item", { item: "I-1" })).item;
    await ai("save_order", { supplier: "Bolts and Co", checked: true, lines: [{ name: screws, quantity: 10 }, { name: screws, quantity: 5 }] });
    expect(await item()).toMatchObject({ quantity: 15, confidence: "counted", sinceCount: 0 });
    later(60);
    await ai("save_stock", { items: [{ item: "I-1", use: 4 }] });
    expect(await item()).toMatchObject({ quantity: 11, sinceCount: -4 });
  });
});
