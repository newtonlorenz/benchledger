/** Synthetic parts for tests. Everything here is made up. */
import { ExtrudeGeometry, Matrix4, Path, Shape, Vector2 } from "three";
import type { BufferGeometry } from "three";
import { boundsOf } from "../../../contract/mesh.js";
import type { MeshDocument, MeshPart } from "../../../contract/mesh.js";
import { countingIndices, weld } from "../parts.js";
import type { Mesh } from "../parts.js";

/** The corners and triangles of a box, facing out. */
export function box(min: readonly [number, number, number], max: readonly [number, number, number]): Mesh {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((corner) => [corner & 1 ? max[0] : min[0], corner & 2 ? max[1] : min[1], corner & 4 ? max[2] : min[2]]);
  return {
    positions: Float32Array.from(corners),
    indices: Uint32Array.of(0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5)
  };
}

export function rounded(width: number, depth: number, radius: number): Vector2[] {
  const points: Vector2[] = [];
  for (let step = 0; step < 32; step += 1) {
    const corner = Math.floor(step / 8);
    const angle = ((corner + (step % 8) / 7) * Math.PI) / 2;
    const x = (corner === 0 || corner === 3 ? 1 : -1) * (width / 2 - radius);
    const y = (corner < 2 ? 1 : -1) * (depth / 2 - radius);
    points.push(new Vector2(x + radius * Math.cos(angle), y + radius * Math.sin(angle)));
  }
  return points;
}

export function ring(x: number, y: number, radius: number, steps = 40): Vector2[] {
  return Array.from({ length: steps }, (_, step) => {
    const angle = (step * 2 * Math.PI) / steps;
    return new Vector2(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
  });
}

export function plate(outline: Vector2[], holes: Vector2[][], bottom: number, top: number): Mesh {
  const shape = new Shape(outline);
  shape.holes.push(...holes.map((hole) => new Path(hole)));
  return fromGeometry(new ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false, steps: 1 }).translate(0, 0, bottom));
}

export function fromGeometry(geometry: BufferGeometry): Mesh {
  const positions = Float32Array.from(geometry.getAttribute("position").array);
  const indices = geometry.index ? Uint32Array.from(geometry.index.array) : countingIndices(positions.length / 3);
  geometry.dispose();
  return weld({ positions, indices });
}

export function moved({ positions, indices }: Mesh, matrix: Matrix4): Mesh {
  const output = positions.slice();
  const { elements: m } = matrix;
  for (let at = 0; at < output.length; at += 3) {
    const [x, y, z] = [positions[at]!, positions[at + 1]!, positions[at + 2]!];
    for (let axis = 0; axis < 3; axis += 1) output[at + axis] = m[axis]! * x + m[axis + 4]! * y + m[axis + 8]! * z + m[axis + 12]!;
  }
  return { positions: output, indices };
}

/** Puts several solids into one part without uniting them, as many exporters do. */
export function together(...meshes: Mesh[]): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const mesh of meshes) {
    const offset = positions.length / 3;
    for (const value of mesh.positions) positions.push(value);
    for (const index of mesh.indices) indices.push(index + offset);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

export function part(id: string, color: string, mesh: Mesh): MeshPart {
  return { id, name: id, group: "", color, ...mesh };
}

export function documentOf(...parts: MeshPart[]): MeshDocument {
  return { parts, ...boundsOf(parts), warnings: [] };
}

const BOSSES = [[-40, -25], [40, -25], [-40, 25], [40, 25]] as const;

/** A 100 x 70 mm box with screw bosses, and a vented lid beside or above it. */
export function enclosure(lidAt: { x: number; z: number } = { x: 0, z: 34 }): MeshDocument {
  const base = together(
    plate(rounded(100, 70, 8), [], 0, 2),
    plate(rounded(100, 70, 8), [rounded(95, 65, 5.5)], 2, 28),
    ...BOSSES.map(([x, y]) => plate(ring(x, y, 4), [ring(x, y, 1.6)], 2, 24))
  );
  const vents = Array.from({ length: 7 }, (_, index) => rounded(3, 28, 1.4).map(({ x, y }) => new Vector2(x + index * 7 - 21, y)));
  const lid = plate(rounded(100, 70, 8), [...vents, ...BOSSES.map(([x, y]) => ring(x, y, 1.8))], 0, 3);
  return documentOf(part("base", "#c9cdc4", base), part("lid", "#d3b066", moved(lid, new Matrix4().makeTranslation(lidAt.x, 0, lidAt.z))));
}

/** A right-angle bracket with two holes in each leg. */
export function bracket(): MeshDocument {
  const holes = [ring(-14, 0, 2.6), ring(14, 0, 2.6)];
  const flat = moved(plate(rounded(50, 30, 4), holes, 0, 4), new Matrix4().makeTranslation(0, 13, 0));
  const upright = moved(plate(rounded(50, 34, 4), holes, 0, 4), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 4, 17));
  return documentOf(part("bracket", "#c9cdc4", together(flat, upright)));
}

/** A thin twisted lampshade, open at both ends. `rows` sets how fine the mesh is. */
export function lampshade(rows = 80, columns = 240): MeshDocument {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const inner of [false, true]) {
    for (let row = 0; row <= rows; row += 1) {
      const height = row / rows;
      const profile = 45 + 22 * Math.sin(height * Math.PI * 0.85 + 0.35);
      for (let column = 0; column < columns; column += 1) {
        const angle = (column / columns) * 2 * Math.PI;
        const radius = profile + 2.4 * Math.cos(12 * (angle + height * 1.1)) - (inner ? 1.6 : 0);
        positions.push(radius * Math.cos(angle), radius * Math.sin(angle), height * 130);
      }
    }
  }
  const at = (side: number, row: number, column: number): number => (side * (rows + 1) + row) * columns + (column % columns);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const quad = (side: number): [number, number, number, number] => [at(side, row, column), at(side, row, column + 1), at(side, row + 1, column + 1), at(side, row + 1, column)];
      const [a, b, c, d] = quad(0);
      const [e, f, g, h] = quad(1);
      indices.push(a, b, c, a, c, d, e, g, f, e, h, g);
    }
  }
  for (const row of [0, rows]) {
    for (let column = 0; column < columns; column += 1) {
      const [a, b, c, d] = [at(0, row, column), at(0, row, column + 1), at(1, row, column + 1), at(1, row, column)];
      if (row === 0) indices.push(a, c, b, a, d, c);
      else indices.push(a, b, c, a, c, d);
    }
  }
  return documentOf(part("shade", "#c9cdc4", { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }));
}
