import { describe, expect, it } from "vitest";
import { suggestExplosion } from "./explode.js";
import type { PartBounds } from "./explode.js";

const part = (id: string, min: [number, number, number], max: [number, number, number]): PartBounds => ({ id, min, max });

describe("suggestExplosion", () => {
  it("leaves nothing and single parts alone", () => {
    expect(suggestExplosion([])).toEqual({});
    expect(suggestExplosion([part("only", [-5, -5, -5], [5, 5, 5])])).toEqual({ only: [0, 0, 0] });
  });

  it("opens an enclosure in the order it goes together, with clear space between layers", () => {
    const parts = [
      part("screws", [-45, -30, 26], [45, 30, 31]),
      part("base", [-50, -35, 0], [50, 35, 22]),
      part("lid", [-50, -35, 23], [50, 35, 26]),
      part("board", [-32, -22, 8], [32, 22, 10])
    ];
    const moves = suggestExplosion(parts);
    const spans = ["base", "board", "lid", "screws"].map((id) => {
      const { min, max } = parts.find((entry) => entry.id === id)!;
      return [min[2] + moves[id]![2], max[2] + moves[id]![2]] as const;
    });
    for (let index = 1; index < spans.length; index += 1) expect(spans[index]![0]).toBeGreaterThan(spans[index - 1]![1]);
    expect(Object.values(moves).every(([x, y]) => x === 0 && y === 0)).toBe(true);
    // Opens both ways from the middle, so the model stays in view.
    expect(moves.base![2]).toBeLessThan(0);
    expect(moves.screws![2]).toBeGreaterThan(0);
  });

  it("separates parts that share a centre", () => {
    const moves = suggestExplosion([part("outer", [-10, -10, 0], [10, 10, 5]), part("inner", [-4, -4, 0], [4, 4, 5])]);
    expect(moves.outer).not.toEqual(moves.inner);
  });

  it("moves two halves apart sideways", () => {
    const moves = suggestExplosion([part("right", [0, -10, 0], [40, 10, 20]), part("left", [-40, -10, 0], [0, 10, 20])]);
    expect(moves.left![0]).toBeLessThan(0);
    expect(moves.right![0]).toBeGreaterThan(0);
    expect([moves.left![2], moves.right![2]]).toEqual([0, 0]);
  });

  it("keeps a tall stack within reach", () => {
    const stack = Array.from({ length: 200 }, (_, index) => part(`layer-${index}`, [0, 0, index], [50, 50, index + 1]));
    const moves = Object.values(suggestExplosion(stack));
    expect(Math.max(...moves.map(([, , z]) => Math.abs(z)))).toBeLessThanOrEqual(200);
  });
});
