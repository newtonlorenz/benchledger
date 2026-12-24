/** Draws a scene with plain arithmetic: no graphics card, browser or native window needed. */
import { CREASE_COSINE } from "./scene.js";
import type { Scene, Vector } from "./scene.js";

/** Where the picture is taken from. The three directions are unit length and at right angles. */
export interface Camera {
  right: Vector;
  up: Vector;
  /** From the model to the viewer. */
  toward: Vector;
  /** Distance to the viewer in millimetres. Left out for a flat drawing without perspective. */
  distance?: number;
}

export interface Frame {
  width: number;
  height: number;
  /** Picture pixels per millimetre at the centre of the model. */
  scale: number;
  /** Where the model's centre lands, in pixels from the top left. */
  centerX: number;
  centerY: number;
}

/** Colour with transparency, colour already multiplied by it. Four bytes per pixel. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Each pixel is drawn as four, then averaged, which smooths jagged edges. */
const SAMPLES = 2;
/** About a second of drawing: enough for hundreds of surfaces behind each other across the whole picture. */
const MOST_SAMPLES_DRAWN = 1e9;
const tooManyLayers = (): Error => new Error("This model has too many layers to draw.");

const KEY_LIGHT = unit([-0.62, 0.64, 0.58]);
const FILL_LIGHT = unit([0.75, -0.1, 0.5]);

const LINE = { outline: 0.95, step: 0.9, crease: 0.8, seam: 0.7 } as const;

function unit([x, y, z]: Vector): Vector {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

function middle({ min, max }: Scene): Vector {
  return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
}

/** Where a point in the model lands in a picture without perspective, in pixels from the top left. */
export function flatPixel(scene: Scene, { right, up }: Camera, { scale, centerX, centerY }: Frame, point: Vector): [x: number, y: number] {
  const [cx, cy, cz] = middle(scene);
  const [x, y, z] = [point[0] - cx, point[1] - cy, point[2] - cz];
  return [
    centerX + (x * right[0] + y * right[1] + z * right[2]) * scale,
    centerY - (x * up[0] + y * up[1] + z * up[2]) * scale
  ];
}

/** Flat positions in millimetres from the model's centre, Y up, with nearness as the third number. */
function project(scene: Scene, camera: Camera): Float32Array {
  const { positions } = scene;
  const [cx, cy, cz] = middle(scene);
  const { right, up, toward, distance } = camera;
  const output = new Float32Array(positions.length);
  for (let at = 0; at < positions.length; at += 3) {
    const [x, y, z] = [positions[at]! - cx, positions[at + 1]! - cy, positions[at + 2]! - cz];
    const near = x * toward[0] + y * toward[1] + z * toward[2];
    const zoom = distance === undefined ? 1 : distance / (distance - near);
    output[at] = (x * right[0] + y * right[1] + z * right[2]) * zoom;
    output[at + 1] = (x * up[0] + y * up[1] + z * up[2]) * zoom;
    // This form of nearness changes evenly across a flat face, even with perspective.
    output[at + 2] = near * zoom;
  }
  return output;
}

/** The largest frame that shows the whole model inside the given share of the picture. */
export function fitFrame(scene: Scene, camera: Camera, width: number, height: number, share: number): Frame {
  const points = project(scene, camera);
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let at = 0; at < points.length; at += 3) {
    left = Math.min(left, points[at]!);
    right = Math.max(right, points[at]!);
    bottom = Math.min(bottom, points[at + 1]!);
    top = Math.max(top, points[at + 1]!);
  }
  if (left > right) [left, right, bottom, top] = [0, 0, 0, 0];
  const scale = share * Math.min(width / Math.max(right - left, 1e-6), height / Math.max(top - bottom, 1e-6));
  return { width, height, scale, centerX: width / 2 - ((left + right) / 2) * scale, centerY: height / 2 + ((bottom + top) / 2) * scale };
}

