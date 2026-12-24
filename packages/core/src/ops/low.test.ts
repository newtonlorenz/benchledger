/** What is low, what was only ever wanted, what was built in, and how many to buy. */
import { describe, expect, it } from "vitest";
import { workshop } from "../testing/bench.js";
import type { Workshop } from "../testing/bench.js";

const lowOnTheBench = async ({ ai }: Workshop) => (await ai("workshop_overview", {})).low.map((item) => item.name);
const toBuy = async ({ ai }: Workshop) => (await ai("get_shopping", {})).toBuy.map(({ name, reason }) => [name, reason]);
const itemOf = async ({ ai }: Workshop, item: string) => (await ai("get_item", { item })).item;

describe("what was built in", () => {
  it("has not run out, unless somebody asked to be warned", async () => {
    const w = await workshop();
    await w.ai("save_stock", { items: [{ name: "Pump", count: 1 }, { name: "Hose clip", count: 2, lowAt: 2 }, { name: "PETG", kind: "material", unit: "g", count: 40 }, { name: "Fuse", count: 1 }] });
    await w.ai("save_project", { name: "Plant waterer", stage: "make", parts: [{ name: "Pump" }, { name: "Hose clip", quantity: 2 }, { name: "PETG", quantity: 40, unit: "g" }] });
    await w.me("save_run", { project: "Plant waterer", process: "assemble", status: "done", outcome: "good", materials: [{ item: "Pump", amount: 1 }, { item: "Hose clip", amount: 2 }, { item: "PETG", amount: 40 }] });
    await w.me("save_stock", { items: [{ item: "Fuse", use: 1 }] });
    expect(await itemOf(w, "Pump")).toMatchObject({ quantity: 0, status: "out", builtInto: "Plant waterer" });
    // An empty spool is empty, and nobody knows where the fuse went.
    for (const name of ["Hose clip", "PETG", "Fuse"]) expect((await itemOf(w, name)).builtInto).toBeNull();
    expect((await lowOnTheBench(w)).sort()).toEqual(["Fuse", "Hose clip", "PETG"]);
    expect((await w.ai("search", { query: "pump" })).results[0]!.about).toBe("None left, built into Plant waterer");
    // Every place that says what is low says the same.
    expect((await toBuy(w)).map(([name]) => name).sort()).toEqual(["Fuse", "Hose clip", "PETG"]);
    await w.me("save_stock", { items: [{ item: "Pump", lowAt: 1 }] });
    expect(await lowOnTheBench(w)).toContain("Pump");
  });

  it("also counts for what a finished project had reserved", async () => {
    const w = await workshop();
    await w.ai("save_stock", { items: [{ name: "Pump", count: 1 }] });
    await w.ai("save_project", { name: "Plant waterer", stage: "make", parts: [{ name: "Pump", setAside: 1 }] });
    await w.me("save_project", { project: "Plant waterer", stage: "done" });
    expect(await itemOf(w, "Pump")).toMatchObject({ quantity: 0, builtInto: "Plant waterer" });
    expect(await toBuy(w)).toEqual([]);
  });

  it("is over once that is taken back, or once the last ones went elsewhere", async () => {
    const w = await workshop();
    await w.ai("save_stock", { items: [{ name: "Pump", count: 1 }] });
    await w.ai("save_project", { name: "Plant waterer", stage: "make", parts: [{ name: "Pump" }] });
    await w.me("save_run", { project: "Plant waterer", process: "assemble", status: "done", outcome: "failed", materials: [{ item: "Pump", amount: 1 }] });
    expect((await itemOf(w, "Pump")).builtInto).toBeNull();
    await w.me("save_run", { run: "R-1", outcome: "good" });
    expect((await itemOf(w, "Pump")).builtInto).toBe("Plant waterer");
    await w.me("save_stock", { items: [{ item: "Pump", add: 1 }] });
    await w.me("save_stock", { items: [{ item: "Pump", use: 1 }] });
    expect((await itemOf(w, "Pump")).builtInto).toBeNull();
    await w.me("undo", {});
    await w.me("save_stock", { items: [{ item: "Pump", use: 1, project: "Plant waterer" }] });
    expect((await itemOf(w, "Pump")).builtInto).toBe("Plant waterer");
  });
});

it("calls nothing low that is on its way already", async () => {
  const w = await workshop();
  await w.ai("save_stock", { items: [{ name: "Nuts", count: 15, lowAt: 20 }, { name: "Glue", level: "out" }, { name: "Braid", level: "low" }, { name: "Fuse", count: 0 }] });
  await w.ai("save_order", { supplier: "Shop", lines: [{ item: "Nuts", quantity: 50 }, { item: "Glue", quantity: 1 }, { item: "Braid", quantity: 1 }] });
  expect(await lowOnTheBench(w)).toEqual(["Fuse"]);
  expect(await toBuy(w)).toEqual([["Fuse", "low"]]);
});

