/** Writes R1, U2 and so on beside the components in a flat picture of a board. */
import { boundsOf } from "../../contract/mesh.js";
import type { MeshPart } from "../../contract/mesh.js";
import { drawText, fillRect, textHeight, textWidth } from "./lettering.js";
import type { Canvas, Rgb } from "./lettering.js";
import type { Vector } from "./scene.js";

interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Place = [left: number, top: number];

const LETTERS: Rgb = [250, 249, 242];
const BACKING: Rgb = [22, 74, 55];
const MAX_LABELS = 200;

export function drawReferences(canvas: Canvas, parts: readonly MeshPart[], side: "top" | "bottom", toPixel: (point: Vector) => [number, number]): void {
  const components = componentAreas(parts, side, toPixel);
  if (components.size > MAX_LABELS) return;
  // Large letters when every one of them fits, small letters on a crowded board.
  const large = placeLabels(components, 2);
  const size = large.size === components.size ? 2 : 1;
  for (const [reference, { left, top, width, height }] of size === 2 ? large : placeLabels(components, 1)) {
    fillRect(canvas, left, top, width, height, BACKING);
    drawText(canvas, reference, left + size, top + size, size, LETTERS);
  }
}

function placeLabels(components: ReadonlyMap<string, Area>, size: number): Map<string, Area> {
  const taken = [...components.values()];
  const middle = taken.reduce((sum, { top, height }) => sum + top + height / 2, 0) / taken.length;
  const labels = new Map<string, Area>();
  for (const [reference, area] of components) {
    const place = findSpace(reference, size, area, taken.filter((other) => other !== area), area.top + area.height / 2 > middle + 1);
    if (!place) continue;
    taken.push(place);
    labels.set(reference, place);
  }
  return labels;
}

/** The space each component covers. Its outline is best; its pads will do. */
function componentAreas(parts: readonly MeshPart[], side: "top" | "bottom", toPixel: (point: Vector) => [number, number]): Map<string, Area> {
  const areas = new Map<string, Area>();
  for (const kind of ["footprint", "copper"] as const) {
    for (const part of parts) {
      const reference = part.pcb?.reference;
      if (!reference || part.pcb?.kind !== kind || part.pcb.side !== side || areas.has(reference)) continue;
      const { min, max } = boundsOf([part]);
      const [ax, ay] = toPixel(min);
      const [bx, by] = toPixel(max);
      areas.set(reference, { left: Math.min(ax, bx), top: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) });
    }
  }
  return areas;
}

/**
 * Inside the component when there is room, otherwise beside it, otherwise
 * nowhere. Labels go towards the nearest edge of the board, away from the tracks.
 */
function findSpace(text: string, size: number, area: Area, taken: readonly Area[], belowFirst: boolean): Area | null {
  const [width, height] = [textWidth(text, size) + size * 2, textHeight(size) + size * 2];
  const [centreX, centreY] = [area.left + (area.width - width) / 2, area.top + (area.height - height) / 2];
  const gap = 2;
  const inside: Place = [centreX, centreY];
  const above: Place = [centreX, area.top - height - gap];
  const below: Place = [centreX, area.top + area.height + gap];
  const beside: Place[] = [[area.left + area.width + gap, centreY], [area.left - width - gap, centreY]];
  const fitsInside = width + 4 <= area.width && height + 4 <= area.height;
  const places = [...(fitsInside ? [inside] : []), ...(belowFirst ? [below, above] : [above, below]), ...beside];
  for (const [left, top] of places) {
    const place = { left, top, width, height };
    if (!taken.some((other) => overlaps(place, other))) return place;
  }
  return null;
}

function overlaps(a: Area, b: Area): boolean {
  return a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
}
