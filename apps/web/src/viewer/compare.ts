/** Two versions of one thing: what they are called, and how much bigger or smaller it became. */
import type { BenchFile } from "@benchledger/core/contract";
import type { MeshDocument, MeshPart } from "@benchledger/core/contract/mesh";
import { boxOfPart } from "./entries.js";
import { fine } from "./facts.js";
import { shiftOnto, sizeOf } from "./views.js";
import type { Box } from "./views.js";

/** What there is to compare a file with. */
export interface Versions {
  /** The file on show: "v3". */
  own: string;
  /** The same thing as it was before, the latest first: "v2", "v1". */
  earlier: readonly { file: BenchFile; label: string }[];
}

/** A board is as big as the board. What sticks out of it is not its size. */
export function wholeBox({ parts, min, max }: Pick<MeshDocument, "parts" | "min" | "max">): Box {
  const board = parts.find((part) => part.pcb?.kind === "board");
  return board ? boxOfPart(board) : { min, max };
}

/** The earlier shape where it lies on top of the later one, and whether it had to be moved for that. */
export function laidOver(before: MeshDocument, after: MeshDocument): { parts: readonly MeshPart[]; moved: boolean } {
  const shift = shiftOnto(before, after);
  if (!shift) return { parts: before.parts, moved: false };
  return { parts: before.parts.map((part) => ({ ...part, positions: part.positions.map((value, at) => value + shift[at % 3]!) })), moved: true };
}

export interface Difference {
  /** With its unit: "X mm". */
  label: string;
  before: string;
  after: string;
  /** "+8.2", or null when it stayed the same. */
  change: string | null;
}

export function differences(before: { box: Box; volume?: number | null | undefined }, after: { box: Box; volume?: number | null | undefined }): Difference[] {
  const [old, own] = [sizeOf(before.box), sizeOf(after.box)];
  const rows: [label: string, before: number, after: number][] = [["X mm", old[0], own[0]], ["Y mm", old[1], own[1]], ["Z mm", old[2], own[2]]];
  if (before.volume && after.volume) rows.push(["Volume cm³", before.volume, after.volume]);
  return rows.map(([label, was, is]) => {
    const change = Math.round((is - was) * 100) / 100;
    return { label, before: fine.format(was), after: fine.format(is), change: change === 0 ? null : `${change > 0 ? "+" : "\u2212"}${fine.format(Math.abs(change))}` };
  });
}
