/** Small made-up shapes and files for the viewer's tests. */
import type { BenchFile } from "@benchledger/core/contract";
import type { MeshPart } from "@benchledger/core/contract/mesh";
import { boxOfPart } from "../entries.js";
import { boxAround } from "../views.js";
import type { Vector } from "../views.js";

type Extra = Partial<Omit<MeshPart, "positions" | "indices">>;
const part = (id: string, positions: number[], indices: number[], extra: Extra): MeshPart => ({ id, name: id, group: "", color: "#cccccc", ...extra, positions: Float32Array.from(positions), indices: Uint32Array.from(indices) });

/** A block with its eight corners shared, and every face pointing outwards. */
export function block(id: string, min: Vector, max: Vector, extra: Extra = {}): MeshPart {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((n) => [n & 1 ? max[0] : min[0], n & 2 ? max[1] : min[1], n & 4 ? max[2] : min[2]]);
  return part(id, corners, [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5], extra);
}

/** A round peg standing on the mat, with as many sides as asked. */
export function peg(id: string, sides: number, radius: number, height: number, extra: Extra = {}): MeshPart {
  const around = Array.from({ length: sides }, (_, n) => [Math.cos((n / sides) * 2 * Math.PI) * radius, Math.sin((n / sides) * 2 * Math.PI) * radius]);
  const positions = [...around.flatMap(([x, y]) => [x!, y!, 0]), ...around.flatMap(([x, y]) => [x!, y!, height]), 0, 0, 0, 0, 0, height];
  const indices = around.flatMap((_, n) => {
    const next = (n + 1) % sides;
    return [n, next, n + sides, next, next + sides, n + sides, sides * 2, next, n, sides * 2 + 1, n + sides, next + sides];
  });
  return part(id, positions, indices, extra);
}

/** A round plate with a round hole in the middle, all the way through or down to a floor. */
export function ring(id: string, sides: number, outside: number, inside: number, height: number, floor = 0): MeshPart {
  const circle = (radius: number, z: number): number[] => Array.from({ length: sides }, (_, n) => [Math.cos((n / sides) * 2 * Math.PI) * radius, Math.sin((n / sides) * 2 * Math.PI) * radius, z]).flat();
  // Outside below and above, inside above and below. One more point closes the bottom of a pocket, and one the outside.
  const positions = [...circle(outside, 0), ...circle(outside, height), ...circle(inside, height), ...circle(inside, floor), 0, 0, 0, 0, 0, floor];
  const indices = Array.from({ length: sides }, (_, n) => {
    const next = (n + 1) % sides;
    const wall = (from: number, to: number): number[] => [from * sides + n, from * sides + next, to * sides + n, from * sides + next, to * sides + next, to * sides + n];
    return [...wall(0, 1), ...wall(1, 2), ...wall(2, 3), ...(floor ? [sides * 4, next, n, sides * 4 + 1, sides * 3 + n, sides * 3 + next] : wall(3, 0))];
  }).flat();
  return part(id, positions, indices, {});
}

export const meshOf = (parts: MeshPart[], warnings: string[] = []) => ({ parts, warnings, ...boxAround(parts.map((one) => ({ box: boxOfPart(one) }))) });

const component = (reference: string, value: string, side: "top" | "bottom", x: number): MeshPart =>
  block(`f-${reference}`, [x, 10, side === "top" ? 1.6 : -0.1], [x + 4, 14, side === "top" ? 1.7 : 0], { name: `${reference} ${value}`, pcb: { kind: "footprint", side, reference, value } });

/** Forty by thirty, with a chip and a resistor on top, a capacitor underneath and two mounting holes. */
export const board = (): MeshPart[] => [
  block("board", [0, 0, 0], [40, 30, 1.6], { name: "Board", color: "#1c6b45", pcb: { kind: "board", side: "both" } }),
  block("copper-top", [2, 2, 1.6], [38, 28, 1.62], { name: "Copper, top", color: "#c9a24a", pcb: { kind: "copper", side: "top" } }),
  component("R10", "4k7", "top", 20), component("R2", "10k", "top", 5), component("C1", "100nF", "bottom", 30), component("H1", "M3", "top", 35),
  // The pad of R2, which reaches through to both faces.
  block("p-R2", [5, 10, 0], [6, 11, 1.7], { name: "R2 pad", pcb: { kind: "copper", side: "both", reference: "R2", value: "10k" } })
];

export function aFile(change: Partial<BenchFile> = {}): BenchFile {
  const at = "2026-03-01T10:00:00.000Z";
  return {
    id: "F-1", rev: 1, createdAt: at, updatedAt: at, name: "case.stl", kind: "model", mediaType: "model/stl", size: 2048, sha256: "0".repeat(64),
    projectId: "P-1", versionId: null, itemId: null, runId: null, note: null, edition: 1, replacedBy: null, meta: {}, analysis: "ready", hasThumb: false, viewable: false,
    author: { kind: "person", name: "You" }, ...change
  };
}
