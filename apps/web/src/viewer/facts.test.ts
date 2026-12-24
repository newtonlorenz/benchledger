import { describe, expect, it } from "vitest";
import type { BenchFile, FileMeta } from "@benchledger/core/contract";
import { readTable } from "./csv.js";
import { canBeCover, factsOf, isObject, mm, wayToShow } from "./facts.js";
import { aFile } from "./testing/shapes.js";

const said = (change: Partial<BenchFile>): string => factsOf(aFile(change)).replaceAll("\u00a0", " ");
const plate = { index: 1, name: null, minutes: 60, grams: 12, objects: [], filaments: [{ type: "PETG", color: "#fff", grams: 12, meters: 4 }] };
const slice = (change: Partial<NonNullable<FileMeta["slice"]>> = {}): FileMeta => ({ slice: { slicer: null, printer: null, nozzle: null, layerHeight: null, plateType: null, material: null, supports: null, totalMinutes: 72, totalGrams: 26.5, totalMeters: null, plates: [plate as never], settings: {}, ...change } });

describe("a file in a few words", () => {
  it.each<[string, Partial<BenchFile>]>([
    ["92 × 58 × 26.5 mm, 7 parts", { meta: { model: { format: "stl", parts: 7, triangles: 10, size: { x: 92, y: 58, z: 26.46 } } } }],
    ["40 × 30 mm, 2 components", { meta: { board: { size: { x: 40, y: 30 }, thicknessMm: 1.6, footprints: 3, holes: 1, components: ["R1", "U2", "H1", "FID2"].map((reference) => ({ reference, value: null, side: "top" })) } } }],
    ["1 h 12 min, 26.5 g PETG", { meta: slice() }],
    ["1 h 12 min, PETG and PLA, 2 plates", { meta: slice({ totalGrams: null, plates: [plate, { ...plate, index: 2, filaments: [{ ...plate.filaments[0], type: "PLA" }] }] as never }) }],
    ["800 × 600 pixels", { meta: { image: { width: 800, height: 600 } } }],
    ["1 line", { meta: { text: { lines: 1 } } }],
    ["9,000 lines", { meta: { text: { lines: 9000 } } }],
    ["Reading the file", { analysis: "pending" }],
    ["Could not be read", { analysis: "failed" }],
    ["2 kB", { size: 2048, analysis: "none" }]
  ])("%s", (words, change) => expect(said(change)).toBe(words));

  it("keeps two decimals where they decide whether something fits", () => expect([mm(42.346), mm(3)]).toEqual(["42.35 mm", "3 mm"]));
});

describe("how to show it", () => {
  it.each<[string, Partial<BenchFile>]>([
    ["job", { kind: "gcode", meta: slice() }], ["shape", { viewable: true }], ["picture", { kind: "image", mediaType: "image/heic" }],
    ["drawing", { kind: "document", mediaType: "image/svg+xml" }], ["paper", { kind: "document", mediaType: "application/pdf" }],
    ["text", { name: "notes", kind: "other", mediaType: "text/plain" }], ["text", { name: "firmware.ino", kind: "code", mediaType: "application/octet-stream" }],
    ["none", { name: "bracket.step", meta: { text: { lines: 90_000 } } }], ["none", { name: "firmware.bin", kind: "firmware" as never, mediaType: "application/octet-stream" }]
  ])("as a %s", (way, change) => expect(wayToShow(aFile(change))).toBe(way));

  it("puts things on mats and papers in rows, also while they are still being read", () => {
    expect(isObject(aFile({ analysis: "pending" }))).toBe(true);
    expect(isObject(aFile({ analysis: "pending", kind: "code" }))).toBe(false);
    expect(isObject(aFile({ analysis: "failed" }))).toBe(false);
    expect([canBeCover(aFile({ hasThumb: true })), canBeCover(aFile()), canBeCover(aFile({ hasThumb: true, kind: "code" }))]).toEqual([true, false, false]);
  });
});

describe("reading a table", () => {
  it("copes with quotes, line breaks inside a cell and either kind of line ending", () => expect(readTable('Ref,Value,Note\r\nR1,"4,7k","He said ""hot"""\r\nC1,100n,"two\nlines"')).toEqual([["Ref", "Value", "Note"], ["R1", "4,7k", 'He said "hot"'], ["C1", "100n", "two\nlines"]]));
  it("finds out what separates the cells, and skips empty lines", () => {
    expect(readTable("a;b\n\n1,5;2\n;\n")).toEqual([["a", "b"], ["1,5", "2"]]);
    expect(readTable("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });
});
