import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";

async function lamp() {
  const w = await workshop();
  await w.ai("save_stock", { items: [{ name: "M3 screw", count: 2, lowAt: 5 }, { name: "Solder", want: 1, unit: "roll" }] });
  await w.ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "E27 socket", quantity: 1, offers: [{ supplier: "Bauhaus", price: 4.5, url: "https://example.com/e27", chosen: true }] }, { name: "M3 screw", quantity: 8 }, { name: "Paint", optional: true }] });
  return w;
}

describe("shopping", () => {
  it("lists what projects lack, what is wanted and what is low, once each", async () => {
    const { ai } = await lamp();
    const { toBuy } = await ai("get_shopping", {});
    expect(toBuy.map(({ id, name, quantity, reason, projectName, supplier }) => ({ id, name, quantity, reason, projectName, supplier }))).toEqual([
      { id: "L-1", name: "E27 socket", quantity: 1, reason: "project", projectName: "Lamp", supplier: "Bauhaus" }, { id: "L-2", name: "M3 screw", quantity: 6, reason: "project", projectName: "Lamp", supplier: null },
      { id: "I-2", name: "Solder", quantity: 1, reason: "wanted", projectName: null, supplier: null }
    ]);
    await ai("save_project", { project: "Lamp", stage: "idea" });
    expect((await ai("get_shopping", {})).toBuy.map(({ id, reason, quantity }) => [id, reason, quantity])).toEqual([["I-1", "low", null], ["I-2", "wanted", 1]]);
  });

  it("does not let two projects both count on the same stock or the same parcel", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 insert", count: 6 }] });
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 insert", quantity: 8 }] });
    await ai("save_project", { name: "Clock", stage: "source", parts: [{ name: "M3 insert", quantity: 12, setAside: 4 }] });
    const short = async () => (await ai("get_shopping", {})).toBuy.map((line) => [line.projectName, line.quantity]);
    // 20 are needed and 6 are here, 4 of them held for the clock.
    expect(await short()).toEqual([["Lamp", 6], ["Clock", 8]]);
    await ai("save_order", { supplier: "Shop", lines: [{ item: "M3 insert", quantity: 10 }] });
    expect(await short()).toEqual([["Clock", 4]]);
  });
});

it("buys a tool once for everybody who needs it", async () => {
  const { ai, me } = await workshop();
  await ai("save_stock", { items: [{ name: "Bar clamp", kind: "tool", count: 1 }] });
  const parts = (quantity: number, optional = false) => [{ name: "Bar clamp", item: "Bar clamp", quantity, reusable: true, optional }];
  await ai("save_project", { name: "Maybe", stage: "source", parts: parts(9, true) });
  await ai("save_project", { name: "Tray", stage: "source", parts: parts(4) });
  await ai("save_project", { name: "Shelf", stage: "source", parts: parts(6) });
  await ai("save_project", { name: "Box", stage: "source", parts: parts(2) });
  const list = async () => (await ai("get_shopping", {})).toBuy.map((line) => [line.projectName, line.quantity]);
  // Six are needed at the most, and one is here.
  expect(await list()).toEqual([["Tray", 3], ["Shelf", 2]]);
  await me("save_order", { supplier: "Shop", lines: [{ need: "L-2", quantity: 3 }] });
  expect(await list()).toEqual([["Shelf", 2]]);
  expect((await ai("get_project", { project: "Box" })).needs[0]).toMatchObject({ state: "ordered", because: "1 of 2, the other is on its way" });
  await me("save_order", { order: "O-1", status: "arrived" });
  expect((await ai("get_project", { project: "Tray" })).needs[0]).toMatchObject({ state: "have", setAside: 0 });
  expect(await list()).toEqual([["Shelf", 2]]);
});

it("buys a tool once for everybody while nobody has one yet", async () => {
  const { ai, me } = await workshop();
  const parts = [{ name: "Hex key", spec: "2.5 mm", reusable: true }, { name: "Hex key 3", spec: "3 mm", reusable: true }];
  await ai("save_project", { name: "Tray", stage: "source", parts: [parts[0]!] });
  await ai("save_project", { name: "Shelf", stage: "source", parts });
  const list = async () => (await ai("get_shopping", {})).toBuy.map((line) => [line.projectName, line.name]);
  expect(await list()).toEqual([["Tray", "Hex key"], ["Shelf", "Hex key 3"]]);
  await me("save_order", { supplier: "Shop", lines: [{ need: "L-1", quantity: 1 }] });
  expect(await list()).toEqual([["Shelf", "Hex key 3"]]);
  expect((await ai("get_project", { project: "Shelf" })).needs.map((need) => need.state)).toEqual(["ordered", "buy"]);
  await me("save_order", { order: "O-1", status: "arrived" });
  expect((await ai("get_project", { project: "Shelf" })).needs.map((need) => need.state)).toEqual(["have", "buy"]);
});

