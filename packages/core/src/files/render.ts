/** Pictures of a model made on the server, with no graphics card, browser or fonts. */
import sharp from "sharp";
import { boundsOf } from "../contract/mesh.js";
import type { MeshDocument, MeshPart } from "../contract/mesh.js";
import { drawReferences } from "./cad/board-labels.js";
import { drawText, fillRect, textHeight, textWidth } from "./cad/lettering.js";
import type { Canvas, Rgb } from "./cad/lettering.js";
import { drawScene, fitFrame, flatPixel } from "./cad/raster.js";
import type { Camera, Frame, Picture } from "./cad/raster.js";
import { buildScene } from "./cad/scene.js";
import type { Scene, Vector } from "./cad/scene.js";

const THUMB = { width: 640, height: 480, fill: 0.86 };
const VIEW = { width: 1280, height: 960, footer: 48 };
const PANEL = { width: 640, height: 456, label: 40, side: 92, bottom: 48 };

const PAPER: Rgb = [246, 245, 241];
const FOOTER: Rgb = [233, 231, 224];
const RULE: Rgb = [205, 203, 195];
const INK: Rgb = [38, 42, 40];
const QUIET: Rgb = [105, 110, 106];

const FRONT: Camera = { right: [1, 0, 0], up: [0, 0, 1], toward: [0, -1, 0] };
const RIGHT: Camera = { right: [0, 1, 0], up: [0, 0, 1], toward: [1, 0, 0] };
const TOP: Camera = { right: [1, 0, 0], up: [0, 1, 0], toward: [0, 0, 1] };
const BOTTOM: Camera = { right: [-1, 0, 0], up: [0, 1, 0], toward: [0, 0, -1] };

/**
 * Makes two pictures. `thumb` is a 640 x 480 WebP on a transparent background.
 * `view` is a 1280 x 960 PNG with four labelled views and real sizes, for an
 * assistant to study.
 */
export async function renderMesh(document: MeshDocument): Promise<{ thumb: Uint8Array; view: Uint8Array }> {
  const scene = buildScene(document);
  const isBoard = document.parts.some((part) => part.pcb);
  const corner = cornerCamera(scene, isBoard && partsAreBelow(document.parts));
  const thumb = drawScene(scene, corner, fitFrame(scene, corner, THUMB.width, THUMB.height, THUMB.fill));
  const view = drawSheet(document, scene, corner, isBoard);
  const [thumbBytes, viewBytes] = await Promise.all([
    sharp(unmultiply(thumb), { raw: { width: thumb.width, height: thumb.height, channels: 4 } }).webp({ quality: 88, alphaQuality: 95, effort: 4 }).toBuffer(),
    sharp(view.data, { raw: { width: view.width, height: view.height, channels: 3 } }).png({ compressionLevel: 7 }).toBuffer()
  ]);
  return { thumb: new Uint8Array(thumbBytes), view: new Uint8Array(viewBytes) };
}

/** A three-quarter camera: front, right and top at once. Flat things are seen from higher up. */
function cornerCamera({ min, max }: Scene, fromBelow: boolean): Camera {
  const [width, depth, height] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const across = Math.max(Math.hypot(width, depth), 1e-6);
  const flatness = 1 - Math.min(1, height / across / 0.35);
  const turn = (34 * Math.PI) / 180;
  const tilt = ((26 + 24 * flatness) * Math.PI) / 180;
  const flip = (vector: Vector): Vector => (fromBelow ? [-vector[0], vector[1], -vector[2]] : vector);
  return {
    right: flip([Math.cos(turn), Math.sin(turn), 0]),
    up: flip([-Math.sin(turn) * Math.sin(tilt), Math.cos(turn) * Math.sin(tilt), Math.cos(tilt)]),
    toward: flip([Math.sin(turn) * Math.cos(tilt), -Math.cos(turn) * Math.cos(tilt), Math.sin(tilt)]),
    distance: Math.max(Math.hypot(width, depth, height), 1e-6) * 2.6
  };
}

/** True when most footprints sit on the back of the board, so the picture should show that side. */
function partsAreBelow(parts: readonly MeshPart[]): boolean {
  let balance = 0;
  for (const { pcb } of parts) if (pcb?.reference) balance += pcb.side === "bottom" ? 1 : pcb.side === "top" ? -1 : 0;
  return balance > 0;
}

// ---------------------------------------------------------------- the four views

interface Panel {
  label: string;
  camera: Camera;
  /** Model axes across and up the panel, for the written sizes. The corner view has none. */
  axes?: [across: 0 | 1 | 2, up: 0 | 1 | 2];
  /** Which side of a circuit board it shows. */
  side?: "top" | "bottom";
}

