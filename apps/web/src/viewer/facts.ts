/** What was read from a file, in a few words, and how to show it. */
import type { BenchFile, FileKind, SliceFilament } from "@benchledger/core/contract";
import { say } from "../kit/index.js";

const plain = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
export const fine = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

/** "42.35 mm": two decimals, because the second one decides whether it fits. */
export const mm = (value: number): string => `${fine.format(value)} mm`;

/** "92 × 58 × 26 mm", in one piece: a size broken over two lines is hard to read. */
export const sizeWords = (sides: readonly number[]): string => `${sides.map((side) => (side < 10 ? fine : plain).format(side)).join("\u00a0×\u00a0")}\u00a0mm`;

/** "31 g PETG", or "26.5 g PETG and PLA" when several were loaded. */
export function materialWords(filaments: readonly SliceFilament[], grams: number | null): string | null {
  const types = [...new Set(filaments.map((filament) => filament.type).filter(Boolean))].join(" and ");
  if (grams === null) return types || null;
  return `${say.amount(grams, "g")}${types ? ` ${types}` : ""}`;
}

/** Mounting holes and alignment marks are on the board but nobody solders them. */
export const isFitted = (reference: string): boolean => !/^(?:H|MH|FID)[\d-]*$/iu.test(reference);

/** Everything a glance needs: size, time and material, components, pixels or lines. Falls back to the size on disk. */
export function factsOf(file: Pick<BenchFile, "meta" | "analysis" | "size">): string {
  const { model, slice, board, image, text } = file.meta;
  if (file.analysis === "pending") return "Reading the file";
  const facts: (string | null | false | undefined)[] = [];
  if (slice) facts.push(slice.totalMinutes !== null && say.duration(slice.totalMinutes), materialWords(slice.plates.flatMap((plate) => plate.filaments), slice.totalGrams), slice.plates.length > 1 && `${slice.plates.length} plates`);
  else if (board) facts.push(board.size && sizeWords([board.size.x, board.size.y]), say.plural(board.components.filter((component) => isFitted(component.reference)).length || board.footprints, "component"));
  else if (model) facts.push(sizeWords([model.size.x, model.size.y, model.size.z]), model.parts > 1 && `${model.parts} parts`);
  else if (image) facts.push(`${image.width} × ${image.height} pixels`);
  else if (text) facts.push(`${plain.format(text.lines)} ${text.lines === 1 ? "line" : "lines"}`);
  if (file.analysis === "failed" && facts.length === 0) return "Could not be read";
  const said = facts.filter(Boolean).join(", ") || say.fileSize(file.size);
  // A number stays on the same line as what it counts.
  return said.replaceAll(/(\d) /gu, "$1\u00a0");
}

const PICTURES: ReadonlySet<FileKind> = new Set(["image", "model", "slice", "board"]);

/** Things you could put on the mat, as opposed to papers. A file still being read keeps the place it will probably get. */
export const isObject = (file: Pick<BenchFile, "kind" | "hasThumb" | "analysis">): boolean => file.hasThumb || (file.analysis === "pending" && PICTURES.has(file.kind));

/** Can stand for the whole project. */
export const canBeCover = (file: Pick<BenchFile, "kind" | "hasThumb">): boolean => file.hasThumb && PICTURES.has(file.kind);

export const extensionOf = (name: string): string => /\.([^./\\]+)$/u.exec(name)?.[1]?.toLowerCase() ?? "";

export type Way = "job" | "shape" | "picture" | "drawing" | "paper" | "text" | "none";

/** Text that nobody reads as text: a few million coordinates. */
const NOT_FOR_READING = new Set(["step", "stp", "iges", "igs", "obj", "gltf", "dxf", "hex"]);

export function wayToShow(file: Pick<BenchFile, "name" | "kind" | "mediaType" | "meta" | "viewable" | "hasThumb">): Way {
  if (file.meta.slice) return "job";
  if (file.viewable) return "shape";
  if (file.kind === "image") return "picture";
  if (file.mediaType === "image/svg+xml") return "drawing";
  if (file.mediaType === "application/pdf") return "paper";
  if (!NOT_FOR_READING.has(extensionOf(file.name)) && (file.kind === "code" || file.kind === "gcode" || file.meta.text || /^(?:text\/|application\/(?:json|yaml|xml)$)/u.test(file.mediaType))) return "text";
  return "none";
}