it("does not lend what another project uses up", async () => {
  const { ai } = await workshop();
  await ai("save_stock", { items: [{ name: "Drill bit", count: 0 }] });
  await ai("save_project", { name: "Tray", stage: "source", parts: [{ name: "Drill bit", item: "Drill bit", quantity: 2 }] });
  await ai("save_project", { name: "Shelf", stage: "source", parts: [{ name: "Drill bit", item: "Drill bit", quantity: 1, reusable: true }] });
  await ai("save_order", { supplier: "Shop", lines: [{ need: "L-1", quantity: 2 }] });
  expect((await ai("get_project", { project: "Shelf" })).needs[0]).toMatchObject({ state: "buy", short: 1 });
});

describe("save_order", () => {
  it("goes from ordered to the shelf and holds the parts for the project", async () => {
    const { ai, me } = await lamp();
    const { order } = await ai("save_order", { supplier: "Bauhaus", number: "B-1001", expectedAt: "2026-12-05", total: 12.5, lines: [{ need: "L-1", price: 4.5 }, { need: "L-2", quantity: 20 }, { item: "Solder" }] });
    expect(order).toMatchObject({ id: "O-1", status: "ordered", currency: "EUR", lines: [{ id: "1", name: "E27 socket", needId: "L-1", quantity: 1 }, { id: "2", itemId: "I-1", quantity: 20 }, { id: "3", itemId: "I-2", quantity: 1, unit: "roll" }] });
    expect((await ai("get_shopping", {})).toBuy).toEqual([]);
    expect((await ai("get_project", { project: "Lamp" })).needs.map((need) => need.state)).toEqual(["ordered", "ordered", "buy"]);

    await me("save_order", { order: "O-1", received: [{ line: "2", quantity: 12, location: "Drawer 1" }] });
    expect((await ai("get_item", { item: "I-1" })).item).toMatchObject({ quantity: 14, confidence: "counted", location: "Drawer 1", onOrder: 8, setAside: 8, available: 6 });
    expect((await me("save_order", { order: "B-1001", status: "arrived" })).order).toMatchObject({ status: "arrived", lines: [{ received: 1 }, { received: 20 }, { received: 1 }] });
    // Saying it twice must not double the stock.
    await me("save_order", { order: "O-1", status: "arrived" });
    const detail = await ai("get_project", { project: "Lamp" });
    expect(detail.needs.slice(0, 2).map(({ state, setAside, item }) => [state, setAside, item!.quantity])).toEqual([["have", 1, 1], ["have", 8, 22]]);
    expect((await ai("get_item", { item: "E27 socket" })).item).toMatchObject({ supplier: "Bauhaus", unitCost: 4.5, currency: "EUR" });
    expect((await ai("get_item", { item: "Solder" })).item).toMatchObject({ quantity: 1, want: null });
    expect(detail.orders.map((row) => row.id)).toEqual(["O-1"]);
    await expect(ai("save_order", { order: "O-1", status: "ordered" })).rejects.toMatchObject({ code: "conflict" });
  });

  it("keeps the price for the unit the thing is kept in, not for the one it was ordered in", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Black PETG", kind: "material", unit: "g", count: 200 }, { name: "Wood glue", kind: "consumable", unit: "ml", count: 50, unitCost: 0.01, currency: "EUR" }] });
    await ai("save_order", { supplier: "Shop", lines: [{ item: "Black PETG", quantity: 2, unit: "kg", price: 40 }, { item: "Wood glue", quantity: 1, unit: "bottle", price: 9 }] });
    await me("save_order", { order: "O-1", status: "arrived" });
    expect((await ai("get_item", { item: "Black PETG" })).item).toMatchObject({ quantity: 2200, unit: "g", unitCost: 0.02, currency: "EUR", supplier: "Shop" });
    // Nobody knows how much is in a bottle, so what is known stays.
    expect((await ai("get_item", { item: "Wood glue" })).item).toMatchObject({ quantity: 50, unit: "ml", unitCost: 0.01, currency: "EUR" });
  });

  it("does not claim a count when only an assistant said it arrived", async () => {
    const { ai } = await lamp();
    await ai("save_order", { supplier: "Shop", lines: [{ name: "Ferrite bead", quantity: 10 }] });
    const { notes } = await ai("save_order", { order: "O-1", status: "arrived" });
    expect(notes).toEqual(["Ferrite bead: 10 pcs came, 10 pcs now.", "The amounts are marked as not counted. Send checked: true if the person has seen what came."]);
    expect((await ai("get_item", { item: "Ferrite bead" })).item).toMatchObject({ quantity: 10, confidence: "unverified" });
    await ai("undo", {});
    expect((await ai("fetch", { id: "O-1" })).data).toMatchObject({ status: "ordered", lines: [{ received: 0 }] });
    await expect(ai("get_item", { item: "Ferrite bead" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("knows which part an order is for, and asks when it could be two", async () => {
    const { ai } = await lamp();
    const first = await ai("save_order", { supplier: "Bauhaus", number: "1", lines: [{ name: "E27 Socket", quantity: 1 }, { name: "Button head M3 screw, black", quantity: 50 }] });
    expect(first.order.lines[0]).toMatchObject({ needId: "L-1", projectName: "Lamp" });
    expect(first.order.lines[1]).toMatchObject({ needId: null, projectId: null });
    expect(first.notes).toEqual([`"E27 Socket" is on its way as E27 socket for Lamp (L-1).`, expect.stringMatching(/may be M3 screw for Lamp \(L-2\)/u)]);
    await ai("save_project", { name: "Clock", stage: "source", parts: [{ name: "Dowel" }, { name: "Plywood", quantity: 1, unit: "sheet" }] });
    await ai("save_project", { name: "Shelf", stage: "source", parts: [{ name: "Dowel" }] });
    const second = await ai("save_order", { supplier: "Wood shop", lines: [{ name: "Dowel", quantity: 2 }, { name: "Plywood", need: null }] });
    expect(second.order.lines.map((line) => line.needId)).toEqual([null, null]);
    expect(second.notes).toEqual([expect.stringMatching(/could be Dowel for Clock \(L-4\) or Dowel for Shelf \(L-6\)/u), "No amount was given for Plywood, so this is 1 pc."]);
  });

  it("keeps two lines for one thing apart, and still reads the same list twice without doubling it", async () => {
    const { ai } = await lamp();
    await ai("save_project", { name: "Shelf", stage: "source", parts: [{ name: "E27 socket", quantity: 3 }] });
    const lines = [{ name: "E27 socket", need: "L-1" }, { name: "E27 socket", need: "L-4" }, { name: "Glue", quantity: 1 }, { name: "Glue", quantity: 2 }];
    const { order } = await ai("save_order", { supplier: "Bauhaus", number: "9", lines });
    expect(order.lines.map(({ needId, quantity }) => [needId, quantity])).toEqual([["L-1", 1], ["L-4", 3], [null, 1], [null, 2]]);
    const again = await ai("save_order", { supplier: "Bauhaus", number: "9", lines });
    expect(again.order.lines.map(({ id, quantity }) => [id, quantity])).toEqual([["1", 1], ["2", 3], ["3", 1], ["4", 2]]);
    await ai("save_order", { supplier: "Hardware store" });
    expect((await ai("list_activity", { limit: 1 })).activity[0]!.summary).toBe("Wrote down an order from Hardware store");
  });

  it("reads the same confirmation email twice without a second order, and stops counting cancelled ones", async () => {
    const { ai } = await lamp();
    await ai("save_order", { supplier: "Mouser", number: "77", lines: [{ item: "M3 screw", quantity: 10 }] });
    const again = await ai("save_order", { supplier: "mouser", number: "77", status: "shipped", trackingUrl: "https://example.com/track" });
    expect(again.order).toMatchObject({ id: "O-1", status: "shipped" });
    expect((await ai("get_item", { item: "I-1" })).item.onOrder).toBe(10);
    await ai("save_order", { order: "O-1", status: "cancelled" });
    expect((await ai("get_item", { item: "I-1" })).item.onOrder).toBe(0);
    await expect(ai("save_order", { lines: [] })).rejects.toThrow(/needs a supplier/u);
    await expect(ai("save_order", { order: "O-1", received: [{ line: "nope", quantity: 1 }] })).rejects.toThrow(/has no line "nope"/u);
  });

  it("takes what came as the total, and puts a wrong amount right", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Waterer", stage: "source", parts: [{ name: "Silicone hose", quantity: 1.5, unit: "m" }] });
    await ai("save_order", { supplier: "Shop", lines: [{ need: "L-1", quantity: 2 }], status: "arrived" });
    const hose = async () => (await ai("get_item", { item: "Silicone hose" })).item;
    expect(await hose()).toMatchObject({ quantity: 2, confidence: "unverified", setAside: 1.5 });
    const { order, notes } = await ai("save_order", { order: "O-1", received: [{ line: "1", quantity: 1 }], checked: true });
    expect(order).toMatchObject({ status: "arrived", lines: [{ quantity: 2, received: 1, counted: true }] });
    expect(notes).toEqual(["Silicone hose: 1 m less than booked in, 1 m now."]);
    expect(await hose()).toMatchObject({ quantity: 1, confidence: "counted", setAside: 1 });
    // The same total again changes nothing.
    expect((await me("save_order", { order: "O-1", received: [{ line: "1", quantity: 1 }] })).notes).toEqual([]);
    await me("save_order", { order: "O-1", received: [{ line: "1", quantity: 2 }] });
    expect(await hose()).toMatchObject({ quantity: 2, setAside: 1.5 });
    await me("save_stock", { items: [{ item: "Silicone hose", count: 1.2 }] });
    expect((await ai("save_order", { order: "O-1", received: [{ line: "1", quantity: 1 }] })).notes[0]).toBe("Silicone hose was counted after this came, so its stock was left alone.");
    expect(await hose()).toMatchObject({ quantity: 1.2, confidence: "counted" });
  });

  it("takes back only what came after the last look at the shelf, for each line by itself", async () => {
    const { ai, me } = await workshop();
    const nuts = async () => (await ai("get_item", { item: "M3 nut" })).item.quantity;
    const came = async (line: string, quantity: number) => (await me("save_order", { order: "O-1", received: [{ line, quantity }] })).notes[0];
    await ai("save_stock", { items: [{ name: "M3 nut", count: 10 }] });
    await ai("save_order", { supplier: "Shop", lines: [{ item: "M3 nut", quantity: 5 }, { item: "M3 nut", quantity: 5 }] });
    await came("1", 5);
    await me("save_stock", { items: [{ item: "M3 nut", count: 12 }] });
    await came("2", 5);
    expect(await nuts()).toBe(17);
    // Whoever counted 12 had the first five in hand, or saw that they were not there.
    expect(await came("1", 0)).toBe("M3 nut was counted after this came, so its stock was left alone.");
    expect(await nuts()).toBe(17);
    expect(await came("2", 3)).toBe("M3 nut: 2 pcs less than booked in, 15 pcs now.");
    // Some of a line before the count, and some after it.
    await came("1", 4);
    await me("save_stock", { items: [{ item: "M3 nut", estimate: 20 }] });
    await came("1", 6);
    expect(await nuts()).toBe(22);
    expect(await came("1", 1)).toBe("M3 nut: 2 pcs less than booked in, 20 pcs now. The rest came before it was counted, so that was left alone.");
    expect(await nuts()).toBe(20);
    // What was undone in between is as if it never happened.
    await came("2", 5);
    await me("save_stock", { items: [{ item: "M3 nut", count: 9 }] });
    await me("undo", {});
    expect(await came("2", 3)).toBe("M3 nut: 2 pcs less than booked in, 20 pcs now.");
  });

  it("counts what came once the person has seen it, but not what lay there before", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Glue" }] });
    await ai("save_order", { supplier: "Shop", status: "arrived", lines: [{ item: "Glue", quantity: 1 }, { name: "Fuse", quantity: 5 }] });
    const { order, notes } = await ai("save_order", { order: "O-1", checked: true });
    expect(order.lines.map((line) => line.counted)).toEqual([true, true]);
    expect(notes).toEqual(["Fuse: 5 pcs, now marked as counted."]);
    expect((await ai("get_item", { item: "Fuse" })).item).toMatchObject({ quantity: 5, confidence: "counted" });
    expect((await ai("get_item", { item: "Glue" })).item).toMatchObject({ quantity: 1, confidence: "unverified" });
  });

  it("books in what was bought in a shop and is already here", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Birch plywood 9 mm", kind: "material", category: "Sheet goods", unit: "sheet", count: 1 }] });
    const { order, notes } = await ai("save_order", { supplier: "Wood shop", checked: true, lines: [{ name: "Birch plywood 12 mm", quantity: 1, unit: "sheet" }, { name: "Acrylic", quantity: 2, unit: "sheets" }, { name: "Hinge", quantity: 4 }] });
    expect(order).toMatchObject({ status: "arrived", lines: [{ received: 1, counted: true }, { received: 2 }, { received: 4 }] });
    const items = await Promise.all(["Birch plywood 12 mm", "Acrylic", "Hinge"].map(async (item) => (await ai("get_item", { item })).item));
    expect(items.map(({ kind, category, confidence }) => [kind, category, confidence])).toEqual([["material", "Sheet goods", "counted"], ["material", null, "counted"], ["part", null, "counted"]]);
    expect(notes).toEqual([
      "Birch plywood 12 mm (I-2) is new in stock. It is filed like Birch plywood 9 mm: material, Sheet goods.", "Birch plywood 12 mm: 1 sheet came, 1 sheet now.",
      "Acrylic (I-3) is new in stock. It is filed as a material.", "Acrylic: 2 sheets came, 2 sheets now.", "Hinge: 4 pcs came, 4 pcs now."
    ]);
  });

  it("adds nothing when an order is said to have arrived a second time", async () => {
    const { ai, me } = await workshop();
    await ai("save_order", { supplier: "Shop", number: "7", lines: [{ name: "Magnet", quantity: 10 }, { name: "Glue", quantity: 1 }] });
    const first = await me("save_order", { order: "O-1", status: "arrived", received: [{ line: "Magnet", quantity: 8 }] });
    expect(first.notes).toEqual(["Magnet: 8 pcs came, 8 pcs now.", "Not booked in: 1 pc of Glue. If more came, send `received` with the total."]);
    const again = await ai("save_order", { supplier: "Shop", number: "7", status: "arrived" });
    expect(again.order.lines.map((line) => line.received)).toEqual([8, 0]);
    expect(again.notes).toEqual(["Updated O-1, which already has that order number.", "Not booked in: 2 pcs of Magnet and 1 pc of Glue. If more came, send `received` with the total."]);
    expect((await ai("get_item", { item: "Magnet" })).item.quantity).toBe(8);
  });

  it("fills in whole packs, because the price is for the pack", async () => {
    const { ai, me } = await workshop();
    const pack = { supplier: "Bolt shop", price: 3, packSize: 100 };
    await ai("save_project", { name: "Lamp", stage: "source", parts: [
      { name: "M3 nut", quantity: 20, offers: [pack] }, { name: "M4 nut", quantity: 100, offers: [pack] }, { name: "M5 nut", quantity: 5, offers: [pack, { ...pack, supplier: "Other shop", packSize: 50 }] }
    ] });
    const { order, notes } = await ai("save_order", { supplier: "Bolt shop", lines: [{ need: "L-1", price: 3 }, { need: "L-2" }, { need: "L-3" }] });
    expect(order.lines.map(({ quantity }) => quantity)).toEqual([100, 100, 5]);
    expect(notes.slice(0, 2)).toEqual([
      "No amount was given for M3 nut, so this is what the parts list of Lamp is missing, in whole packs: 100 pcs.", "No amount was given for M4 nut, so this is what the parts list of Lamp is missing: 100 pcs."
    ]);
    await me("save_order", { order: "O-1", status: "arrived" });
    expect((await ai("get_item", { item: "M3 nut" })).item).toMatchObject({ quantity: 100, setAside: 20, available: 80, unitCost: 0.03 });
  });

  it("gives each line of one item its own amount", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "M3 nut", count: 0 }] });
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 nut", quantity: 5 }] });
    await ai("save_project", { name: "Clock", stage: "source", parts: [{ name: "M3 nut", quantity: 3 }] });
    await ai("save_order", { supplier: "Shop", lines: [{ need: "L-1" }, { need: "L-2" }] });
    const { order } = await me("save_order", { order: "O-1", received: [{ line: "I-1", quantity: 5 }, { line: "I-1", quantity: 3 }] });
    expect(order).toMatchObject({ status: "arrived", lines: [{ received: 5 }, { received: 3 }] });
    expect((await ai("get_item", { item: "M3 nut" })).item.quantity).toBe(8);
    await expect(me("save_order", { order: "O-1", received: [{ line: "1", quantity: 5 }, { line: "1", quantity: 3 }] })).rejects.toThrow("Line 1 (M3 nut) is named twice. Send one total for it.");
  });

  it("fills in an amount nobody gave, and says so", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "LED strip", unit: "cm", count: 20 }, { name: "Solder", unit: "roll", want: 2 }] });
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "LED strip", quantity: 0.55, unit: "m" }] });
    const { order, notes } = await ai("save_order", { supplier: "Shop", lines: [{ need: "L-1" }, { item: "Solder" }, { name: "Mystery box" }] });
    expect(order.lines.map(({ quantity, unit }) => [quantity, unit])).toEqual([[0.35, "m"], [2, "roll"], [1, "pcs"]]);
    expect(notes).toEqual([
      "No amount was given for LED strip, so this is what the parts list of Lamp is missing: 0.35 m.", "No amount was given for Solder, so this is what the shopping list says: 2 rolls.",
      "No amount was given for Mystery box, so this is 1 pc."
    ]);
  });

  it("keeps what a line brought until that is taken back first", async () => {
    const { ai } = await workshop();
    await ai("save_stock", { items: [{ name: "Red PLA", count: 0, unit: "g" }] });
    await ai("save_order", { supplier: "Shop", status: "arrived", lines: [{ name: "Blue PLA", quantity: 500, unit: "g" }] });
    const grams = async (item: string) => (await ai("get_item", { item })).item.quantity;
    for (const change of [{ remove: true as const }, { item: "Red PLA" }, { unit: "spool" }]) {
      await expect(ai("save_order", { order: "O-1", lines: [{ id: "1", ...change }] })).rejects.toThrow("500 g of Blue PLA is in stock already. Send received with line 1 and quantity 0 first, then change the line and send what came again.");
    }
    // The words, the price and the same unit again may change.
    await ai("save_order", { order: "O-1", lines: [{ id: "1", name: "Blue PLA, matte", price: 20, unit: "g" }] });
    await ai("save_order", { order: "O-1", received: [{ line: "1", quantity: 0 }], lines: [] });
    await ai("save_order", { order: "O-1", lines: [{ id: "1", item: "Red PLA" }], received: [{ line: "1", quantity: 500 }] });
    expect([await grams("Blue PLA"), await grams("Red PLA")]).toEqual([0, 500]);
  });

  it("gives what was ordered for a project to the part that is there already", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "PG7 gland, black", count: 0 }] });
    await ai("save_project", { name: "Shelf", stage: "source", parts: [{ name: "Hardwax oil", quantity: 1 }, { name: "Dowel, beech" }, { name: "Dowel, oak" }, { name: "Cable entry", item: "I-1", quantity: 2 }] });
    const { order, notes } = await me("save_order", { supplier: "Shop", lines: [
      { name: "Hardwax oil, clear", quantity: 1, project: "Shelf" }, { item: "I-1", quantity: 2, project: "Shelf" }, { name: "Dowel", quantity: 4, project: "Shelf" }
    ] });
    // Two dowels would do, so that one stays a line of its own.
    expect(order.lines.map((line) => line.needId)).toEqual(["L-1", "L-4", "L-5"]);
    expect(notes).toEqual([`"Hardwax oil, clear" is on its way as Hardwax oil for Shelf (L-1).`, `"PG7 gland, black" is on its way as Cable entry for Shelf (L-4).`, "Dowel is on the parts list of Shelf now.",
      "Shelf still has to buy Dowel, beech (L-2), Dowel, oak (L-3). If L-5 is one of these, send its order line again with `need` and remove it from the parts list, or it is bought twice."]);
    expect((await ai("get_project", { project: "Shelf" })).needs.map((need) => [need.name, need.state])).toEqual([["Hardwax oil", "ordered"], ["Dowel, beech", "buy"], ["Dowel, oak", "buy"], ["Cable entry", "ordered"], ["Dowel", "ordered"]]);
  });

  it("connects a line to the part it was after all, and leaves alone what somebody said is something else", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Tray", stage: "source", parts: [{ name: "Walnut blank", quantity: 1 }, { name: "Oil", quantity: 1 }] });
    await me("save_order", { supplier: "Timber yard", lines: [{ name: "Walnut board", quantity: 1, project: "Tray" }] });
    const { order, notes } = await ai("save_order", { order: "O-1", lines: [{ id: "1", need: "L-1" }] });
    await ai("remove", { id: "L-3" });
    expect([order.lines[0]!.needId, notes]).toEqual(["L-1", []]);
    expect((await ai("get_shopping", {})).toBuy.map((line) => line.name)).toEqual(["Oil"]);
    // It is alike enough to be taken for the oil, and somebody was asked.
    const other = await me("save_order", { supplier: "Timber yard", lines: [{ name: "Oil, dark", quantity: 1, project: "Tray", need: null }] });
    expect([other.order.lines[0]!.needId, other.notes]).toEqual(["L-4", ["Oil, dark is on the parts list of Tray now."]]);
  });

  it("keeps a thing that only may be a part apart from what the part is linked to", async () => {
    const { ai, me } = await workshop();
    await ai("save_stock", { items: [{ name: "Cable gland", count: 8, location: "Cabinet B" }] });
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "Cable gland", quantity: 2, setAside: 2 }, { name: "M3 screws", quantity: 12 }] });
    await me("save_order", { supplier: "Shop", lines: [{ name: "Cable gland spanner", quantity: 1, price: 9, project: "Lamp" }, { name: "M3 screws black", quantity: 5, project: "Lamp" }] });
    // The second kind of screw is sent later, and does not take the place of the first.
    const { order } = await me("save_order", { order: "O-1", lines: [{ name: "M3 screws steel", quantity: 7, project: "Lamp" }] });
    expect(order.lines.map(({ name, needId, itemId }) => [name, needId, itemId])).toEqual([["Cable gland spanner", "L-1", null], ["M3 screws black", "L-2", null], ["M3 screws steel", "L-2", null]]);
    const { notes } = await me("save_order", { order: "O-1", status: "arrived" });
    const stock = async () => (await ai("find_stock", {})).results[0]!.items.map(({ name, quantity, unitCost }) => [name, quantity, unitCost]);
    expect(await stock()).toEqual([["Cable gland", 8, null], ["Cable gland spanner", 1, 9], ["M3 screws black", 5, null], ["M3 screws steel", 7, null]]);
    expect(notes).toEqual(["Cable gland spanner: 1 pc came, 1 pc now.", "M3 screws black: 5 pcs came, 5 pcs now.", "M3 screws steel: 7 pcs came, 7 pcs now."]);
    const parts = async () => (await ai("get_project", { project: "Lamp" })).needs.map(({ itemId, setAside, state, maybe }) => [itemId, setAside, state, maybe?.name ?? null]);
    expect(await parts()).toEqual([["I-1", 2, "have", null], ["I-3", 5, "buy", "M3 screws steel"]]);
    // Fewer spanners say nothing about the glands that are kept for the lamp.
    await me("save_order", { order: "O-1", received: [{ line: "1", quantity: 0 }] });
    expect(await parts()).toMatchObject([["I-1", 2, "have", null], ["I-3", 5, "buy", "M3 screws steel"]]);
  });

  it("answers only a question about a part that it was just ordered for", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Waterer", stage: "source", parts: [{ name: "Pump", quantity: 1 }] });
    await me("save_order", { supplier: "Shop", status: "arrived", lines: [{ name: "12 V pump", need: "L-1", quantity: 1 }] });
    await ai("save_project", { project: "Waterer", parts: [{ id: "L-1", undecided: "Too weak. A 24 V one, or two of these?" }] });
    await ai("ask_maker", { questions: [{ title: "A 24 V pump, or two 12 V ones?", need: "L-1", answer: "text" }] });
    expect((await me("save_order", { order: "O-1", checked: true })).notes).toEqual([]);
    expect(await ai("get_project", { project: "Waterer" })).toMatchObject({ needs: [{ state: "decide", decided: null }], tasks: [{ status: "open", answer: null }] });
  });

  it("does not hand what has come to another project behind the back of the first", async () => {
    const { ai } = await workshop();
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "Nut", quantity: 4 }] });
    await ai("save_project", { name: "Box", stage: "source", parts: [{ name: "Nut", quantity: 4 }] });
    await ai("save_order", { supplier: "Shop", status: "arrived", lines: [{ name: "Nut", need: "L-1", quantity: 4 }] });
    for (const need of ["L-2", null]) await expect(ai("save_order", { order: "O-1", lines: [{ id: "1", need, item: "I-1" }] })).rejects.toThrow("4 pcs of Nut is in stock already.");
    expect((await ai("save_order", { order: "O-1", lines: [{ id: "1", need: "L-1", price: 2 }] })).order.lines[0]).toMatchObject({ needId: "L-1", price: 2 });
  });

  it("does not ask whether something new is the part it came for", async () => {
    const { ai, me } = await workshop();
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 screws", quantity: 10 }] });
    const { notes } = await me("save_order", { supplier: "Shop", status: "arrived", lines: [{ name: "M3 screws black", need: "L-1", quantity: 10 }] });
    expect(notes).toEqual(["M3 screws black: 10 pcs came, 10 pcs now."]);
  });

  it("gives a new link to a part whose item was removed", async () => {
    const { bench, ai } = await workshop();
    await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "E27 socket" }] });
    await ai("save_order", { supplier: "Shop", lines: [{ need: "L-1" }] });
    await ai("save_stock", { items: [{ name: "Broken socket", need: "L-1" }] });
    // A workshop from before links were cleared can still hold such a link.
    bench.store.write({ kind: "person", name: "You" }, "remove", (tx) => { tx.remove("items", "I-1"); tx.say("Removed it"); });
    await ai("save_order", { order: "O-1", status: "arrived", checked: true });
    expect((await ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ itemId: "I-2", state: "have" });
  });

  it("stays quick with many lines in a big workshop", async () => {
    const { bench, ai } = await workshop();
    await ai("save_stock", { items: Array.from({ length: 60 }, (_, n) => ({ name: `Part number ${n}`, count: 0 })) });
    await ai("save_project", { name: "Lamp", stage: "source", parts: Array.from({ length: 60 }, (_, n) => ({ name: `Part number ${n}` })) });
    let read = 0;
    const list = bench.store.list.bind(bench.store);
    bench.store.list = ((table, options) => {
      if (["items", "needs", "projects", "orders"].includes(table)) read += 1;
      return list(table, options);
    }) as typeof bench.store.list;
    const { order } = await ai("save_order", { supplier: "Shop", status: "arrived", lines: Array.from({ length: 80 }, (_, n) => ({ name: `part number ${n}`, quantity: 1 })) });
    expect(order.lines.filter((line) => line.needId)).toHaveLength(60);
    expect(read).toBeLessThan(20);
  });
});