export function drawScene(scene: Scene, camera: Camera, frame: Frame): Picture {
  const width = frame.width * SAMPLES;
  const height = frame.height * SAMPLES;
  const points = project(scene, camera);
  const scale = frame.scale * SAMPLES;
  for (let at = 0; at < points.length; at += 3) {
    points[at] = points[at]! * scale + frame.centerX * SAMPLES;
    points[at + 1] = frame.centerY * SAMPLES - points[at + 1]! * scale;
    // Nearness in sample widths, so a slope of one is 45 degrees.
    points[at + 2] = points[at + 2]! * scale;
  }
  const { faces, depths } = findVisible(scene.indices, points, width, height);
  const normals = faceDirections(scene, camera, points, faces, width);
  const lines = findLines(scene, faces, depths, normals, width, height);
  return blend(scene, faces, normals, lines, width, height);
}

/** How many samples all the triangles together cover at least. The whole model is in the frame, so nothing of it is cut off. */
function leastWork(indices: Uint32Array, points: Float32Array): number {
  let doubled = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at]! * 3, indices[at + 1]! * 3, indices[at + 2]! * 3];
    const [ax, ay] = [points[a]!, points[a + 1]!];
    doubled += Math.abs((points[b]! - ax) * (points[c + 1]! - ay) - (points[b + 1]! - ay) * (points[c]! - ax));
  }
  return doubled / 2;
}

/** For every sample, the nearest triangle (counted from 1, 0 for none) and how near it is. */
function findVisible(indices: Uint32Array, points: Float32Array, width: number, height: number): { faces: Uint32Array; depths: Float32Array } {
  if (leastWork(indices, points) > MOST_SAMPLES_DRAWN) throw tooManyLayers();
  const faces = new Uint32Array(width * height);
  const depths = new Float32Array(width * height).fill(-Infinity);
  let drawn = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const a = indices[at]! * 3;
    const b = indices[at + 1]! * 3;
    const c = indices[at + 2]! * 3;
    const ax = points[a]!;
    const ay = points[a + 1]!;
    const bx = points[b]!;
    const by = points[b + 1]!;
    const cx = points[c]!;
    const cy = points[c + 1]!;
    // Samples sit at the centre of each small square.
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5));
    const right = Math.min(width - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5));
    const bottom = Math.min(height - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    if (left > right || top > bottom) continue;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area === 0) continue;
    if (drawn > MOST_SAMPLES_DRAWN) throw tooManyLayers();

    // Weights of corners b and c at the first sample, and how they change per step.
    const bPerX = (cy - ay) / area;
    const bPerY = (ax - cx) / area;
    const cPerX = (ay - by) / area;
    const cPerY = (bx - ax) / area;
    const startX = left + 0.5 - ax;
    const startY = top + 0.5 - ay;
    let bRow = startX * bPerX + startY * bPerY;
    let cRow = startX * cPerX + startY * cPerY;
    const near = points[a + 2]!;
    const toB = points[b + 2]! - near;
    const toC = points[c + 2]! - near;
    const face = at / 3 + 1;
    for (let y = top; y <= bottom; y += 1) {
      // Long thin triangles cover little of their box, so go straight to the covered part of the row.
      let from = 0;
      let to = right - left;
      if (to > 6) {
        const aRow = 1 - bRow - cRow;
        const aPerX = -bPerX - cPerX;
        from = Math.max(from, firstInside(aRow, aPerX), firstInside(bRow, bPerX), firstInside(cRow, cPerX));
        to = Math.min(to, lastInside(aRow, aPerX, to), lastInside(bRow, bPerX, to), lastInside(cRow, cPerX, to));
      }
      drawn += 1 + Math.max(0, to - from);
      let bWeight = bRow + from * bPerX;
      let cWeight = cRow + from * cPerX;
      for (let sample = y * width + left + from, last = y * width + left + to; sample <= last; sample += 1) {
        if (bWeight >= -1e-6 && cWeight >= -1e-6 && bWeight + cWeight <= 1.000001) {
          const depth = near + bWeight * toB + cWeight * toC;
          if (depth > depths[sample]!) {
            depths[sample] = depth;
            faces[sample] = face;
          }
        }
        bWeight += bPerX;
        cWeight += cPerX;
      }
      bRow += bPerY;
      cRow += cPerY;
    }
  }
  return { faces, depths };
}