function drawSheet(document: MeshDocument, scene: Scene, corner: Camera, isBoard: boolean): Canvas {
  const canvas: Canvas = { width: VIEW.width, height: VIEW.height, data: new Uint8Array(VIEW.width * VIEW.height * 3) };
  fillRect(canvas, 0, 0, VIEW.width, VIEW.height, PAPER);

  // Laid out like a drawing sheet, so the top view lines up with the front view, and the front with the right.
  const panels: Panel[] = [
    { label: "Top", camera: TOP, axes: [0, 1], side: "top" },
    { label: "Three-quarter", camera: corner },
    { label: "Front", camera: FRONT, axes: [0, 2] },
    // A board seen from its edge says little, so its other face takes that place.
    isBoard ? { label: "Bottom", camera: BOTTOM, axes: [0, 1], side: "bottom" } : { label: "Right", camera: RIGHT, axes: [1, 2] }
  ];
  const size = realSize(document);
  const room = { width: PANEL.width - PANEL.side * 2, height: PANEL.height - PANEL.label - PANEL.bottom };
  const scale = Math.min(...panels.flatMap(({ axes }) => (axes ? [room.width / Math.max(size[axes[0]], 1e-6), room.height / Math.max(size[axes[1]], 1e-6)] : [])));

  panels.forEach((panel, index) => {
    const [left, top] = [(index % 2) * PANEL.width, Math.floor(index / 2) * PANEL.height];
    const flat: Frame = { width: PANEL.width, height: PANEL.height, scale, centerX: PANEL.width / 2, centerY: PANEL.label + room.height / 2 };
    const frame = panel.axes ? flat : belowLabel(fitFrame(scene, panel.camera, PANEL.width, PANEL.height - PANEL.label, 0.86));
    paste(canvas, drawScene(scene, panel.camera, frame), left, top);
    drawText(canvas, panel.label, left + 16, top + 14, 2, INK);
    if (!panel.axes) return;
    if (panel.side && isBoard) drawReferences(canvas, document.parts, panel.side, (point) => {
      const [x, y] = flatPixel(scene, panel.camera, flat, point);
      return [left + x, top + y];
    });
    writeSizes(canvas, flat, size[panel.axes[0]], size[panel.axes[1]], left, top);
  });

  fillRect(canvas, PANEL.width - 1, 0, 2, PANEL.height * 2, RULE);
  fillRect(canvas, 0, PANEL.height - 1, VIEW.width, 2, RULE);
  drawFooter(canvas, scale, size);
  return canvas;
}

function belowLabel(frame: Frame): Frame {
  return { ...frame, height: PANEL.height, centerY: frame.centerY + PANEL.label * 0.75 };
}

/** The size to write down. Copper is drawn thicker than it is, so a board is measured without it. */
function realSize({ parts, min, max }: MeshDocument): Vector {
  const boards = parts.filter((part) => part.pcb?.kind === "board");
  const bounds = boards.length ? boundsOf(boards) : { min, max };
  return [bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2]];
}

/** Dimension lines below and to the left of a flat view. */
function writeSizes(canvas: Canvas, frame: Frame, across: number, up: number, left: number, top: number): void {
  const [width, height] = [across * frame.scale, up * frame.scale];
  const [startX, endX] = [left + frame.centerX - width / 2, left + frame.centerX + width / 2];
  const [startY, endY] = [top + frame.centerY - height / 2, top + frame.centerY + height / 2];

  const lineY = endY + 14;
  fillRect(canvas, startX, lineY, width, 1, QUIET);
  for (const x of [startX, endX - 1]) fillRect(canvas, x, lineY - 4, 1, 9, QUIET);
  const acrossText = millimetres(across);
  drawText(canvas, acrossText, left + frame.centerX - textWidth(acrossText, 2) / 2, lineY + 9, 2, INK);

  const lineX = startX - 14;
  fillRect(canvas, lineX, startY, 1, height, QUIET);
  for (const y of [startY, endY - 1]) fillRect(canvas, lineX - 4, y, 9, 1, QUIET);
  const upText = millimetres(up);
  drawText(canvas, upText, lineX - 9 - textWidth(upText, 2), top + frame.centerY - textHeight(2) / 2, 2, INK);
}

