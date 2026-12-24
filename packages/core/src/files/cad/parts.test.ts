import { describe, expect, it } from "vitest";
import { PART_COLORS } from "./colors.js";
import { MAX_PARTS } from "./limits.js";
import { cleanName, labelFromFile } from "./names.js";
import { countingIndices, finishParts, indexList, weld } from "./parts.js";
import type { RawPart } from "./parts.js";
import { box } from "./testing/shapes.js";

const loose = (mesh = box([0, 0, 0], [10, 20, 30])): RawPart => {
  const positions = Float32Array.from([...mesh.indices].flatMap((index) => [...mesh.positions.subarray(index * 3, index * 3 + 3)]));
  return { id: "a", name: "a", group: "", color: null, positions, indices: countingIndices(positions.length / 3) };
};

describe("weld", () => {
  it("joins the 36 loose corners of a box into 8", () => {
    const { positions, indices } = weld(loose());
    expect(positions).toHaveLength(8 * 3);
    expect(indices).toHaveLength(36);
  });

  it("treats rounding noise and minus zero as the same place, but keeps real detail", () => {
    const noisy = { positions: Float32Array.of(0, 0, 0, 100, 0, 0, 0, 100, 0, -0, 1e-9, 0, 100, 0, 1e-6, 0, 0.01, 0), indices: Uint32Array.of(0, 1, 2, 3, 4, 5) };
    const { positions, indices } = weld(noisy);
    expect([...indices]).toEqual([0, 1, 2, 0, 1, 3]);
    expect(positions).toHaveLength(4 * 3);
  });

  it("drops triangles with no area and corners nobody uses", () => {
    const { positions, indices } = weld({ positions: Float32Array.of(9, 9, 9, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0), indices: Uint32Array.of(1, 2, 3, 1, 2, 4) });
    expect([...indices]).toEqual([0, 1, 2]);
    expect([...positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  });
});

describe("lists", () => {
  it("take little room while they are short, because a file can ask for very many", () => {
    const before = process.memoryUsage().arrayBuffers;
    const lists = Array.from({ length: 5_000 }, () => {
      const list = indexList();
      list.push(1, 2, 3);
      return list;
    });
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(2_000_000);
    expect(lists.every((list) => list.toArray().length === 3)).toBe(true);
  });
});

describe("finishParts", () => {
  it("gives one plain colour to a single part, and different ones to several", () => {
    expect(finishParts([loose()])[0]!.color).toBe("#c9cdc4");
    const several = finishParts([loose(), { ...loose(), color: "#112233" }, loose(), loose()]);
    expect(several.map((part) => part.color)).toEqual([PART_COLORS[0], "#112233", PART_COLORS[1], PART_COLORS[2]]);
    expect(new Set(PART_COLORS).size).toBe(PART_COLORS.length);
  });

  it("holds the part limit and refuses missing corners, bad numbers and empty files", () => {
    expect(() => finishParts(Array.from({ length: MAX_PARTS + 1 }, () => loose()))).toThrow(/1,000 separate parts/u);
    expect(() => finishParts([{ ...loose(), indices: Uint32Array.of(0, 1, 99) }])).toThrow(/missing corners/u);
    expect(() => finishParts([{ ...loose(), indices: Uint32Array.of(0, 1) }])).toThrow(/incomplete triangles/u);
    expect(() => finishParts([{ ...loose(), positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1e8, 0), indices: Uint32Array.of(0, 1, 2) }])).toThrow(/not real sizes/u);
    expect(() => finishParts([])).toThrow(/no solid shape/u);
  });
});

describe("names", () => {
  it("cleans up what files contain", () => {
    expect(cleanName("  Lid\u0000\n left ", "Part")).toBe("Lid left");
    expect(cleanName(42, "Part 1")).toBe("Part 1");
    expect(cleanName("x".repeat(500), "")).toHaveLength(160);
    expect(labelFromFile("DEMO_R03_01_cover_single.step")).toBe("Cover");
    expect(labelFromFile("desk-lamp_shade.stl")).toBe("Desk lamp shade");
    expect(labelFromFile(".stl")).toBe("Part");
  });
});
