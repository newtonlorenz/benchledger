/** What is under the finger, and the exact spot a person probably meant. */
import { cross, dot, minus } from "./views.js";
import type { Box, Vector } from "./views.js";
import type { Surface } from "./surface.js";

/** Distance along `ray` to the nearest triangle, or null. `accept` can turn down spots that are cut away. */
export function hitDistance({ positions, indices }: Surface, from: Vector, ray: Vector, accept?: (distance: number) => boolean): number | null {
  const [ox, oy, oz] = from;
  const [dx, dy, dz] = ray;
  let nearest = Infinity;
  for (let at = 0; at < indices.length; at += 3) {
    const a = indices[at]! * 3;
    const b = indices[at + 1]! * 3;
    const c = indices[at + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const ux = positions[b]! - ax, uy = positions[b + 1]! - ay, uz = positions[b + 2]! - az;
    const vx = positions[c]! - ax, vy = positions[c + 1]! - ay, vz = positions[c + 2]! - az;
    const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
    const slope = ux * px + uy * py + uz * pz;
    if (slope > -1e-12 && slope < 1e-12) continue;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) / slope;
    if (u < 0 || u > 1) continue;
    const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
    const v = (dx * qx + dy * qy + dz * qz) / slope;
    if (v < 0 || u + v > 1) continue;
    const distance = (vx * qx + vy * qy + vz * qz) / slope;
    if (distance > 0 && distance < nearest && (!accept || accept(distance))) nearest = distance;
  }
  return nearest === Infinity ? null : nearest;
}

/** Whether a ray comes near a box at all, which spares looking at every triangle in it. */
export function crossesBox({ min, max }: Box, from: Vector, ray: Vector): boolean {
  let [near, far] = [0, Infinity];
  for (const axis of [0, 1, 2] as const) {
    if (Math.abs(ray[axis]) < 1e-12) {
      if (from[axis] < min[axis] || from[axis] > max[axis]) return false;
      continue;
    }
    const [one, two] = [(min[axis] - from[axis]) / ray[axis], (max[axis] - from[axis]) / ray[axis]];
    near = Math.max(near, Math.min(one, two));
    far = Math.min(far, Math.max(one, two));
  }
  return near <= far;
}

/** A spot worth measuring from: a corner, or the middle of a round hole or boss. */
export interface Spot {
  at: Vector;
  kind: "corner" | "centre";
  /** Across the circle, in millimetres. */
  across?: number;
  /** The way through the circle, one long. */
  axis?: Vector;
}

/** A turn in an edge has to be at least this sharp to be a corner. */
const TURN = Math.cos((28 * Math.PI) / 180);

export function spotsOf(positions: Float32Array, edges: Uint32Array): Spot[] {
  const joined = new Map<number, number[]>();
  const join = (from: number, to: number): void => void (joined.get(from)?.push(to) ?? joined.set(from, [to]));
  for (let at = 0; at < edges.length; at += 2) {
    join(edges[at]!, edges[at + 1]!);
    join(edges[at + 1]!, edges[at]!);
  }
  const point = (corner: number): Vector => [positions[corner * 3]!, positions[corner * 3 + 1]!, positions[corner * 3 + 2]!];
  const spots: Spot[] = [];
  const round = new Set<number>();
  const walked = new Set<number>();
  for (const begin of joined.keys()) {
    if (walked.has(begin)) continue;
    const loop = loopFrom(begin, joined);
    for (const corner of loop ?? [begin]) walked.add(corner);
    const circle = loop && circleThrough(loop.map(point));
    if (!circle) continue;
    spots.push(circle);
    for (const corner of loop) round.add(corner);
  }
  for (const [corner, others] of joined) {
    if (round.has(corner)) continue;
    if (others.length === 2 && straightness(point(others[0]!), point(corner), point(others[1]!)) > TURN) continue;
    spots.push({ at: point(corner), kind: "corner" });
  }
  return spots;
}

