/**
 * A very small modeller, enough to draw parts that look designed.
 *
 * A part is a list of features that add or remove material. Each feature knows
 * its outline at any height, so the part can be cut into slices, combined slice
 * by slice, and skinned. Fillets and sideways holes are outlines that change
 * with height.
 */
import { ShapeUtils, Vector2 } from "three";
import { cut, join, rectangle, rounded, signedArea } from "./flat.js";
import type { Point, Region, Ring } from "./flat.js";

export interface Feature {
  /** Heights where the outline starts, stops or bends. */
  levels: readonly number[];
  /** The outline at height z. */
  at(z: number): Region;
}

export interface Shape {
  positions: Float32Array;
  indices: Uint32Array;
}

type Step = readonly [how: "add" | "cut", feature: Feature];

// ---------------------------------------------------------------- features

export function prism(region: Region, bottom: number, top: number): Feature {
  return { levels: [bottom, top], at: () => region };
}

const FILLET_STEPS = 5;

/** An upright block whose outline may shrink at the bottom and top: `edge` is the fillet radius. */
export function softened(outline: (inset: number) => Region, bottom: number, top: number, edge: { bottom?: number; top?: number }): Feature {
  const { bottom: low = 0, top: high = 0 } = edge;
  const bend = (radius: number): number[] => (radius ? Array.from({ length: FILLET_STEPS + 1 }, (_, step) => radius * (1 - Math.cos((step / FILLET_STEPS) * (Math.PI / 2)))) : [0]);
  const inset = (radius: number, height: number): number => (height >= radius ? 0 : radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - height) ** 2)));
  return {
    levels: [...bend(low).map((height) => bottom + height), ...bend(high).map((height) => top - height)],
    at: (z) => outline(Math.max(inset(low, z - bottom), inset(high, top - z)))
  };
}

/** An outline that changes evenly between two heights: cones, countersinks, chamfers. */
export function tapered(outline: (share: number) => Region, bottom: number, top: number, steps = 1): Feature {
  return { levels: Array.from({ length: steps + 1 }, (_, step) => bottom + ((top - bottom) * step) / steps), at: (z) => outline((z - bottom) / (top - bottom)) };
}

/** A round-ended opening or peg running sideways, along x or along y. Equal width and height make a round one. */
export function sideways(axis: "x" | "y", across: number, z: number, width: number, height: number, from: number, to: number, corner = Math.min(width, height) / 2, steps = 6): Feature {
  const r = Math.min(corner, height / 2, width / 2);
  // Angles start half a step in, so the lowest and highest edges are short flats rather than points.
  const bends = Array.from({ length: steps }, (_, step) => ((step + 0.5) / steps) * (Math.PI / 2));
  const straight = height / 2 - r;
  const halfWidths = bends.map((angle): Point => [straight + r * Math.sin(angle), width / 2 - r + r * Math.cos(angle)]);
  const half = (distance: number): number => {
    const d = Math.abs(distance);
    let before: Point = [0, halfWidths[0]![1]];
    for (const next of halfWidths) {
      if (d <= next[0]) return before[1] + ((next[1] - before[1]) * (d - before[0])) / Math.max(1e-9, next[0] - before[0]);
      before = next;
    }
    return before[1];
  };
  return {
    levels: halfWidths.flatMap(([distance]) => [z - distance, z + distance]),
    at: (height) => {
      const w = half(height - z);
      return axis === "y" ? rectangle(across - w, from, across + w, to) : rectangle(from, across - w, to, across + w);
    }
  };
}

/** A pocket with a rounded floor edge, as a ball-nose or a bowl cutter leaves it. */
export function pocket(x: number, y: number, width: number, depth: number, radius: number, floor: number, top: number, floorEdge = 0): Feature {
  return softened((inset) => rounded(x, y, width - inset * 2, depth - inset * 2, radius - inset), floor, top, { bottom: floorEdge });
}

// ---------------------------------------------------------------- slicing and skinning

const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4;

export class Part {
  readonly #steps: Step[] = [];
  #last: { outlines: Region[]; region: Region } | null = null;

  add(...features: Feature[]): this {
    for (const feature of features) this.#steps.push(["add", feature]);
    return this;
  }

  cut(...features: Feature[]): this {
    for (const feature of features) this.#steps.push(["cut", feature]);
    return this;
  }