describe("an order in the history", () => {
  it("names what was ordered, what came and what was only counted", async () => {
    const { ai, me } = await workshop();
    const said = async () => (await ai("list_activity", { limit: 1 })).activity[0]!.summary;
    await me("save_order", { supplier: "Bolt and Barrow", lines: [{ name: "Silicone cord", quantity: 2, unit: "m" }, { name: "Clamp", quantity: 3 }] });
    expect(await said()).toBe("Ordered 2 m of Silicone cord and 1 more from Bolt and Barrow");
    await me("save_order", { order: "O-1", received: [{ line: "Clamp", quantity: 1 }] });
    expect(await said()).toBe("Got 1 pc of Clamp from Bolt and Barrow, more to come");
    await ai("save_order", { order: "O-1", status: "arrived" });
    expect(await said()).toBe("Got 2 m of Silicone cord and 1 more from Bolt and Barrow");
    await me("save_order", { order: "O-1", checked: true });
    expect(await said()).toBe("Counted what came from Bolt and Barrow");
    await me("save_order", { order: "O-1", received: [{ line: "Clamp", quantity: 2 }] });
    expect(await said()).toBe("Corrected what came from Bolt and Barrow");
  });

  it("does not take a purchase nobody named the shop of for a shop", async () => {
    const { ai, me } = await workshop();
    const { order } = await me("save_order", { supplier: "Bought in a shop", status: "arrived", checked: true, lines: [{ name: "Desoldering braid", quantity: 1 }] });
    expect((await ai("list_activity", { limit: 1 })).activity[0]!.summary).toBe("Got 1 pc of Desoldering braid");
    expect((await ai("get_item", { item: order.lines[0]!.itemId! })).item).toMatchObject({ quantity: 1, supplier: null });
    expect((await me("remove", { id: "O-1" })).summary).toBe("Removed what was bought in a shop from the orders");
  });
});

