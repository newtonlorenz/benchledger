import { describe, expect, it } from "vitest";
import type { Run } from "@benchledger/core/contract";
import { doneAround, readMinutes, readValue, saidAfter, sayProblem, writeDown } from "./run-words.js";

const NOW = Date.parse("2026-05-01T12:00:00Z");
const run = (given: Partial<Run>): Run => ({ id: "R-1", title: "Lid", projectId: "P-1", versionId: "V-1", process: "print", machineId: "I-1", fileId: null, status: "done", outcome: null, copies: 1, settings: { nozzle_c: 245 }, materials: [{ itemId: "I-4", name: "PETG orange", amount: 31, unit: "g" }], stockTaken: false, startedAt: null, endedAt: null, estimateMinutes: null, minutes: null, ...given } as Run);

it.each([
  ["1 h 30 min", 90], ["1 h 30", 90], ["1:30", 90], ["1.5 h", 90], ["1,5 h", 90], ["90", 90], ["45 min", 45], ["2 days", 2880], ["1 day 2 hours", 1560], ["1,200", 1200], ["12.5", 12.5], ["", null], ["soon", null], ["1:75", null], ["-5", null]
])("reads %j as %s minutes", (text, minutes) => expect(readMinutes(text)).toBe(minutes));

it("keeps numbers as numbers, so they can be compared", () => {
  expect([readValue(" 245 "), readValue("0,2"), readValue("40 %"), readValue("PEI")]).toEqual([245, 0.2, "40 %", "PEI"]);
  expect(["12,000", "1 200", "-5", "0.125"].map(readValue)).toEqual([12_000, 1200, -5, 0.125]);
  // Names that only look like numbers.
  expect(["1/4", "0402", "1.2.3", "12345678901234567"].map(readValue)).toEqual(["1/4", "0402", "1.2.3", "12345678901234567"]);
});

it("says the day only when it is another one", () => {
  expect(doneAround(NOW + 60_000, NOW)).toMatch(/^\d\d:\d\d$/u);
  expect(doneAround(NOW + 86_400_000, NOW)).toMatch(/^tomorrow \d\d:\d\d$/u);
});

describe("what is said afterwards", () => {
  it("passes on what the workshop did, and leaves out advice for assistants", () => {
    expect(saidAfter({ run: run({ outcome: "good" }), notes: ["PETG orange: 31 g used, 369 g left."] })).toBe("Lid came out good. PETG orange: 31 g used, 369 g left.");
    expect(saidAfter({ run: run({ outcome: "failed" }), notes: ['"PETG" is not linked to stock, so nothing was taken for it. If it is PETG orange (I-4), send item: "I-4".'] })).toBe('Lid failed. "PETG" is not linked to stock, so nothing was taken for it.');
  });

  it("says one thing after starting, because the form said the rest and the page shows the stage", () => {
    const notes = ["Printer A1 still has Clamp (R-18) on it. Finish that one if it is done.", "Lamp moved to the make stage."];
    expect(saidAfter({ run: run({ status: "running", machineName: "Printer A1" }), notes })).toBe("Lid is printing on Printer A1.");
  });

  it("names what goes wrong in plain words, and keeps the word that is stored", () => {
    expect(["layer shift", "under-extrusion", "Too thin"].map(sayProblem)).toEqual(["layers slipped", "gaps or thin lines", "Too thin"]);
  });

  it("says where it stands when nobody judged it yet", () => {
    expect(saidAfter({ run: run({ status: "running", machineName: "Printer A1" }), notes: [] })).toBe("Lid is printing on Printer A1.");
    expect(saidAfter({ run: run({ status: "running", process: "solder", machineName: null }), notes: [] })).toBe("Lid is being soldered.");
    expect(saidAfter({ run: run({ status: "planned" }), notes: [] })).toBe("Lid is kept for later.");
  });
});

it("says what the form does, which is not to start anything", () => {
  expect([writeDown("print"), writeDown("mill"), writeDown("assemble")]).toEqual(["Write down a print", "Write down a milling job", "Write down an assembly"]);
});
