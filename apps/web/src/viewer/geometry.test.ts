import { describe, expect, it } from "vitest";
import { differences } from "./compare.js";
import type { MeshPart } from "@benchledger/core/contract/mesh";
import { crossesBox, hitDistance, isHole, measure, nearestSpot, spotsOf } from "./pick.js";
import type { Spot } from "./pick.js";
import { edgesOf, shade } from "./surface.js";
import { block, peg, ring } from "./testing/shapes.js";
import { boxAround, cornersOf, cutPlane, facing, isCutOff, matUnder, shiftOnto, standFor, tipsOf, towardChange, towardEye } from "./views.js";
import type { Box, Vector, ViewName } from "./views.js";

const box = (x: number, y: number, z: number): Box => ({ min: [0, 0, 0], max: [x, y, z] });

describe("standing back to look", () => {
  /** How far from the middle of a square picture each spot is, as a share of the way to its edge. */
  const seen = (spots: readonly Vector[], toward: Vector, { target, distance }: { target: Vector; distance: number }) => {
    const length = Math.hypot(toward[0], toward[1]);
    const right: Vector = [-toward[1] / length, toward[0] / length, 0];
    const up: Vector = [toward[1] * right[2] - toward[2] * right[1], toward[2] * right[0] - toward[0] * right[2], toward[0] * right[1] - toward[1] * right[0]];
    const along = (spot: Vector, way: Vector) => spot.reduce((sum, at, axis) => sum + (at - target[axis]!) * way[axis]!, 0);
    const edge = Math.tan((16 * Math.PI) / 180);
    return spots.map((spot) => [along(spot, right), along(spot, up)].map((off) => off / (distance - along(spot, toward)) / edge));
  };

  it("fills the picture from every side, with nothing outside it", () => {
    const long = box(200, 20, 10);
    for (const view of ["corner", "top", "front", "right", "back", "left", "under"] as ViewName[]) {
      const toward = towardEye(view, [200, 20, 10]);
      expect(Math.hypot(...toward)).toBeCloseTo(1);
      const corners = seen(cornersOf(long), toward, standFor({ box: long, tips: cornersOf(long) }, toward, 32, 1));
      const across = corners.map(([x]) => x!), above = corners.map(([, y]) => y!);
      // In the middle, and as large as the margin of twelve in a hundred lets it be.
      expect(Math.max(...across) + Math.min(...across)).toBeCloseTo(0, 1);
      expect(Math.max(...across, ...above)).toBeCloseTo(0.88);
    }
  });

  it("goes by the shape itself, so a round one is not kept small by the corners of its box", () => {
    const { positions } = peg("a", 24, 5, 10);
    const round: Box = { min: [-5, -5, 0], max: [5, 5, 10] };
    const toward = towardEye("corner", [10, 10, 10]);
    expect(standFor({ box: round, tips: tipsOf(positions) }, toward, 32, 1).distance).toBeLessThan(standFor({ box: round, tips: cornersOf(round) }, toward, 32, 1).distance);
  });

  it("looks at flat things from higher up", () => {
    expect(towardEye("corner", [100, 100, 1])[2]).toBeGreaterThan(towardEye("corner", [100, 100, 100])[2] + 0.2);
  });

  it("is ready for a file with nothing in it", () => expect(boxAround([])).toEqual(box(1, 1, 1)));
});

describe("laying one version over another", () => {
  const at = (x: number, y: number, z: number, [w, d, h]: Vector): Box => ({ min: [x, y, z], max: [x + w, y + d, z + h] });

  it("leaves both where their files put them while they share any space", () => {
    expect(shiftOnto(at(0, 0, 0, [40, 30, 10]), at(5, 0, 2, [40, 30, 10]))).toBeNull();
    expect(shiftOnto(at(0, 0, 0, [40, 30, 10]), at(100, 50, 4, [60, 30, 10]))).toEqual([110, 50, 4]);
  });

  it("looks from where something of the old one shows", () => {
    const lid = at(0, 0, 0, [40, 30, 6]);
    const above = towardEye("corner", [40, 30, 6]);
    expect(towardChange(lid, lid, above)).toEqual(above);
    // A rim that went deeper is out of sight from above.
    const below = towardChange(at(0, 0, -3, [40, 30, 9]), lid, above);
    expect([below[0], below[1], below[2]]).toEqual([above[0], above[1], -above[2]]);
    expect(towardChange(at(0, 0, 0, [40, 30, 12]), lid, above)).toEqual(above);
  });

  it("says how much bigger or smaller it became", () => {
    const rows = differences({ box: at(0, 0, 0, [144.93, 100.93, 9]), volume: 56.8 }, { box: at(0, 0, 0, [144.93, 109.13, 6]), volume: 54.73 });
    expect(rows.map(({ label, before, after, change }) => [label, before, after, change])).toEqual([["X mm", "144.93", "144.93", null], ["Y mm", "100.93", "109.13", "+8.2"], ["Z mm", "9", "6", "\u22123"], ["Volume cm³", "56.8", "54.73", "\u22122.07"]]);
    // A volume that only one of them has says nothing.
    expect(differences({ box: lidBox, volume: null }, { box: lidBox, volume: 3 })).toHaveLength(3);
  });
  const lidBox = at(0, 0, 0, [1, 1, 1]);
});