it("puts a thing ordered for a project on its parts list, and one Undo takes back both", async () => {
  const { ai, me } = await workshop();
  await ai("save_project", { name: "Desk tray", stage: "source", parts: [{ name: "Felt pads", quantity: 8 }] });
  const { order } = await me("save_order", { supplier: "Oak and Ember", lines: [{ name: "Felt pads", quantity: 8, project: "P-1" }, { name: "Oil", quantity: 250, unit: "ml", project: "Desk tray" }] });
  expect(order.lines.map(({ needId, projectName }) => [needId, projectName])).toEqual([["L-1", "Desk tray"], ["L-2", "Desk tray"]]);
  expect((await ai("get_project", { project: "P-1" })).needs).toMatchObject([{ name: "Felt pads", state: "ordered" }, { name: "Oil", quantity: 250, unit: "ml", state: "ordered" }]);
  await me("undo", { activity: (await ai("list_activity", { limit: 1 })).activity[0]!.id });
  expect((await ai("get_project", { project: "P-1" })).needs.map(({ name }) => name)).toEqual(["Felt pads"]);
  expect((await ai("get_shopping", {})).open).toEqual([]);
});

it("keeps no more of a parcel for a project than it still has to build in", async () => {
  const { ai, me } = await workshop();
  await me("save_stock", { items: [{ name: "M3 screw", count: 10 }] });
  await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 screw", quantity: 20 }] });
  await ai("save_project", { name: "Clock", stage: "source", parts: [{ name: "M3 screw", quantity: 10 }] });
  await me("save_stock", { items: [{ item: "M3 screw", use: 10, project: "Lamp" }] });
  await me("save_order", { supplier: "Shop", status: "arrived", lines: [{ need: "L-1", quantity: 20 }] });
  expect((await ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ used: 10, setAside: 10, state: "have", because: "10 pcs used already, 20 pcs in stock" });
  // The other ten are there for whoever needs them.
  expect((await ai("get_project", { project: "Clock" })).needs[0]).toMatchObject({ state: "have", because: "10 pcs free" });
  expect((await ai("get_shopping", {})).toBuy).toEqual([]);
  await ai("save_project", { project: "Lamp", stage: "done" });
  expect((await ai("get_item", { item: "M3 screw" })).item).toMatchObject({ quantity: 10, setAside: 0 });
});

