/** Turns loose Edge.Cuts lines into closed contours, and refuses shapes that could be drawn wrongly. */
import { refuse, refuseSize } from "./limits.js";
import { areaOf, boxOf, boxesTouch, contains, graphicPoints, isSamePoint } from "./kicad-shapes.js";
import { childrenOf, layerOf } from "./kicad-source.js";
import type { Expression, Point } from "./kicad-source.js";

const MAX_EDGES = 5_000;
const MAX_CONTOUR_POINTS = 10_000;
const MAX_COMPARISONS = 60_000_000;
/** KiCad itself accepts tiny gaps between outline segments. */
const JOIN_TOLERANCE_MM = 0.005;

export interface Outline {
  outer: Point[];
  cutouts: Point[][];
}

export function readOutline(root: Expression): Outline {
  const edges = root.filter((value): value is Expression => Array.isArray(value) && layerOf(value) === "Edge.Cuts");
  if (!edges.length) refuse("This KiCad board has no outline. Draw one on the Edge.Cuts layer and save it again.");
  if (edges.length > MAX_EDGES) refuseSize("This KiCad board outline has more than 5,000 pieces. Simplify it, or export the board as STEP or GLB.");
  const insideFootprint = childrenOf(root, "footprint").some((footprint) => footprint.some((value) => Array.isArray(value) && layerOf(value) === "Edge.Cuts"));
  if (insideFootprint) refuse("Part of this board outline is inside a footprint, which the viewer cannot read. Export the board as STEP or GLB instead.");

  const [outer, ...cutouts] = joinEdges(edges.map(graphicPoints)).sort((a, b) => areaOf(b) - areaOf(a));
  if (!outer) return refuse("This KiCad board has no closed outline. Close the gaps on Edge.Cuts and save it again.");
  checkContours(outer, cutouts);
  if (areaOf(outer) < 0.01 || cutouts.some((cutout) => cutout.some((point) => !contains(outer, point)))) {
    refuse("This file holds more than one board. Save each board on its own, or export them as STEP or GLB.");
  }
  return { outer, cutouts };
}

function joinEdges(edges: Point[][]): Point[][] {
  const loose = [...edges];
  const loops: Point[][] = [];
  const meets = (a: Point, b: Point): boolean => isSamePoint(a, b, JOIN_TOLERANCE_MM);
  while (loose.length) {
    const loop = [...loose.shift()!];
    while (!meets(loop[0]!, loop.at(-1)!)) {
      const end = loop.at(-1)!;
      const matches = loose.flatMap((edge, index) => (meets(edge[0]!, end) || meets(edge.at(-1)!, end) ? [index] : []));
      if (matches.length !== 1) refuse("This KiCad board outline has gaps or branches. Close it on the Edge.Cuts layer and save it again.");
      const next = loose.splice(matches[0]!, 1)[0]!;
      loop.push(...(meets(next[0]!, end) ? next : next.toReversed()).slice(1));
      if (loop.length > MAX_CONTOUR_POINTS) refuseSize("This KiCad board outline is too detailed. Simplify it, or export the board as STEP or GLB.");
    }
    loop.pop();
    if (loop.length < 3) refuse("This KiCad board outline has no area. Correct it on the Edge.Cuts layer and save it again.");
    loops.push(loop);
  }
  return loops;
}

/**
 * Refuses contours that cross themselves or each other. The triangulation
 * accepts some of them silently and would draw a board that does not exist.
 */
export function checkContours(outer: Point[], holes: readonly Point[][]): void {
  let comparisons = 0;
  const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => {
    comparisons += 1;
    if (comparisons > MAX_COMPARISONS) refuseSize("This KiCad board outline is too detailed to check. Simplify it, or export the board as STEP or GLB.");
    return segmentsMeet(a, b, c, d);
  };

  const contours = [outer, ...holes];
  for (const contour of contours) {
    const count = contour.length;
    for (let index = 0; index < count; index += 1) {
      const [start, end] = [contour[index]!, contour[(index + 1) % count]!];
      if (isSamePoint(start, end)) refuse("This KiCad board outline has an edge with no length. Remove it and save again.");
      for (let other = index + 2; other < count; other += 1) {
        const isNeighbour = index === 0 && other === count - 1;
        if (!isNeighbour && crosses(start, end, contour[other]!, contour[(other + 1) % count]!)) {
          refuse("This KiCad board outline crosses itself. Correct it on the Edge.Cuts layer and save it again.");
        }
      }
    }
  }

  const boxes = contours.map(boxOf);
  for (let first = 0; first < contours.length; first += 1) {
    for (let second = first + 1; second < contours.length; second += 1) {
      if (!boxesTouch(boxes[first]!, boxes[second]!)) continue;
      const [a, b] = [contours[first]!, contours[second]!];
      if (first > 0 && (contains(a, b[0]!) || contains(b, a[0]!))) {
        refuse("This KiCad board has holes or cutouts inside each other. Correct them, or export the board as STEP or GLB.");
      }
      const touching = a.some((start, index) => {
        const end = a[(index + 1) % a.length]!;
        if (!boxesTouch(boxOf([start, end]), boxes[second]!)) return false;
        return b.some((other, at) => crosses(start, end, other, b[(at + 1) % b.length]!));
      });
      if (touching) refuse("This KiCad board has holes or cutouts that touch each other or the edge. Correct them, or export the board as STEP or GLB.");
    }
  }
}

function segmentsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  const [abc, abd, cda, cdb] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
  if (abc * abd < 0 && cda * cdb < 0) return true;
  return isOnSegment(a, b, c, abc) || isOnSegment(a, b, d, abd) || isOnSegment(c, d, a, cda) || isOnSegment(c, d, b, cdb);
}

function side(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function isOnSegment(a: Point, b: Point, [x, y]: Point, distance: number): boolean {
  const slack = 1e-8;
  return Math.abs(distance) < slack
    && x >= Math.min(a[0], b[0]) - slack && x <= Math.max(a[0], b[0]) + slack
    && y >= Math.min(a[1], b[1]) - slack && y <= Math.max(a[1], b[1]) + slack;
}