describe("the mat", () => {
  it.each([[box(8, 8, 8), 1], [box(92, 58, 26), 10], [box(1200, 300, 40), 100], [box(20_000, 9000, 100), 1000]])("has squares that suit the size", (under, step) => {
    const mat = matUnder(under);
    expect(mat.step).toBe(step);
    // The corner of the object is on a heavy line, and there is mat on every side.
    expect(-mat.x % (step * 5)).toBeCloseTo(0);
    expect(mat.x + mat.width).toBeGreaterThan(under.max[0]);
    expect(mat.y + mat.depth).toBeGreaterThan(under.max[1]);
  });
});

describe("cutting", () => {
  it.each([["top", 0.25, 15, [5, 5, 18], [5, 5, 10]], ["front", 0.5, 5, [5, 2, 5], [5, 8, 5]], ["right", 0.2, 6, [28, 5, 5], [10, 5, 5]], ["back", 0.3, 3, [5, 8, 5], [5, 2, 5]], ["left", 0.5, 15, [10, 5, 5], [20, 5, 5]]] as const)("from the %s takes that side away", (from, share, at, gone, kept) => {
    const plane = cutPlane(from, share, box(30, 10, 20));
    expect(plane.at).toBeCloseTo(at);
    expect(isCutOff(plane, [...gone])).toBe(true);
    expect(isCutOff(plane, [...kept])).toBe(false);
  });
});

describe("the side that faces somebody", () => {
  it.each([["corner", "front", ["front", "right"]], ["back", "back", ["back", "right"]], ["left", "left", ["front", "left"]], ["right", "right", ["front", "right"]], ["top", "top", ["front", "right"]], ["under", "front", ["front", "right"]]] as const)("seen from the %s is the %s", (view, from, sides) => {
    expect(facing(towardEye(view, [30, 20, 25]))).toEqual({ from, sides });
  });
});

describe("edges and shading", () => {
  const lengthOf = (edges: Uint32Array): number => edges.length / 2;

  it("draws the twelve edges of a block and not the seams across its faces", () => expect(lengthOf(edgesOf(block("a", [0, 0, 0], [10, 10, 10])))).toBe(12));

  it("draws the rims of a round peg and leaves its side smooth", () => {
    const round = peg("a", 24, 5, 10);
    expect(lengthOf(edgesOf(round))).toBe(48);
    // On the side, neighbouring corners face the same way. At the rim the top stays flat.
    const { positions, normals } = shade(round);
    for (let at = 0; at < normals.length; at += 3) {
      const [x, y, z] = normals.subarray(at, at + 3);
      if (Math.abs(z!) > 0.5) expect(Math.abs(z!)).toBeCloseTo(1);
      else expect(x! * positions[at]! + y! * positions[at + 1]!).toBeCloseTo(5, 1);
    }
  });

  it("draws the outline of an open sheet", () => expect(lengthOf(edgesOf({ positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: Uint32Array.from([0, 1, 2]) }))).toBe(3));

  it("draws a fold from end to end, but not one that fades out halfway", () => {
    // Two strips that bend along the line x = 0, by one angle at y = 0 and another at y = 2.
    const bent = (...degrees: number[]) => {
      const positions = degrees.flatMap((angle, y) => {
        const slope = Math.tan((angle * Math.PI) / 360);
        return [-1, y, -slope, 0, y, 0, 1, y, -slope];
      });
      const indices = degrees.slice(1).flatMap((_, y) => {
        const at = y * 3;
        return [at, at + 1, at + 3, at + 1, at + 4, at + 3, at + 1, at + 2, at + 4, at + 2, at + 5, at + 4];
      });
      return edgesOf({ positions: Float32Array.from(positions), indices: Uint32Array.from(indices) });
    };
    const along = (edges: Uint32Array): number => Array.from({ length: edges.length / 2 }, (_, n) => [edges[n * 2]!, edges[n * 2 + 1]!]).filter(([a, b]) => a! % 3 === 1 && b! % 3 === 1).length;
    expect(along(bent(50, 50, 50, 50))).toBe(3);
    expect(along(bent(50, 50, 10, 10))).toBe(0);
    expect(along(bent(10, 50, 50, 10))).toBe(0);
  });
});

