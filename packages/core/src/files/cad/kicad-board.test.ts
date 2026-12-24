import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { BenchError } from "../../contract/errors.js";
import { boundsOf } from "../../contract/mesh.js";
import type { MeshPart } from "../../contract/mesh.js";
import { loadBoard } from "../geometry.js";

const fixture = await readFile(new URL("./testing/synthetic-board.kicad_pcb", import.meta.url), "utf8");
const load = (source: string): ReturnType<typeof loadBoard> => loadBoard(new TextEncoder().encode(source));
const board = (body: string): string => `(kicad_pcb (version 20240108) (general (thickness 1.6)) ${body})`;
const rectangle = '(gr_rect (start 0 0) (end 40 30) (layer "Edge.Cuts"))';
const byId = (parts: readonly MeshPart[], id: string): MeshPart => parts.find((part) => part.id === id)!;

type Flat = [x: number, y: number];

/** Triangles lying flat at the top of a part, seen from above. */
function topFaces({ positions, indices }: MeshPart): Flat[][] {
  const top = Math.max(...positions.filter((_, at) => at % 3 === 2));
  const faces: Flat[][] = [];
  for (let at = 0; at < indices.length; at += 3) {
    const corners = [...indices.subarray(at, at + 3)].map((index) => positions.subarray(index * 3, index * 3 + 3));
    if (corners.every((corner) => Math.abs(corner[2]! - top) < 1e-5)) faces.push(corners.map((corner): Flat => [corner[0]!, corner[1]!]));
  }
  return faces;
}

