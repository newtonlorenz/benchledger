import { describe, expect, it } from "vitest";
import type { BenchFile, Item, MachineType, MachineView, Need, Run } from "@benchledger/core/contract";
import { asBefore, fileToMake, machineFor, materialFor, sameFile, titleFor, workFor } from "./run-guess.js";

type Known = Parameters<typeof fileToMake>[0];
const file = (id: string, name: string, kind: BenchFile["kind"], given: Partial<BenchFile> = {}): BenchFile => ({ id, name, kind, versionId: "V-2", replacedBy: null, meta: {}, ...given } as BenchFile);
const run = (given: Partial<Run>): Run => ({ id: "R-1", status: "done", outcome: "good", versionId: "V-2", fileId: null, machineId: null, materials: [], startedAt: null, endedAt: "2026-05-01T10:00:00Z", createdAt: "2026-05-01T09:00:00Z", estimateMinutes: null, minutes: null, ...given } as Run);
const project = (given: Partial<Known>): Known => ({ name: "Planter", currentVersion: { id: "V-2" }, files: [], runs: [], needs: [], ...given } as Known);
const machine = (id: string, type: MachineType, given: { problem?: string; runs?: Run[]; loaded?: string[] } = {}): MachineView =>
  ({ item: { id, name: id } as Item, machine: { type, problem: given.problem ?? null, loaded: (given.loaded ?? []).map((itemId) => ({ slot: itemId, itemId })) }, runs: given.runs ?? [] } as unknown as MachineView);

describe("the file to make", () => {
  const files = [file("F-1", "lid.stl", "model"), file("F-2", "base.gcode.3mf", "slice"), file("F-3", "old.gcode.3mf", "slice", { versionId: "V-1" }), file("F-4", "all.glb", "model"), file("F-5", "plan.pdf", "document")];

  it("is the sliced one of this version, before its models", () => {
    expect(fileToMake(project({ files }))?.id).toBe("F-2");
  });

  it("is the next one that was not made yet, whatever it was made from", () => {
    expect(fileToMake(project({ files, runs: [run({ fileId: "F-2" })] }))?.id).toBe("F-1");
    expect(fileToMake(project({ files, runs: [run({ fileId: "F-2", outcome: "failed" })] }))?.id).toBe("F-2");
    expect(fileToMake(project({ files: [file("F-6", "base.stl", "model"), ...files], runs: [run({ fileId: "F-2" })] }))?.id).toBe("F-1");
  });

  it("is nothing when there is only something to look at", () => {
    expect(fileToMake(project({ files: files.slice(3) }))).toBeNull();
  });
});

describe("the machine", () => {
  const a1 = machine("A1", "3d_printer", { runs: [run({ machineId: "A1", endedAt: "2026-05-01T10:00:00Z" })] });
  const mini = machine("Mini", "3d_printer", { runs: [run({ machineId: "Mini", endedAt: "2026-05-03T10:00:00Z" })] });
  const mill = machine("Mill", "cnc");
  const sliced = (printer: string | null) => file("F-1", "lid.gcode.3mf", "slice", { meta: { slice: { printer } } as BenchFile["meta"] });

  it("is the one the file was sliced for, else the last one used for this project, else the last one used", () => {
    expect(machineFor([a1, mini, mill], sliced("Demo A1 0.4 nozzle"), [])?.item.id).toBe("A1");
    expect(machineFor([a1, mini, mill], sliced(null), [run({ machineId: "A1" })])?.item.id).toBe("A1");
    expect(machineFor([a1, mini, mill], sliced(null), [])?.item.id).toBe("Mini");
  });

  it("is never one that cannot do it, and one with a problem only when there is no other", () => {
    expect(machineFor([mill, a1], sliced(null), [run({ machineId: "Mill" })])?.item.id).toBe("A1");
    expect(machineFor([a1, machine("Mini", "3d_printer", { problem: "Clogged", runs: mini.runs })], null, [])?.item.id).toBe("A1");
    expect(machineFor([mill], sliced(null), [])).toBeNull();
  });
});

