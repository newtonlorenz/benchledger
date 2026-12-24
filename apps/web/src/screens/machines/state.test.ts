import { describe, expect, it } from "vitest";
import type { Item, MachineView, Run } from "@benchledger/core/contract";
import { readQuestion } from "./question.js";
import { colourOf, habits, headline, hours, isIdle, lineFor, nextSlot, onSpool, stateOf, workOf } from "./state.js";

const NOW = Date.parse("2026-05-01T12:00:00Z");
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();
const run = (given: Partial<Run>): Run => ({ id: "R-1", title: "Lid", status: "done", outcome: "good", startedAt: null, endedAt: null, createdAt: ago(600), estimateMinutes: null, minutes: null, problems: [], ...given } as Run);
const view = (name: string, runs: Run[] = [], problem: string | null = null): MachineView => ({ item: { id: name, name } as Item, machine: { type: "3d_printer", loaded: [], volume: null, problem }, runs } as unknown as MachineView);

const going = run({ id: "R-2", title: "Shade", status: "running", outcome: null, startedAt: ago(30), estimateMinutes: 60 });
const overdue = run({ id: "R-3", title: "Base", status: "running", outcome: null, startedAt: ago(120), estimateMinutes: 60 });
const plan = run({ id: "R-4", title: "Clip", status: "planned", outcome: null });

describe("what a machine is doing", () => {
  it("tells going, waiting for a result and planned apart", () => {
    const forgotten = run({ id: "R-5", outcome: null, endedAt: ago(60) });
    const longAgo = run({ id: "R-6", outcome: null, endedAt: ago(60 * 24 * 30) });
    const work = workOf(view("A", [going, overdue, plan, forgotten, longAgo, run({})]), NOW);
    expect([work.running, work.waiting, work.planned].map((runs) => runs.map((row) => row.id))).toEqual([["R-2"], ["R-3", "R-5"], ["R-4"]]);
  });

  it.each([
    ["Free.", view("A")],
    ["Free. Clip is next.", view("A", [plan])],
    ["It needs repair.", view("A", [], "Clogged")],
    ["Nobody said how Base came out.", view("A", [overdue])],
    ["Nobody said how 2 things came out.", view("A", [overdue, { ...overdue, id: "R-9" }])],
    ["Busy with Shade.", view("A", [{ ...going, estimateMinutes: null, minutes: null }])]
  ])("says %j", (said, machine) => expect(lineFor(machine, NOW)).toBe(said));

  it("sums up all of them", () => {
    expect(lineFor(view("A", [going]), NOW)).toMatch(/^Busy with Shade until around \d\d:\d\d\.$/u);
    expect(headline([view("A1", [going]), view("Mill", [], "Worn"), view("Iron")], NOW)).toMatch(/^A1 is busy until around \d\d:\d\d\. Mill needs repair\. Iron is free\.$/u);
    expect(headline([view("A1", [going]), view("A2", [{ ...going, estimateMinutes: 90 }]), view("B"), view("C")], NOW)).toMatch(/^2 machines are busy\. A1 is done first, around \d\d:\d\d\. 2 are free\.$/u);
    expect(headline([view("A1", [{ ...going, estimateMinutes: null, minutes: null }]), view("X", [], "Worn"), view("Y", [], "Worn")], NOW)).toBe("A1 is busy. 2 machines need repair.");
    expect(headline([view("A"), view("B")], NOW)).toBe("All of them are free.");
    expect(headline([view("A")], NOW)).toBe("A is free.");
  });
});

it("offers to start something only on a machine that has nothing to do", () => {
  expect([view("A"), view("A", [plan]), view("A", [overdue]), view("A", [], "Clogged")].map(isIdle)).toEqual([true, false, false, false]);
  expect([view("A"), view("A", [going]), view("A", [], "Clogged")].map((one) => stateOf(one, NOW))).toEqual(["Free", "Busy", "Needs repair"]);
});

it("names the next slot after the last one", () => {
  expect(nextSlot([], "3d_printer")).toBe("Spool");
  expect(nextSlot(["AMS 1", "AMS 2"], "3d_printer")).toBe("AMS 3");
  expect(nextSlot(["Slot 3", "Slot 2"], "other")).toBe("Slot 4");
  expect(nextSlot(["Spool"], "3d_printer")).toBe("Spool 2");
});

it("finds a colour that is written down, then one the name says, and otherwise none", () => {
  expect(colourOf({ name: "PETG orange", specs: { color: "#112233FF" } })).toBe("#112233");
  expect(colourOf({ name: "PLA matte Black", specs: {} })).toBe("#1d1f20");
  expect(colourOf({ name: "Solder wire", specs: {} })).toBeNull();
  expect([onSpool({ unit: "g" }), onSpool({ unit: "sheet" }), onSpool(undefined)]).toEqual([true, false, true]);
});

it("names only problems that come back", () => {
  expect(habits([run({ problems: ["warping", "stringing"] }), run({ problems: ["warping"] })])).toEqual([{ problem: "warping", count: 2 }]);
  expect([hours(90), hours(960)]).toEqual(["1 h 30 min", "16 h"]);
});

describe("a question in words", () => {
  const machines = [view("Printer A1"), view("Printer Mini"), view("Desktop CNC 3018")];

  it.each([
    ["PETG on the A1", "petg", "Printer A1"],
    ["what settings worked for petg", "petg", null],
    ["birch on the CNC", "birch", "Desktop CNC 3018"],
    // Two machines are printers, so this names neither.
    ["printer with TPU", "printer tpu", null],
    ["tight fits on printer mini", "tight fits", "Printer Mini"]
  ])("reads %j", (text, words, machineId) => expect(readQuestion(text, machines)).toEqual({ words, machineId }));
});
