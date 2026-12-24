import { describe, expect, it } from "vitest";
import type { Run } from "@benchledger/core/contract";
import { changesBetween, newestFirst, previousTry, settingsOf, settingsText } from "./run-settings.js";

const run = (given: Partial<Run>): Run => ({
  id: "R-1", projectId: "P-1", process: "print", status: "done", outcome: "good", title: "Shade", settings: {}, materials: [], problems: [], note: null, recipe: null,
  machineName: "Printer A1", fileId: null, startedAt: null, endedAt: "2026-05-01T10:00:00Z", createdAt: "2026-05-01T09:00:00Z", estimateMinutes: null, minutes: null, ...given
} as Run);
const petg = [{ itemId: "I-4", name: "PETG orange", amount: 12, unit: "g" }];

describe("saying settings", () => {
  it("puts what a maker turns first", () => {
    expect(settingsOf({ profile: "Fine", fan: "40 %", infill: 15, nozzle_c: 245 }).map((row) => row.label)).toEqual(["Nozzle", "Infill", "Fan", "Profile"]);
  });

  it("leaves out a setting somebody cleared", () => {
    expect(settingsOf({ nozzle_c: "", bed_c: 70 }).map((row) => row.key)).toEqual(["bed_c"]);
  });

  it("writes everything the next person needs as plain text", () => {
    const text = settingsText(run({ id: "R-5", title: "Collar", recipe: "PETG tight fits", materials: petg, settings: { nozzle_c: 245 }, problems: ["stringing"], note: "Seats without force." }));
    expect(text).toBe("PETG tight fits (from Collar, R-5)\nMachine: Printer A1\nMaterial: PETG orange\nNozzle: 245 °C\nResult: good, stringing\nNote: Seats without force.");
  });
});

describe("what changed since the last try", () => {
  const first = run({ id: "R-1", title: "Shade v1", settings: { nozzle_c: 235, layer_height: 0.2, bed_c: 70 }, materials: petg });
  const second = run({ id: "R-2", title: "Shade v2", endedAt: "2026-05-02T10:00:00Z", settings: { nozzle_c: 245, layer_height_mm: 0.2, fan: 40, profile: "Fine" }, materials: petg });
  const lid = run({ id: "R-3", title: "Case lid", endedAt: "2026-05-02T09:00:00Z", settings: { nozzle_c: 220 } });

  it("names only what is known on both sides, with the unit once", () => {
    expect(changesBetween(first, second)).toEqual([{ label: "Nozzle", from: "235", to: "245 °C" }]);
    expect(changesBetween(first, run({ ...second, machineName: "Printer B", materials: [{ ...petg[0]!, name: "PLA black" }] })).map((change) => change.label)).toEqual(["Machine", "Material", "Nozzle"]);
  });

  it("compares with the same part, not simply with the run before", () => {
    expect(previousTry(second, [first, second, lid])?.id).toBe("R-1");
    expect(previousTry(lid, [first, second, lid])).toBeNull();
    expect(previousTry(run({ settings: {} }), [first])).toBeNull();
  });

  it("knows two runs of one file are the same part, whatever they are called", () => {
    const same = run({ id: "R-4", title: "Something else", fileId: "F-1", endedAt: "2026-05-03T10:00:00Z", settings: { nozzle_c: 250 } });
    expect(previousTry(same, [run({ ...first, fileId: "F-1" }), second])?.id).toBe("R-1");
  });
});

it("puts plans first, then the newest", () => {
  const runs = [run({ id: "old" }), run({ id: "plan", status: "planned", endedAt: null }), run({ id: "new", endedAt: "2026-05-04T10:00:00Z" }), run({ id: "later plan", status: "planned", endedAt: null, createdAt: "2026-05-09T09:00:00Z" })];
  expect(runs.sort(newestFirst).map((row) => row.id)).toEqual(["later plan", "plan", "new", "old"]);
});