it("leaves spares alone that somebody wanted to keep on top", async () => {
  const { ai, me } = await workshop();
  await me("save_stock", { items: [{ name: "M3 screw", count: 30 }] });
  await ai("save_project", { name: "Lamp", stage: "source", parts: [{ name: "M3 screw", quantity: 20, setAside: 25 }] });
  await me("save_order", { supplier: "Shop", status: "arrived", lines: [{ need: "L-1", quantity: 5 }] });
  expect((await ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ setAside: 25 });
});

it("knows what one costs, however many lines the purchase was split into", async () => {
  const { ai, me } = await workshop();
  for (const name of ["Lamp", "Clock", "Tray"]) await ai("save_project", { name, stage: "source", parts: [{ name: "M3 nut", quantity: 1 }] });
  // Three for two cents: whole cents cannot be shared out evenly.
  const lines = ["L-1", "L-2", "L-3"].map((need, n) => ({ name: "M3 nut", need, quantity: 1, price: [0.01, 0.01, 0][n]! }));
  await me("save_order", { supplier: "Shop", status: "arrived", lines: [...lines, { name: "Wire", quantity: 2, unit: "m", price: 3 }, { name: "Wire", quantity: 50, unit: "cm", price: 2 }, { name: "Sticker", quantity: 1 }] });
  const cost = async (item: string) => (await ai("get_item", { item })).item.unitCost;
  expect(await cost("M3 nut")).toBe(0.006667);
  expect(await cost("Wire")).toBe(2);
  expect(await cost("Sticker")).toBeNull();
  // One of them comes later, and what is known by then is the same.
  await me("save_order", { supplier: "Other shop", lines: [{ item: "M3 nut", quantity: 1, price: 0.05 }, { item: "M3 nut", need: "L-3", quantity: 1, price: 0 }] });
  await me("save_order", { order: "O-2", received: [{ line: "2", quantity: 1 }] });
  expect(await cost("M3 nut")).toBe(0.025);
});