describe("the material", () => {
  const petg = { id: "I-1", name: "PETG", kind: "material", unit: "g" } as Item;
  const need = (given: Partial<Need>): Need => ({ name: "PETG", quantity: 200, unit: "g", item: petg, use: null, reusable: false, ...given } as Need);

  const one = [file("F-1", "hook.stl", "model"), file("F-2", "hook.step", "model"), file("F-3", "hook.glb", "model")];

  it("is what the parts list asks for, less what this version has used, when there is one model", () => {
    const used = run({ materials: [{ itemId: "I-1", name: "PETG", amount: 60, unit: "g" }] });
    expect(materialFor(project({ files: one, needs: [need({})] }), null, [])).toMatchObject([{ itemId: "I-1", amount: "200" }]);
    expect(materialFor(project({ files: one, needs: [need({})], runs: [used] }), null, [])).toMatchObject([{ itemId: "I-1", amount: "140" }]);
    // What failed went into the bin, so the next try takes as much again.
    expect(materialFor(project({ files: one, needs: [need({})], runs: [{ ...used, outcome: "failed" }] }), null, [])).toMatchObject([{ amount: "200" }]);
  });

  it("counts what was used in grams when the list is in kilos, and keeps the grams", () => {
    const used = run({ materials: [{ itemId: "I-1", name: "PETG", amount: 60, unit: "g" }] });
    const inKilos = need({ quantity: 0.25, unit: "kg" });
    expect(materialFor(project({ files: one, needs: [inKilos] }), null, [])).toMatchObject([{ amount: "0.25", unit: "kg" }]);
    expect(materialFor(project({ files: one, needs: [inKilos], runs: [used] }), null, [])).toMatchObject([{ amount: "0.19", unit: "kg" }]);
  });

  it("has no amount when the list is for more than this, and is the spool that is loaded", () => {
    const pla = need({ name: "PLA", item: { ...petg, id: "I-2", name: "PLA" } });
    const files = [...one, file("F-4", "bracket.stl", "model")];
    expect(materialFor(project({ files, needs: [need({})] }), null, [])).toMatchObject([{ itemId: "I-1", amount: "" }]);
    expect(materialFor(project({ needs: [need({})] }), null, [])).toMatchObject([{ itemId: "I-1", amount: "" }]);
    expect(materialFor(project({ files, needs: [need({}), pla] }), machine("A1", "3d_printer", { loaded: ["I-2"] }), [])).toMatchObject([{ itemId: "I-2", amount: "" }]);
  });

  it("has no amount when the line says what each of many pieces takes", () => {
    expect(materialFor(project({ files: one, needs: [need({ name: "Chain links", quantity: 180, note: "12\u00a0pcs, 15\u00a0g each" })] }), null, [])).toMatchObject([{ itemId: "I-1", amount: "", unit: "g" }]);
  });

  it("is only what goes into a printer", () => {
    const other = (name: string, unit: string): Need => need({ name, unit, item: { ...petg, id: "I-3", name, unit } });
    expect(materialFor(project({ files: one, needs: [other("Silicone hose", "m"), other("Solder wire", "g"), other("Hardwax oil", "ml"), other("Grey resin", "ml")] }), null, [])).toMatchObject([{ name: "Grey resin", amount: "200" }]);
    expect(materialFor(project({ files: one, needs: [other("Silicone hose", "m")] }), null, [])).toEqual([]);
  });

  it("is else the one spool that is loaded, and never a guess between two", () => {
    const pla = { ...petg, id: "I-2", name: "PLA" };
    expect(materialFor(undefined, machine("A1", "3d_printer", { loaded: ["I-1"] }), [petg, pla])).toMatchObject([{ itemId: "I-1", amount: "" }]);
    expect(materialFor(undefined, machine("A1", "3d_printer", { loaded: ["I-1", "I-2"] }), [petg, pla])).toEqual([]);
  });
});

it("takes over what the last one took, but not the time of one that failed", () => {
  const before = run({ fileId: "F-1", minutes: 66, estimateMinutes: 60, materials: [{ itemId: "I-1", name: "PETG", amount: 31, unit: "g" }] });
  expect(sameFile(file("F-1", "lid.stl", "model"), [before])?.id).toBe("R-1");
  expect(asBefore(before)).toMatchObject({ minutes: 66, lines: [{ itemId: "I-1", amount: "31" }] });
  expect(asBefore({ ...before, outcome: "failed", minutes: 5 }).minutes).toBe(60);
});

it("names it after the file and the version", () => {
  expect(titleFor(file("F-1", "clamp-and-shoe.gcode.3mf", "slice"), undefined, "v2")).toBe("Clamp and shoe v2");
  expect(titleFor(file("F-1", "lid_v2.stl", "model"), undefined, "v2")).toBe("Lid v2");
  expect(titleFor(null, { name: "Planter" }, "v1")).toBe("Planter v1");
  expect(titleFor(null, undefined, null)).toBe("");
  expect([workFor(file("F-1", "a.stl", "model")), workFor(file("F-1", "a.bin", "firmware")), workFor(null)]).toEqual(["print", "flash", "other"]);
});
