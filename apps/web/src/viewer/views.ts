/** Where to look from, how far away to stand, and how big a mat to put under the object. Plain numbers, no graphics. */
export type Vector = [x: number, y: number, z: number];
export interface Box {
  min: Vector;
  max: Vector;
}

export const sizeOf = ({ min, max }: Box): Vector => [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
export const middleOf = ({ min, max }: Box): Vector => [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
export const minus = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vector): Vector => {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** The box around several boxes, each moved a little. */
export function boxAround(boxes: readonly { box: Box; move?: Vector }[]): Box {
  const around: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const { box, move = [0, 0, 0] } of boxes) {
    for (const axis of [0, 1, 2] as const) {
      around.min[axis] = Math.min(around.min[axis], box.min[axis] + move[axis]!);
      around.max[axis] = Math.max(around.max[axis], box.max[axis] + move[axis]!);
    }
  }
  return boxes.length ? around : { min: [0, 0, 0], max: [1, 1, 1] };
}

/**
 * How far `before` has to move to lie on top of `after`. Shapes that share any space stay where their files
 * put them: a hole that sits 2 mm further left is part of what changed. Null when nothing has to move.
 */
export function shiftOnto(before: Box, after: Box): Vector | null {
  if ([0, 1, 2].every((axis) => before.min[axis]! < after.max[axis]! && before.max[axis]! > after.min[axis]!)) return null;
  const [x, y] = minus(middleOf(after), middleOf(before));
  return [x, y, after.min[2] - before.min[2]];
}

/**
 * From where to look so that something of `before` shows. A deeper rim is out of sight behind a lid seen from
 * above, so then the view goes to the nearest corner where it sticks out. Otherwise `toward` stays as it is.
 */
export function towardChange(before: Box, after: Box, toward: Vector): Vector {
  const shows = (way: Vector): number => [0, 1, 2].reduce((sum, axis) => sum + Math.max(0, way[axis]! > 0 ? before.max[axis]! - after.max[axis]! : after.min[axis]! - before.min[axis]!), 0);
  const least = Math.hypot(...sizeOf(after)) / 500;
  if (shows(toward) > least) return toward;
  const flips: Vector[] = [[-1, 1, 1], [1, -1, 1], [1, 1, -1]];
  const best = flips.map((flip) => toward.map((value, axis) => value * flip[axis]!) as Vector).sort((a, b) => shows(b) - shows(a))[0]!;
  return shows(best) > least ? best : toward;
}

export const VIEWS = { corner: "From the corner", top: "Top", front: "Front", right: "Right", back: "Back", left: "Left", under: "Underneath" } as const;
export type ViewName = keyof typeof VIEWS;

/** From the object towards the eye. Straight down leans a hair to the front, so the front stays at the bottom of the picture. */
const TOWARD: Record<Exclude<ViewName, "corner">, Vector> = { top: [0, -1e-4, 1], front: [0, -1, 0], right: [1, 0, 0], back: [0, 1, 0], left: [-1, 0, 0], under: [0, -1e-4, -1] };

export function towardEye(view: ViewName, [width, depth, height]: Vector): Vector {
  if (view !== "corner") return unit(TOWARD[view]);
  // The same corner as the still pictures, so opening one feels like picking it up. Flat things are seen from higher up.
  const flatness = 1 - Math.min(1, height / Math.max(Math.hypot(width, depth), 1e-6) / 0.35);
  const turn = (34 * Math.PI) / 180;
  const tilt = ((26 + 24 * flatness) * Math.PI) / 180;
  return [Math.sin(turn) * Math.cos(tilt), -Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)];
}

export const cornersOf = ({ min, max }: Box): Vector[] => [0, 1, 2, 3, 4, 5, 6, 7].map((corner) => [corner & 1 ? max[0] : min[0], corner & 2 ? max[1] : min[1], corner & 4 ? max[2] : min[2]]);

/** The way a shape is as big as it is: its box, and the spots that reach furthest out. */
export interface Extent {
  box: Box;
  tips: readonly Vector[];
}

/** Six sides, twelve edges and eight corners: the ways in which a shape can reach out. */
const WAYS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z): Vector => [x, y, z]))).filter((way) => way.some(Boolean));

