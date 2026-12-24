/**
 * Draws a KiCad board from its source: board, copper, pads and footprint
 * outlines. This is a picture of what the file declares. It does not fill
 * zones, open component models or check the design.
 */
import polygonClipping from "polygon-clipping";
import { ShapeUtils, Vector2 } from "three";
import type { FileMeta } from "../../contract/entities.js";
import type { PcbPartInfo } from "../../contract/mesh.js";
import { BOARD_COLORS } from "./colors.js";
import { checkContours, readOutline } from "./kicad-outline.js";
import { arcPoints, boxOf, boxesTouch, circle, contains, graphicPoints, penStroke, place, roundedRectangle } from "./kicad-shapes.js";
import type { Box } from "./kicad-shapes.js";
import { childOf, childrenOf, layerOf, numberOf, parseBoardSource, pointOf, textOf } from "./kicad-source.js";
import type { Expression, Point } from "./kicad-source.js";
import { MAX_BOARD_BYTES, MAX_TRIANGLES, refuse, refuseSize } from "./limits.js";
import { cleanName } from "./names.js";
import { floatList, indexList } from "./parts.js";
import type { RawPart } from "./parts.js";

type Side = "top" | "bottom";
type Board = NonNullable<FileMeta["board"]>;

const OLDEST_VERSION = 20210101;
const NEWEST_VERSION = 20260206;
const MAX_THICKNESS_MM = 20;
const MAX_DRILLS = 5_000;
const MAX_FEATURES = 40_000;
const MAX_LINE_WIDTH_MM = 100;
/** Above these counts, footprints share parts so the whole board stays within the part limit. */
const MAX_WITH_OWN_PADS = 300;
const MAX_WITH_OWN_OUTLINE = 900;

/** Copper and print are far thinner than this in reality. The gaps stop surfaces flickering. */
const FILM_MM = 0.025;
const COPPER_GAP_MM = 0.015;
const OUTLINE_GAP_MM = 0.06;

export interface BoardResult {
  parts: RawPart[];
  warnings: string[];
  board: Board;
}

export function readBoard(bytes: Uint8Array): BoardResult {
  if (bytes.length > MAX_BOARD_BYTES) refuseSize("This KiCad board is larger than 20 MB. Export it as STEP or GLB instead.");
  const root = parseBoardSource(decode(bytes));
  const version = textOf(childOf(root, "version")[1]);
  if (!/^\d{8}$/u.test(version) || Number(version) < OLDEST_VERSION || Number(version) > NEWEST_VERSION || childrenOf(root, "module").length) {
    refuse("This board was saved by a KiCad version the viewer does not know. Save it in KiCad 6 to 10, or export it as STEP or GLB.");
  }
  const thickness = numberOf(childOf(childOf(root, "general"), "thickness")[1]);
  if (!(thickness > 0) || thickness > MAX_THICKNESS_MM) refuse("This KiCad board has no usable thickness. Set it in Board Setup and save again.");
  return new BoardDrawing(root, thickness).draw();
}

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return refuse("This KiCad board is not readable text. Save it again in KiCad.");
  }
}

interface Layer {
  part: Omit<RawPart, "positions" | "indices">;
  positions: ReturnType<typeof floatList>;
  indices: ReturnType<typeof indexList>;
}

interface Film {
  layer: Layer;
  shape: Point[];
  bottom: number;
}

interface Footprint {
  source: Expression;
  index: number;
  origin: Point;
  angle: number;
  side: Side;
  label: string;
  info: Pick<PcbPartInfo, "reference" | "value" | "footprint">;
}

class BoardDrawing {
  readonly #root: Expression;
  readonly #thickness: number;
  readonly #outer: Point[];
  readonly #cutouts: Point[][];
  readonly #edgeBoxes: Box[];
  readonly #layers = new Map<string, Layer>();
  readonly #drills: Point[][] = [];
  /** Copper waits until every drill is known, because holes are cut through it. */
  readonly #copper: Film[] = [];
  readonly #warnings = new Set<string>();
  #features = 0;
  #triangles = 0;

