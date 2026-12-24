/** Finds the edges of a shape and shades it: smooth where it curves, crisp where it folds. */
import type { Vector } from "./views.js";

/** Bends sharper than this are drawn as edges. */
const FOLD = Math.cos((32 * Math.PI) / 180);
/** The tip of a fan of thousands of triangles is not worth smoothing. */
const MOST_AROUND = 2000;

export interface Surface {
  positions: Float32Array;
  indices: Uint32Array;
}

/** Twice the area of each triangle, pointing outwards. */
function facings({ positions, indices }: Surface): Float32Array {
  const facing = new Float32Array(indices.length);
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at]! * 3, indices[at + 1]! * 3, indices[at + 2]! * 3];
    const [ax, ay, az] = [positions[a]!, positions[a + 1]!, positions[a + 2]!];
    const [ux, uy, uz] = [positions[b]! - ax, positions[b + 1]! - ay, positions[b + 2]! - az];
    const [vx, vy, vz] = [positions[c]! - ax, positions[c + 1]! - ay, positions[c + 2]! - az];
    facing[at] = uy * vz - uz * vy;
    facing[at + 1] = uz * vx - ux * vz;
    facing[at + 2] = ux * vy - uy * vx;
  }
  return facing;
}

/** The triangles around each corner, packed: those of corner `v` are `list[start[v]]` up to `list[start[v + 1]]`. */
function trianglesAround({ positions, indices }: Surface): { start: Uint32Array; list: Uint32Array } {
  const start = new Uint32Array(positions.length / 3 + 1);
  for (const corner of indices) start[corner + 1]! += 1;
  for (let corner = 1; corner < start.length; corner += 1) start[corner]! += start[corner - 1]!;
  const next = start.slice();
  const list = new Uint32Array(indices.length);
  for (let at = 0; at < indices.length; at += 1) list[next[indices[at]!]!++] = Math.floor(at / 3);
  return { start, list };
}

const alike = (facing: Float32Array, one: number, other: number): number => {
  const [a, b] = [one * 3, other * 3];
  const lengths = Math.hypot(facing[a]!, facing[a + 1]!, facing[a + 2]!) * Math.hypot(facing[b]!, facing[b + 1]!, facing[b + 2]!);
  return lengths === 0 ? 1 : (facing[a]! * facing[b]! + facing[a + 1]! * facing[b + 1]! + facing[a + 2]! * facing[b + 2]!) / lengths;
};

/** Every triangle with its own three corners, and the direction each corner faces. */
export function shade(surface: Surface): { positions: Float32Array; normals: Float32Array } {
  const { positions, indices } = surface;
  const facing = facings(surface);
  const { start, list } = trianglesAround(surface);
  const corners = new Float32Array(indices.length * 3);
  const normals = new Float32Array(indices.length * 3);
  for (let at = 0; at < indices.length; at += 1) {
    const corner = indices[at]!;
    const own = Math.floor(at / 3);
    const sum: Vector = [facing[own * 3]!, facing[own * 3 + 1]!, facing[own * 3 + 2]!];
    if (start[corner + 1]! - start[corner]! <= MOST_AROUND) {
      for (let near = start[corner]!; near < start[corner + 1]!; near += 1) {
        const other = list[near]!;
        if (other === own || alike(facing, own, other) < FOLD) continue;
        for (const axis of [0, 1, 2] as const) sum[axis] += facing[other * 3 + axis]!;
      }
    }
    const length = Math.hypot(...sum) || 1;
    for (const axis of [0, 1, 2] as const) {
      corners[at * 3 + axis] = positions[corner * 3 + axis]!;
      normals[at * 3 + axis] = sum[axis] / length;
    }
  }
  return { positions: corners, normals };
}

/** Pairs of corners joined by a fold or an open edge. */
export function edgesOf(surface: Surface): Uint32Array {
  const { indices } = surface;
  const facing = facings(surface);
  const { start, list } = trianglesAround(surface);
  const count = start.length - 1;
  // For the corner being looked at: which triangle first reached a neighbour, and whether a second one has.
  const reachedFrom = new Int32Array(count).fill(-1);
  const first = new Uint32Array(count);
  const met = new Uint8Array(count);
  const edges: number[] = [];
  for (let corner = 0; corner < count; corner += 1) {
    const reached: number[] = [];
    for (let near = start[corner]!; near < start[corner + 1]!; near += 1) {
      const triangle = list[near]!;
      for (let side = 0; side < 3; side += 1) {
        const other = indices[triangle * 3 + side]!;
        if (other <= corner) continue;
        if (reachedFrom[other] !== corner) {
          reachedFrom[other] = corner;
          first[other] = triangle;
          met[other] = 0;
          reached.push(other);
        } else if (!met[other]) {
          met[other] = 1;
          if (alike(facing, first[other]!, triangle) < FOLD) edges.push(corner, other);
        }
      }
    }
    for (const other of reached) if (!met[other]) edges.push(corner, other);
  }
  return Uint32Array.from(withoutLooseEnds(edges, count));
}

/**
 * Real edges end at other edges. A line that just stops is a fold fading out, like a pleat that softens on
 * the way down. The shading shows those better than a scatter of dashes would.
 */
function withoutLooseEnds(edges: readonly number[], count: number): number[] {
  const meeting = new Uint32Array(count);
  // The numbers of all edges at a corner, combined with XOR: once a single one is left, this is it.
  const combined = new Uint32Array(count);
  for (let at = 0; at < edges.length; at += 1) {
    meeting[edges[at]!]! += 1;
    combined[edges[at]!]! ^= at >> 1;
  }
  const gone = new Uint8Array(edges.length / 2);
  for (let corner = 0; corner < count; corner += 1) {
    let end = corner;
    while (meeting[end] === 1) {
      const edge = combined[end]!;
      const other = edges[edge * 2] === end ? edges[edge * 2 + 1]! : edges[edge * 2]!;
      gone[edge] = 1;
      meeting[end] = 0;
      meeting[other]! -= 1;
      combined[other]! ^= edge;
      end = other;
    }
  }
  return edges.filter((_, at) => !gone[at >> 1]);
}