/** The closed line of edges through a corner, if it never branches. */
function loopFrom(begin: number, joined: ReadonlyMap<number, readonly number[]>): number[] | null {
  const loop = [begin];
  let before = begin;
  let here = joined.get(begin)![0]!;
  while (here !== begin) {
    const next = joined.get(here)!;
    if (next.length !== 2) return null;
    loop.push(here);
    [before, here] = [here, next[0] === before ? next[1]! : next[0]!];
  }
  return joined.get(begin)!.length === 2 ? loop : null;
}

function circleThrough(points: readonly Vector[]): Spot | null {
  // A hexagon is a nut. Eight sides and up is somebody's idea of round.
  if (points.length < 8) return null;
  // Three points well apart settle the circle, however unevenly the rest are spread along it.
  const centre = circumcentre(points[0]!, points[Math.floor(points.length / 3)]!, points[Math.floor((points.length * 2) / 3)]!);
  if (!centre) return null;
  const reach = points.map((point) => Math.hypot(point[0] - centre.at[0], point[1] - centre.at[1], point[2] - centre.at[2]));
  const [least, most] = [Math.min(...reach), Math.max(...reach)];
  return most > 0 && least / most > 0.97 ? { ...centre, kind: "centre", across: most * 2 } : null;
}

/** Material starts where the circle ends, so it is a hole or a pocket, and not a peg. */
export function isHole(surface: Surface, { at, across = 0, axis }: Omit<Spot, "kind">): boolean {
  if (!axis) return false;
  const side = cross(axis, Math.abs(axis[0]) < 0.6 ? [1, 0, 0] : [0, 1, 0]);
  const reach = across / 2 / Math.hypot(...side);
  /** `out` is 1 on the circle itself. `way` is a little above or below it. */
  const solidAt = (out: number, way: number): boolean => isInside(surface, at.map((middle, n) => middle + out * reach * side[n]! + way * across * axis[n]!) as Vector);
  return [0.01, -0.01].some((way) => solidAt(1.03, way) && !solidAt(0.9, way));
}

/** From inside something solid, every way out goes through an odd number of faces. */
function isInside(surface: Surface, from: Vector): boolean {
  let faces = 0;
  hitDistance(surface, from, [0.3517, 0.4871, 0.7994], () => {
    faces += 1;
    return false;
  });
  return faces % 2 === 1;
}

function circumcentre(a: Vector, b: Vector, c: Vector): { at: Vector; axis: Vector } | null {
  const [u, v]: [Vector, Vector] = [minus(b, a), minus(c, a)];
  const w = cross(u, v);
  const scale = 2 * dot(w, w);
  if (scale < 1e-12) return null;
  const [one, two] = [cross(w, u), cross(v, w)];
  const [uu, vv] = [dot(u, u), dot(v, v)];
  return { at: [0, 1, 2].map((n) => a[n]! + (vv * one[n]! + uu * two[n]!) / scale) as Vector, axis: w.map((part) => part / Math.hypot(...w)) as Vector };
}

function straightness(a: Vector, b: Vector, c: Vector): number {
  const [one, two] = [minus(b, a), minus(c, b)];
  return dot(one, two) / (Math.hypot(...one) * Math.hypot(...two) || 1);
}

/**
 * The spot closest to the finger on the screen, unless something solid is in front of it.
 * `place` says where a spot is on the screen and how far away; `hit` is how far the surface under the finger is.
 */
export function nearestSpot<T extends Spot>(spots: Iterable<T>, place: (spot: T) => { x: number; y: number; away: number } | null, finger: { x: number; y: number }, reach: number, hit: number, slack: number): T | null {
  let [best, closest]: [T | null, number] = [null, reach];
  for (const spot of spots) {
    const on = place(spot);
    if (!on || on.away > hit + slack) continue;
    const distance = Math.hypot(on.x - finger.x, on.y - finger.y);
    if (distance < closest) [best, closest] = [spot, distance];
  }
  return best;
}

/** How far apart two points are, and along each direction. */
export function measure(a: Vector, b: Vector): { distance: number; along: Vector } {
  const along = minus(b, a).map(Math.abs) as Vector;
  return { distance: Math.hypot(...along), along };
}
