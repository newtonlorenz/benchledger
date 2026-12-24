/** Flat shapes on a board. X runs right and Y runs down, as in KiCad; every size is in millimetres. */
import { refuse } from "./limits.js";
import { childOf, childrenOf, pointOf, textOf } from "./kicad-source.js";
import type { Expression, Point } from "./kicad-source.js";

/** Where a round shape made of straight lines may cut inside the true curve. */
const CURVE_ERROR_MM = 0.015;
const MAX_RADIUS_MM = 10_000;

export function isSamePoint(a: Point, b: Point, tolerance = 0.0001): boolean {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < tolerance;
}

export function areaOf(polygon: readonly Point[]): number {
  let twice = 0;
  polygon.forEach(([x, y], index) => {
    const [nextX, nextY] = polygon[(index + 1) % polygon.length]!;
    twice += x * nextY - nextX * y;
  });
  return Math.abs(twice / 2);
}

export function contains(polygon: readonly Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let index = 0, before = polygon.length - 1; index < polygon.length; before = index, index += 1) {
    const a = polygon[index]!;
    const b = polygon[before]!;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function boxOf(points: readonly Point[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [x, y] of points) {
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x);
    box.bottom = Math.max(box.bottom, y);
  }
  return box;
}

export function boxesTouch(a: Box, b: Box): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

/** Turns a point by a KiCad angle (degrees, anticlockwise on screen), then moves it. */
export function place([x, y]: Point, origin: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [origin[0] + x * cos + y * sin, origin[1] - x * sin + y * cos];
}

/** Steps for a quarter turn: few for a small via, more for a large round board. */
function quarterSteps(radius: number): number {
  const step = Math.acos(Math.max(0, 1 - CURVE_ERROR_MM / Math.max(radius, CURVE_ERROR_MM * 2))) * 2;
  return Math.min(24, Math.max(2, Math.ceil(Math.PI / 2 / step)));
}

export function circle([x, y]: Point, radius: number): Point[] {
  if (!(radius > 0) || radius > MAX_RADIUS_MM) refuse("This KiCad board has a circle with no real size. Correct it in KiCad and save again.");
  const steps = quarterSteps(radius) * 4;
  return Array.from({ length: steps }, (_, index) => {
    const angle = (index * 2 * Math.PI) / steps;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });
}

/** A rectangle around the origin with rounded corners. The largest radius gives a circle or a slot. */
export function roundedRectangle(width: number, height: number, radius: number): Point[] {
  if (!(width > 0) || !(height > 0) || !(radius >= 0) || radius > Math.min(width, height) / 2 + 1e-8) {
    refuse("This KiCad board has a pad or drill with no real size. Correct it in KiCad and save again.");
  }
  const [x, y] = [width / 2, height / 2];
  if (radius === 0) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  const steps = quarterSteps(radius);
  const points: Point[] = [];
  for (let corner = 0; corner < 4; corner += 1) {
    const centreX = (corner === 0 || corner === 3 ? 1 : -1) * (x - radius);
    const centreY = (corner < 2 ? 1 : -1) * (y - radius);
    for (let step = 0; step <= steps; step += 1) {
      const angle = ((corner + step / steps) * Math.PI) / 2;
      const next: Point = [centreX + radius * Math.cos(angle), centreY + radius * Math.sin(angle)];
      if (!points.length || !isSamePoint(next, points.at(-1)!)) points.push(next);
    }
  }
  if (isSamePoint(points[0]!, points.at(-1)!)) points.pop();
  return points;
}

/** The outline of a line drawn with a round pen. */
export function penStroke(from: Point, to: Point, width: number): Point[] {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const degrees = (-Math.atan2(dy, dx) * 180) / Math.PI;
  return roundedRectangle(Math.hypot(dx, dy) + width, width, width / 2).map((point) => place(point, middle, degrees));
}

/** The points along an arc given by its start, middle and end. */
export function arcPoints(source: Expression): Point[] {
  const [start, mid, end] = [pointOf(childOf(source, "start")), pointOf(childOf(source, "mid")), pointOf(childOf(source, "end"))];
  const cross = 2 * (start[0] * (mid[1] - end[1]) + mid[0] * (end[1] - start[1]) + end[0] * (start[1] - mid[1]));
  if (Math.abs(cross) < 1e-8) refuse("This KiCad board has an arc whose three points lie on a line. Redraw it in KiCad and save again.");
  const square = ([x, y]: Point): number => x * x + y * y;
  const centre: Point = [
    (square(start) * (mid[1] - end[1]) + square(mid) * (end[1] - start[1]) + square(end) * (start[1] - mid[1])) / cross,
    (square(start) * (end[0] - mid[0]) + square(mid) * (start[0] - end[0]) + square(end) * (mid[0] - start[0])) / cross
  ];
  const radius = Math.hypot(start[0] - centre[0], start[1] - centre[1]);
  if (radius > MAX_RADIUS_MM) refuse("This KiCad board has an arc that is almost straight. Draw it as a line and save again.");

  const turn = 2 * Math.PI;
  const angleOf = ([x, y]: Point): number => Math.atan2(y - centre[1], x - centre[0]);
  const first = angleOf(start);
  const toMid = (angleOf(mid) - first + turn) % turn;
  const toEnd = (angleOf(end) - first + turn) % turn;
  const sweep = toMid < toEnd ? toEnd : toEnd - turn;
  const steps = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 48)));
  const points = Array.from({ length: steps + 1 }, (_, index): Point => {
    const angle = first + (sweep * index) / steps;
    return [centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)];
  });
  // Use the written end points, so neighbouring lines still meet exactly.
  points[0] = start;
  points[steps] = end;
  return points;
}

/** The points along a drawn line, arc, rectangle, circle or polygon. Closed shapes end where they start. */
export function graphicPoints(source: Expression): Point[] {
  const kind = textOf(source[0]).replace(/^(?:gr|fp)_/u, "");
  const closed = (points: Point[]): Point[] => [...points, points[0]!];
  if (kind === "line") return [pointOf(childOf(source, "start")), pointOf(childOf(source, "end"))];
  if (kind === "arc") return arcPoints(source);
  if (kind === "rect") {
    const [a, b] = [pointOf(childOf(source, "start")), pointOf(childOf(source, "end"))];
    return closed([a, [b[0], a[1]], b, [a[0], b[1]]]);
  }
  if (kind === "circle") {
    const [centre, edge] = [pointOf(childOf(source, "center")), pointOf(childOf(source, "end"))];
    return closed(circle(centre, Math.hypot(edge[0] - centre[0], edge[1] - centre[1])));
  }
  if (kind === "poly") {
    const points = childrenOf(childOf(source, "pts"), "xy").map(pointOf);
    if (points.length < 3) refuse("This KiCad board has a polygon with fewer than three corners. Correct it in KiCad and save again.");
    return closed(points);
  }
  return refuse("This KiCad board uses a kind of outline the viewer cannot read. Export it as STEP or GLB instead.");
}