  /** The combined outline at height z, using the features that exist around `middle`. */
  #slice(z: number, middle: number): Region {
    const active = this.#steps.filter(([, { levels }]) => middle > Math.min(...levels) && middle < Math.max(...levels));
    const outlines = active.map(([, feature]) => feature.at(z));
    // Most slices differ from the one before only in height.
    const last = this.#last;
    if (last && last.outlines.length === outlines.length && last.outlines.every((outline, at) => outline === outlines[at])) return last.region;
    let region: Region = [];
    for (let at = 0; at < active.length;) {
      const how = active[at]![0];
      let end = at;
      while (active[end]?.[0] === how) end += 1;
      const group = outlines.slice(at, end);
      region = how === "add" ? join(...(region.length ? [region] : []), ...group) : cut(region, ...group);
      at = end;
    }
    this.#last = { outlines, region };
    return region;
  }

  /** `stopAt` leaves out everything above that height, as a print that was stopped early. */
  build(stopAt = Infinity): Shape {
    const levels = [...this.#steps.flatMap(([, feature]) => [...feature.levels]).filter((level) => level < stopAt), ...(stopAt < Infinity ? [stopAt] : [])]
      .sort((a, b) => a - b).filter((level, at, all) => at === 0 || !same(level, all[at - 1]!));
    const skin = new Skin();
    let below: Region = [];
    for (let at = 0; at < levels.length; at += 1) {
      const [low, high] = [levels[at]!, levels[at + 1]];
      const bottom = high === undefined ? [] : this.#slice(low, (low + high) / 2);
      if (!isSame(below, bottom)) {
        skin.face(cut(below, bottom), low, true);
        skin.face(cut(bottom, below), low, false);
      }
      if (high === undefined) break;
      below = this.#slice(high, (low + high) / 2);
      skin.walls(bottom, below, low, high);
    }
    return skin.finish();
  }
}

const isSame = (a: Region, b: Region): boolean => JSON.stringify(a) === JSON.stringify(b);

type Corner = [x: number, y: number, z: number];

type Panels = Map<string, { from: Point; to: Point; low: number; high: number }>;

/** Collects the triangles of a closed surface. */
class Skin {
  readonly #triangles: [Corner, Corner, Corner][] = [];
  /** Flat wall panels that may still grow taller, by their lower edge. */
  #panels: Panels = new Map();

  face(region: Region, z: number, up: boolean): void {
    for (const [outline, ...holes] of region) {
      const flat = [outline!, ...holes].map((ring) => ring.map(([x, y]) => new Vector2(x, y)));
      const points = flat.flat();
      for (const face of ShapeUtils.triangulateShape(flat[0]!, flat.slice(1)) as [number, number, number][]) {
        const [a, b, c] = face.map((index): Corner => [points[index]!.x, points[index]!.y, z]) as [Corner, Corner, Corner];
        this.#triangles.push(up ? [a, b, c] : [a, c, b]);
      }
    }
  }

  walls(bottom: Region, top: Region, low: number, high: number): void {
    const upper = top.flat();
    const growing = this.#panels;
    this.#panels = new Map();
    for (const ring of bottom.flat()) {
      const partner = partnerOf(ring, upper);
      if (!partner) throw new Error(`A wall between ${low} and ${high} mm has no matching outline above it. Add a level where the outline changes.`);
      upper.splice(upper.indexOf(partner), 1);
      this.#zip(ring, partner, low, high, growing);
    }
    if (upper.length) throw new Error(`An outline appears between ${low} and ${high} mm without a level of its own.`);
    this.#settle(growing);
  }

