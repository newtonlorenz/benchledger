import { describe, expect, it } from "vitest";
import type { Note } from "@benchledger/core/contract";
import { filterNotes, readAmount, withHistory } from "./notes-state.js";

describe("reading a measurement the way it is typed", () => {
  it.each([
    ["42.4 mm", "42.4", "mm"],
    ["42.4mm", "42.4", "mm"],
    ["42.4 ± 0.2 mm", "42.4 ± 0.2", "mm"],
    ["50 x 30 mm", "50 x 30", "mm"],
    ["~ 1.2 kg", "~ 1.2", "kg"],
    ["2,5 V", "2,5", "V"],
    ["9.81 m/s2", "9.81", "m/s2"],
    ["230 °C", "230", "°C"],
    ["12", "12", null],
    ["M3x8 button head", "M3x8 button head", null],
    ["about two fingers", "about two fingers", null],
    ["  ", null, null]
  ])("%j", (typed, value, unit) => expect(readAmount(typed)).toEqual({ value, unit }));

  it("never sends more than the server takes", () => {
    expect(readAmount(`1 ${"m".repeat(300)}`).value).toHaveLength(200);
    expect(readAmount("x".repeat(300)).value).toHaveLength(200);
  });
});

const note = (id: string, extra: Partial<Note> = {}): Note => ({ id, type: "note", title: id, body: null, value: null, unit: null, tags: [], supersededBy: null, ...extra }) as Note;

describe("finding notes", () => {
  const notes = [note("N-1", { type: "fact", title: "Collar", value: "42.4", unit: "mm" }), note("N-2", { type: "fact", title: "Collar", value: "42", supersededBy: "N-1" }), note("N-3", { type: "lesson", title: "Go slower", body: "Bands above 60 mm/s", tags: ["petg"] })];
  const ids = (filter: Partial<Parameters<typeof filterNotes>[1]>): string[] => filterNotes(notes, { type: null, query: "", replaced: false, ...filter }).map((row) => row.id);
  it("leaves replaced notes out until asked", () => {
    expect(ids({})).toEqual(["N-1", "N-3"]);
    expect(ids({ replaced: true })).toEqual(["N-1", "N-2", "N-3"]);
  });
  it("looks in titles, text, values and tags", () => {
    expect(ids({ query: "42.4 mm" })).toEqual(["N-1"]);
    expect(ids({ query: "PETG bands" })).toEqual(["N-3"]);
    expect(ids({ type: "lesson", query: "collar" })).toEqual([]);
  });
});

it("puts every earlier value under the one that took its place", () => {
  const notes = [note("N-1", { supersededBy: "N-4" }), note("N-2"), note("N-3", { supersededBy: "N-1" }), note("N-4"), note("N-5", { supersededBy: "N-9" })];
  expect(withHistory(notes).map((row) => row.id)).toEqual(["N-2", "N-4", "N-1", "N-3", "N-5"]);
});