/** The first and last steps along a row where a corner's weight is not negative, with one step to spare. */
function firstInside(weight: number, perStep: number): number {
  return perStep > 0 ? Math.ceil(-weight / perStep) - 1 : 0;
}

function lastInside(weight: number, perStep: number, last: number): number {
  return perStep < 0 ? Math.floor(-weight / perStep) + 1 : last;
}

/**
 * The direction of the visible surface at every sample, as seen by the viewer:
 * right, up, toward. Surfaces seen from behind are turned round, so files with
 * inside-out triangles still look right.
 */
function faceDirections(scene: Scene, { right, up, toward }: Camera, points: Float32Array, faces: Uint32Array, width: number): Float32Array {
  const { indices, normals } = scene;
  const output = new Float32Array(faces.length * 3);
  for (let sample = 0; sample < faces.length; sample += 1) {
    const face = faces[sample]!;
    if (!face) continue;
    const first = (face - 1) * 3;
    const a = indices[first]! * 3;
    const b = indices[first + 1]! * 3;
    const c = indices[first + 2]! * 3;
    const [ax, ay] = [points[a]!, points[a + 1]!];
    const [ux, uy, vx, vy] = [points[b]! - ax, points[b + 1]! - ay, points[c]! - ax, points[c + 1]! - ay];
    const area = ux * vy - uy * vx;
    const [px, py] = [(sample % width) + 0.5 - ax, Math.floor(sample / width) + 0.5 - ay];
    const bWeight = (px * vy - py * vx) / area;
    const cWeight = (ux * py - uy * px) / area;
    const aWeight = 1 - bWeight - cWeight;
    const corner = first * 3;
    const nx = normals[corner]! * aWeight + normals[corner + 3]! * bWeight + normals[corner + 6]! * cWeight;
    const ny = normals[corner + 1]! * aWeight + normals[corner + 4]! * bWeight + normals[corner + 7]! * cWeight;
    const nz = normals[corner + 2]! * aWeight + normals[corner + 5]! * bWeight + normals[corner + 8]! * cWeight;
    // Pixel rows run downwards, so a triangle facing the viewer has a negative area here.
    const facing = (area > 0 ? -1 : 1) / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    output[sample * 3] = (nx * right[0] + ny * right[1] + nz * right[2]) * facing;
    output[sample * 3 + 1] = (nx * up[0] + ny * up[1] + nz * up[2]) * facing;
    output[sample * 3 + 2] = (nx * toward[0] + ny * toward[1] + nz * toward[2]) * facing;
  }
  return output;
}

/**
 * How strongly to draw a line at each sample, 0 to 255. Lines go where a
 * technical drawing has them: the outline, steps in depth, sharp edges, and
 * seams between parts of the same colour.
 */