  #settle(panels: Panels): void {
    for (const { from, to, low, high } of panels.values()) {
      const [a, b, c, d]: Corner[] = [[...from, low], [...to, low], [...to, high], [...from, high]];
      this.#triangles.push([a!, b!, c!], [a!, c!, d!]);
    }
  }

  /** Joins two outlines, walking round both at once. Upright stretches become panels, the rest triangles. */
  #zip(lower: Ring, upper: Ring, low: number, high: number, growing: Panels): void {
    const [i0, j0] = closest(lower, upper);
    const a = (at: number): Corner => [...lower[(at + i0) % lower.length]!, low];
    const b = (at: number): Corner => [...upper[(at + j0) % upper.length]!, high];
    if (lower.length === upper.length) {
      for (let at = 0; at < lower.length; at += 1) {
        const [p, q, r, s] = [a(at), a(at + 1), b(at + 1), b(at)];
        if (p[0] !== s[0] || p[1] !== s[1] || q[0] !== r[0] || q[1] !== r[1]) {
          this.#triangles.push([p, q, r], [p, r, s]);
          continue;
        }
        const key = `${p[0]},${p[1]};${q[0]},${q[1]}`;
        this.#panels.set(key, { from: [p[0], p[1]], to: [q[0], q[1]], low: growing.get(key)?.low ?? low, high });
        growing.delete(key);
      }
      return;
    }
    let [i, j] = [0, 0];
    while (i < lower.length || j < upper.length) {
      const stepLower = j >= upper.length || (i < lower.length && apart(a(i + 1), b(j)) <= apart(a(i), b(j + 1)));
      this.#triangles.push(stepLower ? [a(i), a(i + 1), b(j)] : [a(i), b(j + 1), b(j)]);
      if (stepLower) i += 1;
      else j += 1;
    }
  }

  finish(): Shape {
    this.#settle(this.#panels);
    const ids = new Map<string, number>();
    const corners: Corner[] = [];
    const idOf = (corner: Corner): number => {
      const key = corner.map(places).join();
      let id = ids.get(key);
      if (id === undefined) {
        id = corners.push(corner) - 1;
        ids.set(key, id);
      }
      return id;
    };
    const faces = this.#triangles.map((triangle) => triangle.map(idOf) as Face).filter(([a, b, c]) => a !== b && b !== c && c !== a);
    return { positions: Float32Array.from(corners.flat()), indices: Uint32Array.from(stitch(corners, faces).flat()) };
  }
}

const places = (value: number): number => Math.round(value * 1e4);
const apart = (a: Corner, b: Corner): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function partnerOf(ring: Ring, others: readonly Ring[]): Ring | undefined {
  const area = signedArea(ring);
  const middle = centreOf(ring);
  let best: Ring | undefined;
  let least = Infinity;
  for (const other of others) {
    const otherArea = signedArea(other);
    if (area > 0 !== otherArea > 0) continue;
    const centre = centreOf(other);
    const distance = Math.hypot(centre[0] - middle[0], centre[1] - middle[1]) + Math.abs(Math.sqrt(Math.abs(area)) - Math.sqrt(Math.abs(otherArea)));
    if (distance < least) [least, best] = [distance, other];
  }
  return best;
}

function centreOf(ring: Ring): Point {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** Where to start walking: the best overall fit when both outlines have as many corners, otherwise the nearest pair. */
function closest(a: Ring, b: Ring): [number, number] {
  let best: [number, number] = [0, 0];
  let least = Infinity;
  if (a.length === b.length) {
    for (let turn = 0; turn < b.length; turn += 1) {
      let total = 0;
      for (let at = 0; at < a.length && total < least; at += 1) {
        const [p, q] = [a[at]!, b[(at + turn) % b.length]!];
        total += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      }
      if (total < least) [least, best] = [total, [0, turn]];
    }
    return best;
  }
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      const distance = (a[i]![0] - b[j]![0]) ** 2 + (a[i]![1] - b[j]![1]) ** 2;
      if (distance < least) [least, best] = [distance, [i, j]];
    }
  }
  return best;
}

type Face = [number, number, number];

/** Splits triangles whose edge runs past a corner of a neighbour, so the surface is closed. */
function stitch(corners: readonly Corner[], faces: Face[]): Face[] {
  const key = (a: number, b: number): number => a * corners.length + b;
  let current = faces;
  // One edge of a triangle is split at a time, so three rounds reach all of them.
  for (let round = 0; round < 3; round += 1) {
    const edges = new Set(current.flatMap(([a, b, c]) => [key(a, b), key(b, c), key(c, a)]));
    const isLoose = (from: number, to: number): boolean => !edges.has(key(to, from));
    const sharing = new Map<string, Set<number>>();
    // A corner can only lie on an edge that is level with it or straight above or below it.
    const lines = (id: number): string[] => {
      const [x, y, z] = corners[id]!;
      return [`z${places(z)}`, `${places(x)},${places(y)}`];
    };
    for (const [a, b, c] of current) {
      for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
        if (!isLoose(from, to)) continue;
        for (const id of [from, to]) for (const line of lines(id)) sharing.set(line, (sharing.get(line) ?? new Set()).add(id));
      }
    }
    if (!sharing.size) break;
    const between = (from: number, to: number): number[] => {
      if (!isLoose(from, to)) return [];
      const shared = lines(from).find((line) => lines(to).includes(line));
      return [...(sharing.get(shared ?? "") ?? [])]
        .flatMap((id) => {
          const along = id === from || id === to ? null : distanceAlong(corners[from]!, corners[to]!, corners[id]!);
          return along === null ? [] : [{ id, along }];
        })
        .sort((p, q) => p.along - q.along)
        .map(({ id }) => id);
    };
    current = current.flatMap((face): Face[] => {
      const [a, b, c] = face;
      for (const [from, to, far] of [[a, b, c], [b, c, a], [c, a, b]] as const) {
        const middle = between(from, to).filter((id) => id !== far);
        if (!middle.length) continue;
        const stops = [from, ...middle, to];
        return stops.slice(1).map((stop, at): Face => [stops[at]!, stop, far]);
      }
      return [face];
    });
  }
  return current;
}

