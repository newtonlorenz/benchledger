/** Flat outlines and the few operations that combine them. Millimetres, anticlockwise. */
import polygonClipping from "polygon-clipping";

export type Point = [x: number, y: number];
export type Ring = Point[];
/** Separate pieces, each an outline followed by its holes. */
export type Region = Ring[][];

const TURN = Math.PI * 2;
/** Everything sits on one fine grid, so shapes that should touch do touch. */
const GRID = 10_000;
const onGrid = (value: number): number => Math.round(value * GRID) / GRID;

export function circle(x: number, y: number, radius: number, steps = 40): Region {
  return [[Array.from({ length: steps }, (_, step): Point => {
    const angle = ((step + 0.5) * TURN) / steps;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  })]];
}

export function rectangle(left: number, bottom: number, right: number, top: number): Region {
  return [[[[left, bottom], [right, bottom], [right, top], [left, top]]]];
}

/** A rectangle around a centre, with round corners. A radius of half the width makes a slot. */
export function rounded(x: number, y: number, width: number, depth: number, radius: number, steps = 8): Region {
  const r = Math.max(0.01, Math.min(radius, width / 2 - 0.001, depth / 2 - 0.001));
  const ring: Ring = [];
  for (let corner = 0; corner < 4; corner += 1) {
    const centreX = x + (corner === 0 || corner === 3 ? 1 : -1) * (width / 2 - r);
    const centreY = y + (corner < 2 ? 1 : -1) * (depth / 2 - r);
    for (let step = 0; step <= steps; step += 1) {
      const angle = ((corner + step / steps) * Math.PI) / 2;
      ring.push([centreX + r * Math.cos(angle), centreY + r * Math.sin(angle)]);
    }
  }
  return [[ring]];
}

/** Turns a region about the origin, then moves it. */
export function placed(region: Region, x: number, y: number, degrees = 0): Region {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return region.map((piece) => piece.map((ring) => ring.map(([px, py]): Point => [x + px * cos - py * sin, y + px * sin + py * cos])));
}

const tidy = (region: Region): Region => region.map((piece) => piece.map((ring) => ring.map(([x, y]): Point => [onGrid(x), onGrid(y)])));

export function signedArea(ring: Ring): number {
  let twice = 0;
  for (let at = 0; at < ring.length; at += 1) {
    const [a, b] = [ring[at]!, ring[(at + 1) % ring.length]!];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  return twice / 2;
}

/** The clipping library repeats the first point and promises nothing about direction. */
function clean(region: Region): Region {
  return region.flatMap((piece) => {
    const rings = piece.map((ring) => ring.slice(0, -1).map(([x, y]): Point => [onGrid(x), onGrid(y)]).filter(([x, y], at, all) => {
      const before = all[(at + all.length - 1) % all.length]!;
      return x !== before[0] || y !== before[1];
    }));
    const solid = rings.filter((ring, at) => ring.length > 2 && Math.abs(signedArea(ring)) > 1e-4 || at === 0);
    if (Math.abs(signedArea(solid[0]!)) < 1e-4) return [];
    return [solid.map((ring, at) => (signedArea(ring) > 0 === (at === 0) ? ring : ring.toReversed()))];
  });
}

export function join(...regions: Region[]): Region {
  const [first, ...rest] = regions.map(tidy);
  return first ? clean(polygonClipping.union(first, ...rest) as Region) : [];
}

export function cut(from: Region, ...away: Region[]): Region {
  return from.length ? clean(polygonClipping.difference(tidy(from), ...away.map(tidy)) as Region) : [];
}

export function overlap(first: Region, ...rest: Region[]): Region {
  return clean(polygonClipping.intersection(tidy(first), ...rest.map(tidy)) as Region);
}