it("tells of what ran low last first", async () => {
  const w = await workshop();
  await w.ai("save_stock", { items: [{ name: "Braid", level: "low" }, { name: "Nuts", count: 15 }, { name: "Alcohol", level: "low" }] });
  w.later(60);
  await w.me("save_stock", { items: [{ item: "Nuts", lowAt: 20 }] });
  expect((await lowOnTheBench(w))[0]).toBe("Nuts");
});

describe("something that was only ever on the shopping list", () => {
  it("is not used up when the wish is taken off", async () => {
    const w = await workshop();
    await w.ai("save_project", { name: "Lamp", stage: "make", parts: [{ name: "Cable gland, PG7" }] });
    await w.me("save_stock", { items: [{ name: "Cable glands PG7", want: 2 }] });
    await w.me("save_stock", { items: [{ item: "I-1", want: null }] });
    expect((await itemOf(w, "I-1")).status).toBe("wanted");
    expect((await w.ai("get_project", { project: "Lamp" })).needs[0]).toMatchObject({ state: "buy", because: "Not in stock" });
    expect(await lowOnTheBench(w)).toEqual([]);
    // What somebody marked as used up was here once.
    await w.me("save_stock", { items: [{ name: "Tape" }, { name: "Glue", level: "out" }] });
    await w.me("save_stock", { items: [{ item: "Tape", level: "out" }] });
    expect((await lowOnTheBench(w)).sort()).toEqual(["Glue", "Tape"]);
  });

  it("goes once its order is cancelled and nobody wants it any more", async () => {
    const w = await workshop();
    await w.me("save_stock", { items: [{ name: "Glue", want: 1 }, { name: "Tape", want: 1 }] });
    await w.me("save_order", { supplier: "Shop", lines: [{ item: "Glue", quantity: 1 }, { item: "Tape", quantity: 1 }] });
    await w.me("save_stock", { items: [{ item: "Glue", want: null }] });
    await w.me("save_order", { order: "O-1", status: "cancelled" });
    expect((await itemOf(w, "Glue")).archivedAt).not.toBeNull();
    expect(await itemOf(w, "Tape")).toMatchObject({ archivedAt: null, status: "wanted" });
    expect(await toBuy(w)).toEqual([["Tape", "wanted"]]);
    await w.me("undo", {});
    expect(await itemOf(w, "Glue")).toMatchObject({ archivedAt: null, status: "on_order" });
  });
});

describe("how many to buy of what is low", () => {
  const suggested = async (w: Workshop) => Object.fromEntries((await w.ai("get_shopping", {})).toBuy.map((line) => [line.name, line.suggested]));

  it("is what was bought last time, or enough for twice the warning, or a kilo or a litre", async () => {
    const w = await workshop();
    await w.ai("save_stock", {
      items: [{ name: "Inserts", count: 2, lowAt: 30 }, { name: "Nuts", count: 15, lowAt: 20 }, { name: "PETG", unit: "g", count: 200, lowAt: 250 }, { name: "Resin", unit: "l", level: "low" }, { name: "Braid", level: "low" }, { name: "Hose", unit: "m", level: "low" }]
    });
    expect(await suggested(w)).toEqual({ Inserts: 58, Nuts: 25, PETG: 1000, Resin: 1, Braid: null, Hose: null });
    // One pack for two projects is still one pack, and what was sent back does not count.
    await w.ai("save_order", { supplier: "Shop", status: "arrived", lines: [{ item: "Inserts", quantity: 60 }, { item: "Inserts", quantity: 40 }, { item: "PETG", quantity: 2, unit: "kg" }] });
    await w.me("save_stock", { items: [{ item: "Inserts", count: 3 }, { item: "PETG", count: 10 }, { item: "Braid", add: 2 }, { item: "Hose", add: 5 }] });
    await w.me("undo", {});
    await w.me("save_stock", { items: [{ item: "Inserts", count: 3 }, { item: "PETG", count: 10 }] });
    expect(await suggested(w)).toEqual({ Inserts: 100, Nuts: 25, PETG: 2000, Resin: 1, Braid: null, Hose: null });
    await w.me("save_stock", { items: [{ item: "Braid", add: 2 }] });
    await w.me("save_stock", { items: [{ item: "Braid", level: "low" }] });
    expect(await suggested(w)).toMatchObject({ Braid: 2 });
  });

  it("comes with what one cost", async () => {
    const w = await workshop();
    await w.ai("save_stock", { items: [{ name: "Nozzle", count: 1, lowAt: 2, unitCost: 17.9 }, { name: "Braid", level: "low" }] });
    await w.ai("save_project", { name: "Printer", stage: "source", parts: [{ name: "Nozzle", quantity: 3 }] });
    expect((await w.ai("get_shopping", {})).toBuy).toMatchObject([{ name: "Nozzle", reason: "project", unitCost: 17.9, currency: "EUR" }, { name: "Braid", reason: "low", unitCost: null, currency: null }]);
  });
});