/** How far along the line between two corners a point lies, or null when it is not on it, within the width of the grid. */
function distanceAlong(p: Corner, q: Corner, point: Corner): number | null {
  const length = apart(p, q);
  const along = ((point[0] - p[0]) * (q[0] - p[0]) + (point[1] - p[1]) * (q[1] - p[1]) + (point[2] - p[2]) * (q[2] - p[2])) / length;
  if (along <= 1e-4 || along >= length - 1e-4) return null;
  const share = along / length;
  return apart(point, [p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share, p[2] + (q[2] - p[2]) * share]) < 2.5e-4 ? along : null;
}

export function moved(shape: Shape, x: number, y: number, z: number): Shape {
  const positions = shape.positions.slice();
  for (let at = 0; at < positions.length; at += 3) {
    positions[at]! += x;
    positions[at + 1]! += y;
    positions[at + 2]! += z;
  }
  return { positions, indices: shape.indices };
}

/** Cuts triangles up until no edge is longer than `longest`, so that a bent shape bends smoothly. */
export function refined(shape: Shape, longest: number): Shape {
  const corners: Corner[] = [];
  for (let at = 0; at < shape.positions.length; at += 3) corners.push([shape.positions[at]!, shape.positions[at + 1]!, shape.positions[at + 2]!]);
  let faces: Face[] = [];
  for (let at = 0; at < shape.indices.length; at += 3) faces.push([shape.indices[at]!, shape.indices[at + 1]!, shape.indices[at + 2]!]);
  for (let isDone = false; !isDone;) {
    const middles = new Map<string, number>();
    /** Both neighbours of an edge get the same answer, so no gaps open between them. */
    const middle = (from: number, to: number): number | null => {
      const [p, q] = [corners[from]!, corners[to]!];
      if (apart(p, q) <= longest) return null;
      const key = from < to ? `${from},${to}` : `${to},${from}`;
      const known = middles.get(key) ?? corners.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]) - 1;
      middles.set(key, known);
      return known;
    };
    faces = faces.flatMap(([a, b, c]): Face[] => {
      const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
      if (ab !== null && bc !== null && ca !== null) return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
      const ring = [a, ab, b, bc, c, ca].filter((corner) => corner !== null);
      const start = ring.indexOf(ab ?? bc ?? ca ?? a);
      return ring.slice(2).map((_, at): Face => [ring[start]!, ring[(start + at + 1) % ring.length]!, ring[(start + at + 2) % ring.length]!]);
    });
    isDone = middles.size === 0;
  }
  return { positions: Float32Array.from(corners.flat()), indices: Uint32Array.from(faces.flat()) };
}

/** Lays an upright shape down: what pointed up now points along x. */
export function lying(shape: Shape): Shape {
  const positions = shape.positions.slice();
  for (let at = 0; at < positions.length; at += 3) positions.set([shape.positions[at + 2]!, shape.positions[at]!, shape.positions[at + 1]!], at);
  return { positions, indices: shape.indices };
}

/** Tips a shape about a line along x at height zero. */
export function tipped(shape: Shape, degrees: number): Shape {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const positions = shape.positions.slice();
  for (let at = 0; at < positions.length; at += 3) {
    const [y, z] = [shape.positions[at + 1]!, shape.positions[at + 2]!];
    positions[at + 1] = y * cos - z * sin;
    positions[at + 2] = y * sin + z * cos;
  }
  return { positions, indices: shape.indices };
}

/** Puts several shapes into one without uniting them. */
export function together(...shapes: readonly Shape[]): Shape {
  const positions = new Float32Array(shapes.reduce((sum, shape) => sum + shape.positions.length, 0));
  const indices = new Uint32Array(shapes.reduce((sum, shape) => sum + shape.indices.length, 0));
  let [corner, index] = [0, 0];
  for (const shape of shapes) {
    positions.set(shape.positions, corner);
    for (const value of shape.indices) indices[index++] = value + corner / 3;
    corner += shape.positions.length;
  }
  return { positions, indices };
}