  constructor(root: Expression, thickness: number) {
    this.#root = root;
    this.#thickness = thickness;
    const { outer, cutouts } = readOutline(root);
    this.#outer = outer;
    this.#cutouts = cutouts;
    this.#edgeBoxes = [outer, ...cutouts].flatMap((contour) => contour.map((point, index) => boxOf([point, contour[(index + 1) % contour.length]!])));
  }

  draw(): BoardResult {
    const board = this.#layer("pcb-board", { name: "Board", group: "Board", color: BOARD_COLORS.board, pcb: { kind: "board", side: "both" } });
    const footprints = childrenOf(this.#root, "footprint").map(readFootprint);
    for (const footprint of footprints) {
      this.#drawOutline(footprint, footprints.length);
      this.#drawPads(footprint, footprints.length);
    }
    this.#drawTracks();
    this.#drawVias();
    this.#noteOmissions(footprints);
    checkContours(this.#outer, [...this.#cutouts, ...this.#drills]);
    this.#emitCopper();
    this.#extrude(board, this.#outer, [...this.#cutouts, ...this.#drills], 0, this.#thickness);

    const box = boxOf(this.#outer);
    const warnings = [...this.#warnings];
    return {
      parts: [...this.#layers.values()].map(({ part, positions, indices }) => ({ ...part, positions: positions.toArray(), indices: indices.toArray() })),
      warnings,
      board: {
        size: { x: round(box.right - box.left), y: round(box.bottom - box.top) },
        thicknessMm: this.#thickness,
        footprints: footprints.length,
        holes: this.#drills.length,
        components: footprints
          .filter(({ info }) => info.reference)
          .map(({ info, side }) => ({ reference: info.reference!, value: info.value ?? null, side }))
          .sort((a, b) => a.reference.localeCompare(b.reference, "en", { numeric: true })),
        warnings
      }
    };
  }

  #layer(id: string, part: Omit<Layer["part"], "id">): Layer {
    let layer = this.#layers.get(id);
    if (!layer) {
      layer = { part: { id, ...part }, positions: floatList(), indices: indexList() };
      this.#layers.set(id, layer);
    }
    return layer;
  }

  #copperLayer(side: Side): Layer {
    return this.#layer(`pcb-copper-${side}`, { name: `${sideName(side)} copper`, group: "Copper", color: BOARD_COLORS.copper, pcb: { kind: "copper", side } });
  }

  // -------------------------------------------------------------- features

  #drawOutline(footprint: Footprint, total: number): void {
    const { source, index, origin, angle, side, label, info } = footprint;
    const lines = outlineGraphics(source);
    if (!lines.length) return;
    const layer = total <= MAX_WITH_OWN_OUTLINE
      ? this.#layer(`pcb-footprint-${index}`, { name: `${label} outline`, group: "Footprints", color: BOARD_COLORS.outline, pcb: { kind: "footprint", side, ...info } })
      : this.#layer(`pcb-footprints-${side}`, { name: `${sideName(side)} footprint outlines`, group: "Footprints", color: BOARD_COLORS.outline, pcb: { kind: "footprint", side } });
    const bottom = side === "top" ? this.#thickness + OUTLINE_GAP_MM : -OUTLINE_GAP_MM - FILM_MM;
    for (const line of lines) {
      const width = numberOf(childOf(childOf(line, "stroke"), "width")[1] ?? childOf(line, "width")[1], 0) || 0.15;
      for (const shape of strokes(graphicPoints(line).map((point) => place(point, origin, angle)), width)) {
        this.#countFeature();
        this.#extrude(layer, shape, [], bottom, bottom + FILM_MM);
      }
    }
  }

  #drawPads(footprint: Footprint, total: number): void {
    const { source, index, origin, angle, label, info } = footprint;
    for (const pad of childrenOf(source, "pad")) {
      const at = childOf(pad, "at");
      const centre = place(pointOf(at), origin, angle);
      const padAngle = numberOf(at[3], 0);
      const drill = this.#drillPad(pad, centre, padAngle);
      if (pad[2] === "np_thru_hole") continue;
      const outline = this.#padShape(pad);
      if (!outline) continue;
      const shape = outline.map((point) => place(point, centre, padAngle));
      if (drill?.some((point) => !contains(shape, point))) refuse("This KiCad board has a drill that is larger than its pad. Correct it, or export the board as STEP or GLB.");
      const copperLayers = childOf(pad, "layers").slice(1);
      for (const side of ["top", "bottom"] as const) {
        if (!copperLayers.includes("*.Cu") && !copperLayers.includes(side === "top" ? "F.Cu" : "B.Cu")) continue;
        const layer = total <= MAX_WITH_OWN_PADS
          ? this.#layer(`pcb-pads-${index}-${side}`, { name: `${label} ${sideName(side).toLowerCase()} pads`, group: "Copper", color: BOARD_COLORS.copper, pcb: { kind: "copper", side, ...info } })
          : this.#copperLayer(side);
        this.#addCopper(layer, shape, side);
      }
    }
  }

  #drillPad(pad: Expression, centre: Point, angle: number): Point[] | undefined {
    const drill = childOf(pad, "drill");
    const oval = drill[1] === "oval";
    const size = drill[oval ? 2 : 1];
    // A pad can carry only `(drill (offset ...))`, which moves the copper but drills nothing.
    if (typeof size !== "string") return undefined;
    const offset = childOf(drill, "offset");
    if (offset.length && pointOf(offset).some((value) => value !== 0)) refuse("This KiCad board has pads whose drill is off centre, which the viewer cannot draw. Export it as STEP or GLB instead.");
    const width = numberOf(size);
    const height = oval ? numberOf(drill[3], width) : width;
    const hole = roundedRectangle(width, height, Math.min(width, height) / 2).map((point) => place(point, centre, angle));
    this.#addDrill(hole);
    return hole;
  }