function drawFooter(canvas: Canvas, scale: number, size: Vector): void {
  const top = VIEW.height - VIEW.footer;
  const textTop = top + (VIEW.footer - textHeight(2)) / 2;
  fillRect(canvas, 0, top, VIEW.width, VIEW.footer, FOOTER);
  drawText(canvas, `${size.map(millimetres).join(" x ")} mm (W x D x H)`, 16, textTop, 2, INK);

  const length = niceLength(150 / scale);
  const label = `${millimetres(length)} mm`;
  const barWidth = length * scale;
  const right = VIEW.width - 16;
  drawText(canvas, label, right - textWidth(label, 2), textTop, 2, INK);
  const barLeft = right - textWidth(label, 2) - 12 - barWidth;
  const barTop = top + VIEW.footer / 2 - 3;
  fillRect(canvas, barLeft, barTop, barWidth, 6, INK);
  fillRect(canvas, barLeft + barWidth / 2, barTop + 1, barWidth / 2 - 1, 4, FOOTER);
  const note = "Flat views share one scale";
  drawText(canvas, note, barLeft - 20 - textWidth(note, 2), textTop, 2, QUIET);
}

/** The longest of 1, 2, 5, 10, 20, 50 ... that fits. */
function niceLength(limit: number): number {
  const power = 10 ** Math.floor(Math.log10(limit));
  return (limit >= power * 5 ? 5 : limit >= power * 2 ? 2 : 1) * power;
}

function millimetres(value: number): string {
  return String(Number(value.toFixed(value < 10 ? 2 : 1)));
}

// ---------------------------------------------------------------- pixels

function paste(canvas: Canvas, { width, height, data }: Picture, left: number, top: number): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const covered = data[from + 3]!;
      if (!covered) continue;
      const to = ((top + y) * canvas.width + left + x) * 3;
      const through = 1 - covered / 255;
      for (let channel = 0; channel < 3; channel += 1) canvas.data[to + channel] = data[from + channel]! + canvas.data[to + channel]! * through;
    }
  }
}

/** Image formats store colour at full strength beside its transparency. */
function unmultiply({ data }: Picture): Uint8Array {
  const output = data.slice();
  for (let at = 0; at < output.length; at += 4) {
    const covered = output[at + 3]!;
    if (!covered || covered === 255) continue;
    for (let channel = 0; channel < 3; channel += 1) output[at + channel] = Math.min(255, Math.round((output[at + channel]! * 255) / covered));
  }
  return output;
}

// ---------------------------------------------------------------- volume

/**
 * The solid volume of the parts together, or null when a part is open or
 * damaged, or is a circuit board, so no honest number can be given.
 */
export function meshVolumeCm3(parts: readonly MeshPart[]): number | null {
  if (!parts.length || parts.some((part) => part.pcb)) return null;
  let total = 0;
  for (const part of parts) {
    const volume = closedVolume(part);
    if (volume === null) return null;
    total += volume;
  }
  return total > 0 ? total / 1000 : null;
}

function closedVolume({ positions, indices }: MeshPart): number | null {
  if (!indices.length || !isClosed(indices, positions.length / 3)) return null;
  // Measured from one corner of the part, so distance from the origin costs no accuracy.
  const [ox, oy, oz] = [positions[0]!, positions[1]!, positions[2]!];
  let volume = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at]! * 3, indices[at + 1]! * 3, indices[at + 2]! * 3];
    const [ax, ay, az] = [positions[a]! - ox, positions[a + 1]! - oy, positions[a + 2]! - oz];
    const [bx, by, bz] = [positions[b]! - ox, positions[b + 1]! - oy, positions[b + 2]! - oz];
    const [cx, cy, cz] = [positions[c]! - ox, positions[c + 1]! - oy, positions[c + 2]! - oz];
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(volume);
}

/** In a closed surface, every edge is walked once in each direction. A few stray edges are forgiven. */
function isClosed(indices: Uint32Array, vertices: number): boolean {
  const size = 2 ** Math.ceil(Math.log2(Math.max(16, indices.length * 1.25)));
  const keys = new Float64Array(size).fill(-1);
  const balance = new Int32Array(size);
  for (let at = 0; at < indices.length; at += 1) {
    const from = indices[at]!;
    const to = indices[at % 3 === 2 ? at - 2 : at + 1]!;
    const [low, high] = from < to ? [from, to] : [to, from];
    const key = low * vertices + high;
    let slot = (Math.imul(low, 0x9e3779b1) ^ Math.imul(high, 0x85ebca77)) >>> 0;
    slot = (slot ^ (slot >>> 15)) & (size - 1);
    while (keys[slot] !== -1 && keys[slot] !== key) slot = (slot + 1) & (size - 1);
    keys[slot] = key;
    balance[slot]! += from < to ? 1 : -1;
  }
  let unmatched = 0;
  for (const value of balance) unmatched += Math.abs(value);
  return unmatched <= indices.length * 0.001;
}
