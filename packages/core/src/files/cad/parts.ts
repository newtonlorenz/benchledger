/** What every reader produces, and the shared checks and clean-up that turn it into viewer geometry. */
import type { MeshPart, PcbPartInfo } from "../../contract/mesh.js";
import { DEFAULT_COLOR, PART_COLORS } from "./colors.js";
import { MAX_COORDINATE_MM, MAX_PARTS, MAX_TRIANGLES, refuse, refuseParts, refuseTriangles } from "./limits.js";

/** A part as read from a file. The colour is null when the file does not give one. */
export interface RawPart {
  id: string;
  name: string;
  group: string;
  color: string | null;
  positions: Float32Array;
  indices: Uint32Array;
  pcb?: PcbPartInfo;
}

export interface Mesh {
  positions: Float32Array;
  indices: Uint32Array;
}

/** Checks limits and indices, joins shared corners and gives every part a colour. */
export function finishParts(raw: readonly RawPart[]): MeshPart[] {
  if (raw.length > MAX_PARTS) refuseParts();
  let triangles = 0;
  for (const part of raw) {
    triangles += part.indices.length / 3;
    if (triangles > MAX_TRIANGLES) refuseTriangles();
    checkMesh(part);
  }
  const parts: RawPart[] = [];
  for (const part of raw) {
    const mesh = weld(part);
    if (mesh.indices.length) parts.push({ ...part, ...mesh });
  }
  if (!parts.length) refuse("There is no solid shape in this file. Export the part as a solid or a mesh, not as lines or sketches.");
  const uncoloured = parts.filter((part) => part.color === null);
  const chosen = new Map(uncoloured.map((part, index) => [part, uncoloured.length === 1 ? DEFAULT_COLOR : PART_COLORS[index % PART_COLORS.length]!]));
  return parts.map((part) => ({ ...part, color: part.color ?? chosen.get(part) ?? DEFAULT_COLOR }));
}

function checkMesh({ positions, indices }: Mesh): void {
  if (positions.length % 3 || indices.length % 3) refuse("This file has incomplete triangles. Export it again from your CAD program.");
  for (let at = 0; at < positions.length; at += 1) {
    // Written so that NaN fails too.
    if (!(Math.abs(positions[at]!) <= MAX_COORDINATE_MM)) refuse("This file has coordinates that are not real sizes. Export it again from your CAD program.");
  }
  const vertices = positions.length / 3;
  for (let at = 0; at < indices.length; at += 1) {
    if (indices[at]! >= vertices) refuse("This file has triangles that point at missing corners. Export it again from your CAD program.");
  }
}

/**
 * Joins corners that sit at the same place, so neighbouring triangles share
 * them and smooth surfaces and sharp edges can be told apart. Places closer
 * than a millionth of the part's size count as the same, which forgives the
 * rounding in exported files. Drops unused corners and triangles that collapse
 * to a line.
 */
export function weld({ positions, indices }: Mesh): Mesh {
  const vertices = positions.length / 3;
  const places = toGrid(positions);
  const size = 2 ** Math.ceil(Math.log2(Math.max(16, vertices * 2)));
  const slots = new Int32Array(size).fill(-1);
  const renumbered = new Int32Array(vertices).fill(-1);
  const kept = new Uint32Array(vertices);
  let keptCount = 0;

  const placeOf = (vertex: number): number => {
    const x = places[vertex * 3]!;
    const y = places[vertex * 3 + 1]!;
    const z = places[vertex * 3 + 2]!;
    for (let slot = mix(x, y, z) & (size - 1); ; slot = (slot + 1) & (size - 1)) {
      const found = slots[slot]!;
      if (found === -1) {
        slots[slot] = keptCount;
        kept[keptCount] = vertex;
        return keptCount++;
      }
      const other = kept[found]! * 3;
      if (places[other] === x && places[other + 1] === y && places[other + 2] === z) return found;
    }
  };

  const joined = new Uint32Array(indices.length);
  let length = 0;
  for (let at = 0; at < indices.length; at += 3) {
    for (let corner = 0; corner < 3; corner += 1) {
      const vertex = indices[at + corner]!;
      if (renumbered[vertex] === -1) renumbered[vertex] = placeOf(vertex);
      joined[length + corner] = renumbered[vertex]!;
    }
    const [a, b, c] = [joined[length]!, joined[length + 1]!, joined[length + 2]!];
    if (a !== b && b !== c && c !== a) length += 3;
  }

  const output = new Float32Array(keptCount * 3);
  // Adding zero turns -0 into 0.
  for (let index = 0; index < keptCount; index += 1) {
    const from = kept[index]! * 3;
    output[index * 3] = positions[from]! + 0;
    output[index * 3 + 1] = positions[from + 1]! + 0;
    output[index * 3 + 2] = positions[from + 2]! + 0;
  }
  return { positions: output, indices: joined.slice(0, length) };
}