/** The spots of a shape that decide whether it fits in the picture. A box around it has corners where nothing is. */
export function tipsOf(positions: ArrayLike<number>): Vector[] {
  const furthest = WAYS.map(() => -Infinity);
  const tips = WAYS.map((): Vector => [0, 0, 0]);
  for (let at = 0; at < positions.length; at += 3) {
    const [x, y, z] = [positions[at]!, positions[at + 1]!, positions[at + 2]!];
    for (let way = 0; way < WAYS.length; way += 1) {
      const [a, b, c] = WAYS[way]!;
      const reach = a * x + b * y + c * z;
      if (reach > furthest[way]!) {
        furthest[way] = reach;
        tips[way] = [x, y, z];
      }
    }
  }
  return tips;
}

/**
 * Where to stand and what to look at, so that looking along `toward` all of it is in the picture, in the middle,
 * and fills `share` of it. Each spot has to lie between the four edges of the picture, which is a line of sums.
 */
export function standFor({ box, tips }: Extent, toward: Vector, fovDegrees: number, aspect: number, share = 0.88): { target: Vector; distance: number } {
  const right = unit(cross([0, 0, 1], toward));
  const up = cross(toward, right);
  const tall = Math.tan((fovDegrees * Math.PI) / 360) * share;
  const wide = tall * aspect;
  const most = (way: Vector, slope: number): number => Math.max(...tips.map((tip) => dot(tip, way) + slope * dot(tip, toward)));
  const [east, west] = [most(right, wide), most(minus([0, 0, 0], right), wide)];
  const [north, south] = [most(up, tall), most(minus([0, 0, 0], up), tall)];
  const depth = dot(middleOf(box), toward);
  const [across, above] = [(east - west) / 2, (north - south) / 2];
  return {
    target: [0, 1, 2].map((axis) => right[axis]! * across + up[axis]! * above + toward[axis]! * depth) as Vector,
    distance: Math.max((east + west) / (2 * wide) - depth, (north + south) / (2 * tall) - depth, 0.1)
  };
}

export interface MatSize {
  /** Front left corner. The object's own front left corner lands on a heavy line, so its size can be read off the mat. */
  x: number;
  y: number;
  width: number;
  depth: number;
  /** Millimetres between fine lines. Heavy ones are five apart. */
  step: number;
}

export function matUnder(box: Box): MatSize {
  const [width, depth, height] = sizeOf(box);
  const largest = Math.max(width, depth, height / 2);
  // Ten millimetres, like the real thing, unless that would be one square or a fog of them.
  const step = largest < 12 ? 1 : largest <= 800 ? 10 : largest <= 8000 ? 100 : 1000;
  const heavy = step * 5;
  const margin = Math.max(1, Math.round((largest * 0.3) / heavy)) * heavy;
  const round = (length: number): number => Math.ceil((length + margin * 2) / heavy - 1e-6) * heavy;
  return { x: box.min[0] - margin, y: box.min[1] - margin, width: round(width), depth: round(depth), step };
}

export type CutFrom = "top" | "front" | "right" | "back" | "left";
/** Which way each side lies: the axis, and whether it is the far end of it. */
const SIDE: Record<CutFrom, { axis: 0 | 1 | 2; high: boolean }> = { top: { axis: 2, high: true }, front: { axis: 1, high: false }, right: { axis: 0, high: true }, back: { axis: 1, high: true }, left: { axis: 0, high: false } };

/** The two sides that can be seen from there, and the one to cut from so that the inside shows at once. */
export function facing([x, y, z]: Vector): { from: CutFrom; sides: readonly [CutFrom, CutFrom] } {
  const sides = [y > 0 ? "back" : "front", x < 0 ? "left" : "right"] as const;
  // From the top a lid or a post beside it is cut first, so only somebody who looks straight down gets that.
  return { from: z > 0.95 ? "top" : Math.abs(y) >= Math.abs(x) ? sides[0] : sides[1], sides };
}

export interface CutPlane {
  /** What is kept is on the side this points to. */
  normal: Vector;
  constant: number;
  /** Millimetres: height above the mat for a cut from the top, otherwise how far in it goes. */
  at: number;
}

/** `share` is how much is taken away, from 0 (whole) to 1 (nothing left). */
export function cutPlane(from: CutFrom, share: number, { min, max }: Box): CutPlane {
  const { axis, high } = SIDE[from];
  const length = max[axis] - min[axis];
  const edge = high ? max[axis] - length * share : min[axis] + length * share;
  const normal: Vector = [0, 0, 0];
  normal[axis] = high ? -1 : 1;
  return { normal, constant: high ? edge : -edge, at: from === "top" ? edge - min[2] : length * share };
}

export const isCutOff = ({ normal, constant }: CutPlane, point: Vector): boolean => dot(normal, point) + constant < -1e-4;