function findLines({ owners, parts }: Scene, faces: Uint32Array, depths: Float32Array, normals: Float32Array, width: number, height: number): Uint8Array {
  const lines = new Uint8Array(faces.length);
  /** Marks samples from one place in one direction, only while they belong to the model. */
  const mark = (sample: number, step: number, count: number, strength: number): void => {
    for (let done = 0; done < count; done += 1, sample += step) {
      if (sample < 0 || sample >= faces.length || !faces[sample]) return;
      lines[sample] = Math.max(lines[sample]!, strength * 255);
    }
  };
  const compare = (here: number, step: number, axis: 0 | 1): void => {
    const there = here + step;
    const [a, b] = [faces[here]!, faces[there]!];
    if (a === b) return;
    if (!a) return mark(there, step, 3, LINE.outline);
    if (!b) return mark(here, -step, 3, LINE.outline);
    const [partA, partB] = [owners[a - 1]!, owners[b - 1]!];
    if (parts[partA]!.isFilm || parts[partB]!.isFilm) return;

    // A step in depth is a change that neither surface's own slope explains.
    const change = depths[there]! - depths[here]!;
    const sign = axis === 0 ? -1 : 1;
    const slopeA = (sign * normals[here * 3 + axis]!) / Math.max(0.05, normals[here * 3 + 2]!);
    const slopeB = (sign * normals[there * 3 + axis]!) / Math.max(0.05, normals[there * 3 + 2]!);
    const gentle = Math.min(Math.abs(slopeA), Math.abs(slopeB));
    if (Math.min(Math.abs(change - slopeA), Math.abs(change - slopeB)) > 3 + gentle * 3) {
      // The line belongs to the nearer surface.
      return change > 0 ? mark(there, step, 3, LINE.step) : mark(here, -step, 3, LINE.step);
    }
    const turn = normals[here * 3]! * normals[there * 3]! + normals[here * 3 + 1]! * normals[there * 3 + 1]! + normals[here * 3 + 2]! * normals[there * 3 + 2]!;
    if (turn < CREASE_COSINE) mark(here, step, 3, LINE.crease);
    else if (partA !== partB && isSimilar(parts[partA]!.color, parts[partB]!.color)) mark(here, step, 2, LINE.seam);
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sample = y * width + x;
      if (x + 1 < width) compare(sample, 1, 0);
      if (y + 1 < height) compare(sample, width, 1);
    }
  }
  return lines;
}

function isSimilar(a: Vector, b: Vector): boolean {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.12;
}

/** Lights each sample, lays the lines over it, and averages the samples of each pixel. */
function blend({ owners, parts }: Scene, faces: Uint32Array, normals: Float32Array, lines: Uint8Array, width: number, height: number): Picture {
  const [outWidth, outHeight] = [width / SAMPLES, height / SAMPLES];
  const data = new Uint8Array(outWidth * outHeight * 4);
  const share = 1 / (SAMPLES * SAMPLES);
  for (let y = 0; y < outHeight; y += 1) {
    for (let x = 0; x < outWidth; x += 1) {
      let [red, green, blue, covered] = [0, 0, 0, 0];
      for (let part = 0; part < SAMPLES * SAMPLES; part += 1) {
        const sample = (y * SAMPLES + Math.floor(part / SAMPLES)) * width + x * SAMPLES + (part % SAMPLES);
        const face = faces[sample]!;
        if (!face) continue;
        const { color, line } = parts[owners[face - 1]!]!;
        const [nx, ny, nz] = [normals[sample * 3]!, normals[sample * 3 + 1]!, normals[sample * 3 + 2]!];
        // The light wraps a little past the edge of its reach, so round parts have no hard shadow line.
        const reach = Math.max(0, (nx * KEY_LIGHT[0] + ny * KEY_LIGHT[1] + nz * KEY_LIGHT[2] + 0.4) / 1.4);
        const key = reach * Math.sqrt(reach);
        const fill = Math.max(0, nx * FILL_LIGHT[0] + ny * FILL_LIGHT[1] + nz * FILL_LIGHT[2]);
        const light = 0.27 + 0.07 * ny + 0.79 * key + 0.1 * fill;
        const ink = lines[sample]! / 255;
        red += toScreen((color[0] * light) * (1 - ink) + line[0] * ink);
        green += toScreen((color[1] * light) * (1 - ink) + line[1] * ink);
        blue += toScreen((color[2] * light) * (1 - ink) + line[2] * ink);
        covered += 1;
      }
      const at = (y * outWidth + x) * 4;
      data[at] = red * share;
      data[at + 1] = green * share;
      data[at + 2] = blue * share;
      data[at + 3] = covered * share * 255;
    }
  }
  return { width: outWidth, height: outHeight, data };
}

const SCREEN_STEPS = 4_096;
const SCREEN_VALUES = Uint8Array.from({ length: SCREEN_STEPS + 1 }, (_, step) => {
  const value = step / SCREEN_STEPS;
  return Math.round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055));
});

/** Linear light to an 8-bit screen value. */
function toScreen(value: number): number {
  return SCREEN_VALUES[Math.min(SCREEN_STEPS, Math.max(0, Math.round(value * SCREEN_STEPS)))]!;
}