/** Whole-number positions on a fine grid across the part. */
function toGrid(positions: Float32Array): Int32Array {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let at = 0; at < positions.length; at += 1) {
    const axis = at % 3;
    low[axis] = Math.min(low[axis]!, positions[at]!);
    high[axis] = Math.max(high[axis]!, positions[at]!);
  }
  const extent = Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!);
  const steps = extent > 0 ? 1_000_000 / extent : 0;
  const places = new Int32Array(positions.length);
  for (let at = 0; at < positions.length; at += 1) places[at] = Math.round((positions[at]! - low[at % 3]!) * steps);
  return places;
}

/** Neighbouring places have similar numbers, so they need thorough mixing to spread out. */
function mix(x: number, y: number, z: number): number {
  let hash = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return hash ^ (hash >>> 16);
}

/** Collects numbers without knowing how many there will be. */
export class NumberList<T extends Float32Array | Uint32Array> {
  #data: T;
  #length = 0;
  readonly #create: (length: number) => T;

  constructor(create: (length: number) => T) {
    this.#create = create;
    this.#data = create(0);
  }

  get length(): number {
    return this.#length;
  }

  push(...values: number[]): void {
    this.#reserve(values.length);
    for (const value of values) this.#data[this.#length++] = value;
  }

  /** Copies a whole array, adding `offset` to every number. */
  append(values: ArrayLike<number>, offset = 0): void {
    this.#reserve(values.length);
    for (let index = 0; index < values.length; index += 1) this.#data[this.#length++] = values[index]! + offset;
  }

  toArray(): T {
    return this.#data.slice(0, this.#length) as T;
  }

  #reserve(extra: number): void {
    const needed = this.#length + extra;
    if (needed <= this.#data.length) return;
    const larger = this.#create(Math.max(needed, this.#data.length * 2));
    larger.set(this.#data);
    this.#data = larger;
  }
}

export const floatList = (): NumberList<Float32Array> => new NumberList((length) => new Float32Array(length));
export const indexList = (): NumberList<Uint32Array> => new NumberList((length) => new Uint32Array(length));

/** For parts that share one long list of corners. Gives each part only the ones it uses. */
export function cornerPicker(positions: Float32Array): (indices: Uint32Array) => Mesh {
  const numberIn = new Uint32Array(positions.length / 3);
  const usedBy = new Uint32Array(positions.length / 3);
  let round = 0;
  return (indices) => {
    round += 1;
    const own = floatList();
    const renumbered = indices.map((corner) => {
      if (usedBy[corner] !== round) {
        usedBy[corner] = round;
        numberIn[corner] = own.length / 3;
        own.push(positions[corner * 3]!, positions[corner * 3 + 1]!, positions[corner * 3 + 2]!);
      }
      return numberIn[corner]!;
    });
    return { positions: own.toArray(), indices: renumbered };
  };
}

/** 0, 1, 2, ... for meshes that list every corner of every triangle in turn. */
export function countingIndices(length: number): Uint32Array {
  const indices = new Uint32Array(length);
  for (let index = 0; index < length; index += 1) indices[index] = index;
  return indices;
}