describe("pointing", () => {
  const cube = block("a", [0, 0, 0], [10, 10, 10]);
  it("hits the nearest face, unless that one is cut away", () => {
    expect(hitDistance(cube, [5, 5, 30], [0, 0, -1])).toBeCloseTo(20);
    expect(hitDistance(cube, [5, 5, 30], [0, 0, -1], (distance) => distance > 25)).toBeCloseTo(30);
    expect(hitDistance(cube, [50, 5, 30], [0, 0, -1])).toBeNull();
  });
  it("skips boxes the line of sight misses", () => {
    expect(crossesBox(box(10, 10, 10), [5, 5, 30], [0, 0, -1])).toBe(true);
    expect(crossesBox(box(10, 10, 10), [15, 5, 30], [0, 0, -1])).toBe(false);
    expect(crossesBox(box(10, 10, 10), [5, 5, 30], [0, 0.6, 0.8])).toBe(false);
  });
});

describe("measuring", () => {
  const spots = (one: ReturnType<typeof block>): Spot[] => spotsOf(one.positions, edgesOf(one));

  it("finds the corners of a block", () => expect(spots(block("a", [0, 0, 0], [10, 20, 30]))).toHaveLength(8));
  it("finds the middle and the width of round things, and nothing else on them", () => {
    const found = spots(peg("a", 24, 5, 10));
    expect(found.map((spot) => spot.kind)).toEqual(["centre", "centre"]);
    expect(found[0]!.across).toBeCloseTo(10);
    expect(found.map((spot) => Math.round(spot.at[2])).sort((a, b) => a - b)).toEqual([0, 10]);
  });
  it("knows a hole from a peg", () => {
    const holes = (one: MeshPart): string[] => spots(one).map((spot) => `${Math.round(spot.across!)} at ${Math.round(spot.at[2])}: ${isHole(one, spot) ? "hole" : "no hole"}`).sort();
    expect(holes(ring("washer", 24, 5, 2, 3))).toEqual(["10 at 0: no hole", "10 at 3: no hole", "4 at 0: hole", "4 at 3: hole"]);
    // The floor of a pocket is part of the hole.
    expect(holes(ring("cup", 24, 5, 2, 3, 1))).toEqual(["10 at 0: no hole", "10 at 3: no hole", "4 at 1: hole", "4 at 3: hole"]);
    expect(holes(peg("peg", 24, 5, 10))).toEqual(["10 at 0: no hole", "10 at 10: no hole"]);
  });
  it("sees a nut as six corners", () => expect(spots(peg("a", 6, 5, 4)).every((spot) => spot.kind === "corner")).toBe(true));
  it("passes over the joints in a straight edge", () => {
    // The middle of the long side is only there because two triangles meet.
    const sheet = { positions: Float32Array.from([0, 0, 0, 5, 0, 0, 10, 0, 0, 5, 8, 0]), indices: Uint32Array.from([0, 1, 3, 1, 2, 3]) };
    expect(spotsOf(sheet.positions, edgesOf(sheet)).map((spot) => spot.at)).toEqual([[0, 0, 0], [5, 8, 0], [10, 0, 0]]);
  });

  it("catches the closest corner in reach that nothing is in front of", () => {
    const at = (x: number, away: number): Spot & { x: number; away: number } => ({ at: [x, 0, 0], kind: "corner", x, away });
    const near = [at(3, 10), at(1, 50), at(8, 10)];
    const place = (spot: { x: number; away: number }) => ({ x: spot.x, y: 0, away: spot.away });
    expect(nearestSpot(near, place, { x: 0, y: 0 }, 14, 20, 1)).toBe(near[0]);
    expect(nearestSpot(near, place, { x: 0, y: 0 }, 14, Infinity, 1)).toBe(near[1]);
    expect(nearestSpot(near, place, { x: 100, y: 0 }, 14, 20, 1)).toBeNull();
    expect(nearestSpot(near, () => null, { x: 0, y: 0 }, 14, 20, 1)).toBeNull();
  });

  it("gives the distance and how much of it is along each side", () => expect(measure([0, 0, 0], [3, -4, 12])).toEqual({ distance: 13, along: [3, 4, 12] }));
});