function covers(part: MeshPart, [x, y]: Flat): boolean {
  return topFaces(part).some((face) => {
    const sides = face.map(([ax, ay], index) => {
      const [bx, by] = face[(index + 1) % 3]!;
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    return sides.every((side) => side >= 0) || sides.every((side) => side <= 0);
  });
}

describe("KiCad boards", () => {
  it("reads size, thickness, holes and components", async () => {
    const { board: meta, warnings } = await load(fixture);
    expect(meta).toEqual({
      size: { x: 36, y: 24 },
      thicknessMm: 1.6,
      footprints: 2,
      holes: 5,
      components: [{ reference: "J1", value: "Power", side: "bottom" }, { reference: "R1", value: "1k", side: "top" }],
      warnings
    });
    expect(warnings.join(" ")).toMatch(/not a design check/u);
    expect(warnings.join(" ")).not.toContain("SYNTHETIC_MODELS");
  });

  it("draws the board at real size with the front facing up, and pads where KiCad has them", async () => {
    const { parts } = await load(fixture);
    const base = byId(parts, "pcb-board");
    expect(base).toMatchObject({ color: "#1f6b4f", pcb: { kind: "board", side: "both" } });
    expect(boundsOf([base])).toEqual({ min: [0, -24, 0], max: [36, 0, expect.closeTo(1.6)] });
    expect(boundsOf([byId(parts, "pcb-copper-bottom")]).max[2]).toBeLessThan(0);
    const pads = byId(parts, "pcb-pads-1-top");
    expect(pads).toMatchObject({ name: "J1 front pads", color: "#c9973f", pcb: { kind: "copper", side: "top", reference: "J1", value: "Power", footprint: "Synthetic:Connector" } });
    // The footprint is turned by 90 degrees, and KiCad writes pad angles that already include it.
    const { min, max } = boundsOf([pads]);
    expect([min[0], max[0]]).toEqual([expect.closeTo(25.4), expect.closeTo(32.2)]);
    expect(byId(parts, "pcb-footprint-0")).toMatchObject({ name: "R1 outline", color: "#e8e6da", pcb: { kind: "footprint", side: "top" } });
  });

  it("leaves every drilled hole open, in the board and in the copper", async () => {
    const { parts } = await load(fixture);
    for (const part of parts.filter(({ pcb }) => pcb?.kind !== "footprint")) {
      for (const hole of [[9, -9], [17, -9], [20, -20]] as Flat[]) expect(covers(part, hole), `${part.name} covers a hole`).toBe(false);
    }
    expect(covers(byId(parts, "pcb-board"), [30, -5])).toBe(true);
  });

  it("makes closed solids that face out", async () => {
    const { parts } = await load(fixture);
    for (const { name, positions, indices } of parts) {
      let volume = 0;
      const edges = new Map<string, number>();
      for (let at = 0; at < indices.length; at += 3) {
        const face = [...indices.subarray(at, at + 3)];
        const [a, b, c] = face.map((index) => positions.subarray(index * 3, index * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
        volume += a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!);
        face.forEach((from, corner) => {
          const to = face[(corner + 1) % 3]!;
          const key = from < to ? `${from} ${to}` : `${to} ${from}`;
          edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
        });
      }
      expect(volume, name).toBeGreaterThan(0);
      expect([...edges.values()].every((balance) => balance === 0), `${name} is open`).toBe(true);
    }
  });

  it("follows outlines drawn in any order, with arcs, circles, cutouts and tiny gaps", async () => {
    const outline = '(gr_line (start 0 0) (end 20 0) (layer "Edge.Cuts")) (gr_arc (start 20 0) (mid 30 10) (end 20 20) (layer "Edge.Cuts")) (gr_line (start 0.002 20) (end 20 20) (layer "Edge.Cuts")) (gr_line (start 0 0) (end 0 20) (layer "Edge.Cuts")) (gr_circle (center 10 10) (end 12 10) (layer "Edge.Cuts"))';
    const { parts, board: meta } = await load(board(outline));
    expect(meta.size).toEqual({ x: 30, y: 20 });
    expect(covers(parts[0]!, [10, -10])).toBe(false);
    expect(covers(parts[0]!, [28, -10])).toBe(true);
  });

  it("cuts copper off at the edge of the board", async () => {
    const { parts } = await load(board(`${rectangle}(segment (start 30 15) (end 60 15) (width 2) (layer "F.Cu"))(segment (start 50 5) (end 60 5) (width 2) (layer "F.Cu"))`));
    expect(boundsOf([byId(parts, "pcb-copper-top")]).max[0]).toBeCloseTo(40);
  });

  it("says what it leaves out instead of guessing", async () => {
    const extra = '(gr_text "synthetic" (at 5 5) (layer "F.Cu")) (zone (layer "F.Cu")) (segment (start 2 2) (end 3 3) (width 0.3) (layer "In1.Cu")) (via blind (at 25 5) (size 1) (drill 0.4)) (footprint "Synthetic:Unknown" (layer "F.Cu") (at 22 5) (pad "1" smd custom (at 0 0) (size 2 2) (layers "F.Cu"))) (via (at 20 20)';
    const { warnings, parts } = await load(fixture.replace("(via (at 20 20)", extra));
    for (const omission of [/copper zones/u, /inner layers/u, /custom, trapezoid/u, /no outline/u, /Blind and micro/u, /text on copper/u]) expect(warnings.join("\n")).toMatch(omission);
    expect(warnings.join("")).not.toContain("\u2014");
    expect(parts.some((part) => part.id.startsWith("pcb-pads-2"))).toBe(false);
  });

  it("shares parts between footprints on a crowded board, and stays within the part limit", async () => {
    const footprint = (index: number): string => `(footprint "S:R" (layer "F.Cu") (at ${1 + (index % 50) * 2} ${1 + Math.floor(index / 50) * 2}) (property "Reference" "R${index + 1}") (fp_line (start -0.5 0) (end 0.5 0) (stroke (width 0.1)) (layer "F.Fab")) (pad "1" smd rect (at 0 0) (size 0.8 0.8) (layers "F.Cu")))`;
    const crowded = (count: number): string => board(`(gr_rect (start -5 -5) (end 120 60) (layer "Edge.Cuts")) ${Array.from({ length: count }, (_, index) => footprint(index)).join("")}`);
    const some = await load(crowded(400));
    expect(some.parts).toHaveLength(402);
    const lots = await load(crowded(1_100));
    expect(lots.parts.map((part) => part.id)).toEqual(["pcb-board", "pcb-footprints-top", "pcb-copper-top"]);
    expect(lots.board.components).toHaveLength(1_100);
    expect(lots.board.components[9]!.reference).toBe("R10");
  });

  it.each<[string, string, RegExp]>([
    ["an outline that crosses itself", board('(gr_poly (pts (xy 0 0) (xy 20 20) (xy 0 15) (xy 20 0)) (layer "Edge.Cuts"))'), /crosses itself/u],
    ["cutouts inside cutouts", board(`${rectangle}(gr_rect (start 4 4) (end 10 10) (layer "Edge.Cuts")) (gr_rect (start 6 6) (end 8 8) (layer "Edge.Cuts"))`), /inside each other/u],
    ["cutouts that overlap", board(`${rectangle}(gr_rect (start 4 4) (end 12 8) (layer "Edge.Cuts")) (gr_rect (start 8 2) (end 10 10) (layer "Edge.Cuts"))`), /touch each other/u],
    ["two holes in one place", fixture.replace("(at 20 20)", "(at 9 9)"), /inside each other/u],
    ["an open outline", board('(gr_line (start 0 0) (end 10 0) (layer "Edge.Cuts"))'), /gaps or branches/u],
    ["no outline", board(""), /no outline/u],
    ["two boards", board(`${rectangle}(gr_rect (start 50 50) (end 60 60) (layer "Edge.Cuts"))`), /more than one board/u],
    ["an unknown kind of outline", board('(gr_curve (layer "Edge.Cuts"))'), /kind of outline/u],
    ["an outline inside a footprint", board(`${rectangle}(footprint "a" (at 1 1) (fp_line (start 0 0) (end 1 1) (layer "Edge.Cuts")))`), /inside a footprint/u],
    ["drills off centre", fixture.replace("(drill 0.9)", "(drill 0.9 (offset 0.1 0))"), /off centre/u],
    ["a drill larger than its pad", fixture.replace("(drill 0.9)", "(drill 2.6)"), /larger than its pad/u],
    ["a via drill larger than its copper", fixture.replace("(size 2) (drill 0.8)", "(size 2) (drill 2)"), /larger than its copper/u],
    ["a hole across the edge", fixture.replace("(at 20 20)", "(at 0 0)"), /crosses its edge/u],
    ["thickness that is not a number", fixture.replace("(thickness 1.6)", "(thickness NaN)"), /not a number/u],
    ["no thickness", fixture.replace("(thickness 1.6)", "(thickness 0)"), /no usable thickness/u],
    ["text after the end", `${fixture}(evil "ignored")`, /incomplete or damaged/u],
    ["a missing bracket", fixture.trimEnd().slice(0, -2), /incomplete or damaged/u],
    ["an unfinished string", board('(title "never closed)'), /incomplete or damaged/u],
    ["an old version", fixture.replace("(version 20240108)", "(version 20171130)"), /KiCad 6 to 10/u],
    ["a version from the future", fixture.replace("(version 20240108)", "(version 20990101)"), /KiCad 6 to 10/u],
    ["old footprints", fixture.replace("(footprint", "(module"), /KiCad 6 to 10/u],
    ["very deep nesting", board("(".repeat(50) + ")".repeat(50)), /deeply nested/u],
    ["an oversized string", board(`("${"x".repeat(4_100)}")`), /oversized/u]
  ])("refuses %s", async (_, source, message) => {
    const error: unknown = await load(source).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(BenchError);
    expect((error as BenchError).message).toMatch(message);
  });

  it("refuses bytes that are not text, and files over 20 MB", async () => {
    await expect(loadBoard(Uint8Array.of(0xff, 0xfe, 0x00, 0x28))).rejects.toThrow(/not readable text/u);
    await expect(loadBoard(new Uint8Array(20 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: "too_large" });
  });
});
