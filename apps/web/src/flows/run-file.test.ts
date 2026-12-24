import { describe, expect, it } from "vitest";
import type { BenchFile, Item, MachineInfo, RunProcess } from "@benchledger/core/contract";
import { linesOf, materialsFrom, sayFile, settingsFrom, toMaterials } from "./run-file.js";

type Slice = NonNullable<BenchFile["meta"]["slice"]>;
const slice = (given: Partial<Slice>): Slice => ({ printer: "Demo A1", nozzle: "0.4", layerHeight: 0.2, material: "PETG", totalGrams: 40, totalMinutes: 66, plateType: "Textured PEI", supports: false, settings: { nozzle_c: 245 }, plates: [], ...given } as Slice);
const plate = (...filaments: { type: string | null; color: string | null; grams: number | null }[]) => ({ filaments }) as Slice["plates"][number];
const item = (id: string, name: string): Item => ({ id, name, specs: {} } as Item);
const items = [item("I-1", "PETG white"), item("I-2", "PETG orange"), item("I-3", "PLA black")];
const machine = { loaded: [{ slot: "1", itemId: "I-1", label: "PETG white", color: "#f1f3f2" }, { slot: "2", itemId: "I-2", label: "PETG orange", color: "#ef7a1f" }, { slot: "3", itemId: "I-3", label: "PLA black", color: null }] } as MachineInfo;

describe("reading a sliced file", () => {
  it("turns what the slicer wrote into settings", () => {
    expect(settingsFrom(slice({}))).toEqual({ nozzle_c: 245, nozzle: "0.4", layer_height_mm: 0.2, plate: "Textured PEI", supports: "no", sliced_for: "Demo A1" });
  });

  it("points at the loaded spool of that kind and colour, and adds the plates up", () => {
    const both = slice({ plates: [plate({ type: "PETG", color: "#EF7A1FFF", grams: 20.04 }), plate({ type: "PETG", color: "#ef7a1f", grams: 11 }, { type: "PLA", color: null, grams: 3 }, { type: "TPU", color: null, grams: 0 })] });
    expect(materialsFrom(both, machine, items)).toMatchObject([{ itemId: "I-2", name: "PETG orange", amount: "31" }, { itemId: "I-3", name: "PLA black", amount: "3" }]);
  });

  it("does not guess between two spools that both fit", () => {
    expect(materialsFrom(slice({}), machine, items)).toEqual([{ itemId: null, name: "PETG", amount: "40", unit: "g", other: true }]);
  });

  it("prefers the spool the parts list asks for, then the only one there is", () => {
    expect(materialsFrom(slice({}), machine, items, ["I-2"])).toMatchObject([{ itemId: "I-2" }]);
    expect(materialsFrom(slice({ material: "PLA" }), null, items)).toMatchObject([{ itemId: "I-3" }]);
  });

  it("says what the file knows, or why it knows nothing", () => {
    const file = (analysis: BenchFile["analysis"], meta: BenchFile["meta"], process: RunProcess = "print") => sayFile({ analysis, meta }, process);
    expect(file("ready", { slice: slice({}) } as BenchFile["meta"])).toBe("1 h 6 min, 40\u00a0g, 0.2 mm layers, sliced for Demo A1");
    expect(file("pending", {} as BenchFile["meta"])).toContain("Reading the file");
    expect(file("ready", { model: {} } as BenchFile["meta"])).toContain("not a sliced plate");
    expect(file("ready", {} as BenchFile["meta"])).toBeNull();
    // Who mills has nothing to do with sliced plates.
    expect([file("ready", { model: {} } as BenchFile["meta"], "mill"), file("ready", {} as BenchFile["meta"], "laser"), file("ready", {} as BenchFile["meta"], "flash")]).toEqual(["This file does not hold the time or the settings.", "This file does not hold the time or the settings.", null]);
    expect(file("ready", { slice: slice({ printer: null, layerHeight: null, totalGrams: null, totalMinutes: null }) } as BenchFile["meta"])).toBe("1 setting read from the file.");
  });
});

it("saves only lines that say something, and an unknown amount as unknown", () => {
  expect(toMaterials([{ itemId: "I-1", name: "PETG", amount: "1,000", unit: "g" }, { itemId: "I-1", name: "PETG", amount: "30 g", unit: "g" }, { itemId: "I-1", name: "PETG", amount: "0.03 kg", unit: "g" }]).map((line) => line.amount)).toEqual([1000, 30, 30]);
  const lines = [...linesOf([{ itemId: "I-1", name: "PETG white", amount: null, unit: "g" }]), { itemId: null, name: " Brass wire ", amount: "1,5", unit: "m", other: true }, { itemId: null, name: "", amount: "3", unit: "g" }, { itemId: "I-3", name: "PLA black", amount: "lots", unit: "g" }];
  expect(toMaterials(lines)).toEqual([
    { item: "I-1", name: "PETG white", amount: null, unit: "g" },
    { item: null, name: "Brass wire", amount: 1.5, unit: "m" },
    { item: "I-3", name: "PLA black", amount: null, unit: "g" }
  ]);
});