  /** The pad's shape around its own centre, or null when it cannot be drawn truthfully. */
  #padShape(pad: Expression): Point[] | null {
    const kind = textOf(pad[3]);
    const [width, height] = pointOf(childOf(pad, "size"));
    if (childOf(pad, "remove_unused_layers")[1] === "yes") {
      this.#warnings.add("Some pads may show copper on layers that KiCad will remove when it makes the board files.");
    }
    if (!["circle", "rect", "oval", "roundrect"].includes(kind) || childOf(pad, "chamfer_ratio").length) {
      this.#warnings.add("Pads with custom, trapezoid or chamfered shapes are not shown. Export STEP or GLB to see them.");
      return null;
    }
    if (kind === "circle" && width !== height) refuse("This KiCad board has a round pad with two different sizes. Correct it in KiCad and save again.");
    const shorter = Math.min(width, height);
    const radius = kind === "rect" ? 0 : kind === "roundrect" ? shorter * numberOf(childOf(pad, "roundrect_rratio")[1]) : shorter / 2;
    return roundedRectangle(width, height, radius);
  }

  #drawTracks(): void {
    for (const track of [...childrenOf(this.#root, "segment"), ...childrenOf(this.#root, "arc")]) {
      const layer = layerOf(track);
      if (layer !== "F.Cu" && layer !== "B.Cu") {
        this.#warnings.add("Tracks on inner layers are not shown.");
        continue;
      }
      const side = layer === "F.Cu" ? "top" : "bottom";
      const points = track[0] === "arc" ? arcPoints(track) : [pointOf(childOf(track, "start")), pointOf(childOf(track, "end"))];
      for (const shape of strokes(points, numberOf(childOf(track, "width")[1]))) this.#addCopper(this.#copperLayer(side), shape, side);
    }
  }

  #drawVias(): void {
    for (const via of childrenOf(this.#root, "via")) {
      if (via.includes("blind") || via.includes("micro")) {
        this.#warnings.add("Blind and micro vias are not shown.");
        continue;
      }
      const centre = pointOf(childOf(via, "at"));
      const radius = numberOf(childOf(via, "size")[1]) / 2;
      const drillRadius = numberOf(childOf(via, "drill")[1]) / 2;
      if (drillRadius >= radius) refuse("This KiCad board has a via whose drill is larger than its copper. Correct it and save again.");
      this.#addDrill(circle(centre, drillRadius));
      for (const side of ["top", "bottom"] as const) this.#addCopper(this.#copperLayer(side), circle(centre, radius), side);
    }
  }

  #noteOmissions(footprints: readonly Footprint[]): void {
    const root = this.#root;
    const drawsNothing = footprints.some(({ source }) => !outlineGraphics(source).length);
    if (footprints.length) this.#warnings.add("Components are shown as outlines and pads. Export STEP or GLB from KiCad to see their bodies.");
    if (drawsNothing) this.#warnings.add("Some footprints have no outline in the file, so only their pads are shown.");
    if (childrenOf(root, "zone").length) this.#warnings.add("Filled copper zones are not shown. Export STEP or GLB from KiCad to see them.");
    if (root.some((value) => Array.isArray(value) && textOf(value[0]).startsWith("gr_") && layerOf(value).endsWith(".Cu"))) {
      this.#warnings.add("Drawings and text on copper layers are not shown.");
    }
    this.#warnings.add("This is a picture of the board, not a design check. Run the checks in KiCad before you make it.");
  }

  // -------------------------------------------------------------- geometry

  #countFeature(): void {
    this.#features += 1;
    if (this.#features > MAX_FEATURES) refuseSize("This KiCad board has more than 40,000 pads and tracks. Export it as STEP or GLB instead.");
  }

  #addDrill(hole: Point[]): void {
    if (this.#drills.length >= MAX_DRILLS) refuseSize("This KiCad board has more than 5,000 drilled holes. Export it as STEP or GLB instead.");
    if (hole.some((point) => !contains(this.#outer, point) || this.#cutouts.some((cutout) => contains(cutout, point)))) {
      refuse("This KiCad board has a hole that crosses its edge, which the viewer cannot draw. Export it as STEP or GLB instead.");
    }
    this.#drills.push(hole);
  }

  #addCopper(layer: Layer, shape: Point[], side: Side): void {
    this.#countFeature();
    this.#copper.push({ layer, shape, bottom: side === "top" ? this.#thickness + COPPER_GAP_MM : -COPPER_GAP_MM - FILM_MM });
  }

  #emitCopper(): void {
    const drillBoxes = this.#drills.map(boxOf);
    for (const { layer, shape, bottom } of this.#copper) {
      const box = boxOf(shape);
      const holes = this.#drills.filter((_, index) => boxesTouch(box, drillBoxes[index]!));
      for (const [outline, ...cuts] of this.#cutCopper(shape, box, holes)) this.#extrude(layer, outline!, cuts, bottom, bottom + FILM_MM);
    }
  }

  /** Cuts copper to the board edge and opens the drilled holes in it. */
  #cutCopper(shape: Point[], box: Box, holes: Point[][]): Point[][][] {
    const nearEdge = this.#edgeBoxes.some((edge) => boxesTouch(edge, box));
    if (!nearEdge) {
      const [point] = shape as [Point];
      if (!contains(this.#outer, point) || this.#cutouts.some((cutout) => contains(cutout, point))) return [];
      // These shapes are convex, so a hole whose corners are all inside is wholly inside.
      if (holes.every((hole) => hole.every((corner) => contains(shape, corner)))) return [[shape, ...holes]];
    }
    try {
      const clipped = nearEdge ? polygonClipping.intersection([shape], [this.#outer, ...this.#cutouts]) : [[shape]];
      const cut = holes.length ? polygonClipping.difference(clipped, ...holes.map((hole) => [hole])) : clipped;
      return cut.map((polygon) => polygon.map(openRing));
    } catch {
      this.#warnings.add("Some copper could not be cut to shape and is not shown.");
      return [];
    }
  }

  /** Adds a flat solid with straight sides. Board Y points down, so it is flipped to face up. */
  #extrude(layer: Layer, outline: Point[], holes: readonly Point[][], bottom: number, top: number): void {
    const contours = [upright(outline, false), ...holes.map((hole) => upright(hole, true))];
    const faces = ShapeUtils.triangulateShape(contours[0]!, contours.slice(1));
    const corners = contours.flat();
    this.#triangles += faces.length * 2 + corners.length * 2;
    if (this.#triangles > MAX_TRIANGLES) refuseSize("This KiCad board needs more than 2 million triangles. Export a simpler board as STEP or GLB.");

    const { positions, indices } = layer;
    const lower = positions.length / 3;
    const upper = lower + corners.length;
    for (const height of [bottom, top]) for (const { x, y } of corners) positions.push(x, y, height);
    for (const [a, b, c] of faces as [number, number, number][]) {
      indices.push(upper + a, upper + b, upper + c, lower + a, lower + c, lower + b);
    }
    let start = 0;
    for (const { length } of contours) {
      for (let index = 0; index < length; index += 1) {
        const [here, next] = [start + index, start + ((index + 1) % length)];
        indices.push(lower + here, lower + next, upper + next, lower + here, upper + next, upper + here);
      }
      start += length;
    }
  }
}

function readFootprint(source: Expression, index: number): Footprint {
  const at = childOf(source, "at");
  const read = (key: "Reference" | "Value"): string => cleanName(
    childrenOf(source, "property").find((property) => property[1] === key)?.[2]
      ?? childrenOf(source, "fp_text").find((text) => text[1] === key.toLowerCase())?.[2],
    ""
  );
  const [reference, value, footprint] = [read("Reference"), read("Value"), cleanName(source[1], "")];
  return {
    source,
    index,
    origin: pointOf(at),
    angle: numberOf(at[3], 0),
    side: layerOf(source) === "B.Cu" ? "bottom" : "top",
    label: reference || `Footprint ${index + 1}`,
    info: { ...(reference && { reference }), ...(value && { value }), ...(footprint && { footprint }) }
  };
}

/** The best drawing of a component's body: the fabrication layer, then the courtyard, then the printed outline. */
function outlineGraphics(footprint: Expression): Expression[] {
  const drawings = footprint.filter((value): value is Expression => Array.isArray(value) && /^fp_(?:line|rect|circle|arc|poly)$/u.test(textOf(value[0])));
  for (const layer of [".Fab", ".CrtYd", ".SilkS"]) {
    const found = drawings.filter((drawing) => layerOf(drawing).endsWith(layer));
    if (found.length) return found;
  }
  return [];
}

function strokes(points: readonly Point[], width: number): Point[][] {
  if (!(width > 0) || width > MAX_LINE_WIDTH_MM) refuse("This KiCad board has a line with no real width. Correct it in KiCad and save again.");
  return points.slice(1).flatMap((point, index) => {
    const before = points[index]!;
    return Math.hypot(point[0] - before[0], point[1] - before[1]) < 1e-8 ? [] : [penStroke(before, point, width)];
  });
}

/** Mirrors a contour to Y up and gives it the direction the walls need: outlines anticlockwise, holes clockwise. */
function upright(contour: readonly Point[], isHole: boolean): Vector2[] {
  const points = contour.map(([x, y]) => new Vector2(x, -y));
  return ShapeUtils.isClockWise(points) === isHole ? points : points.reverse();
}

/** The clipping library repeats the first point at the end. */
function openRing(ring: Point[]): Point[] {
  return ring.slice(0, -1);
}

function sideName(side: Side): string {
  return side === "top" ? "Front" : "Back";
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
