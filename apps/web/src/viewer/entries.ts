/** The list of parts beside a model: what each row is called, and which pieces of the drawing belong to it. */
import type { MeshPart } from "@benchledger/core/contract/mesh";
import { boxAround } from "./views.js";
import type { Box } from "./views.js";

/** One row: a part of an assembly, or a component on a board with its outline and pads together. */
export interface Entry {
  id: string;
  name: string;
  /** What else a person might look for: a component's value, or the assembly a part belongs to. */
  detail: string | null;
  color: string;
  parts: string[];
  box: Box;
  /** Boards only: which face it sits on. */
  side: "top" | "bottom" | "both" | null;
}

export function boxOfPart({ positions }: Pick<MeshPart, "positions">): Box {
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (let at = 0; at < positions.length; at += 1) {
    const axis = (at % 3) as 0 | 1 | 2;
    const value = positions[at]!;
    if (value < box.min[axis]) box.min[axis] = value;
    if (value > box.max[axis]) box.max[axis] = value;
  }
  return box;
}

export const isBoard = (parts: readonly Pick<MeshPart, "pcb">[]): boolean => parts.some((part) => part.pcb);

export function entriesOf(parts: readonly MeshPart[], boxes: ReadonlyMap<string, Box>): Entry[] {
  const box = (part: MeshPart): Box => boxes.get(part.id) ?? boxOfPart(part);
  if (!isBoard(parts)) return parts.map((part) => ({ id: part.id, name: part.name, detail: part.group || null, color: part.color, parts: [part.id], box: box(part), side: null }));
  const components = new Map<string, Entry>();
  const layers: Entry[] = [];
  for (const part of parts) {
    const { reference, value, side = "both" } = part.pcb ?? {};
    if (!reference) {
      layers.push({ id: part.id, name: part.name, detail: null, color: part.color, parts: [part.id], box: box(part), side });
      continue;
    }
    const known = components.get(reference);
    if (known) {
      known.parts.push(part.id);
      known.box = boxAround([{ box: known.box }, { box: box(part) }]);
      // Through-hole pads show on both faces, but the outline says where the body sits.
      if (part.pcb?.kind === "footprint") known.side = side;
    } else components.set(reference, { id: `component-${reference}`, name: reference, detail: value ?? null, color: part.color, parts: [part.id], box: box(part), side });
  }
  const sorted = [...components.values()].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  return [...sorted, ...layers];
}

/** Every word typed has to appear somewhere in the row, so "10k r" finds R1. */
export function findEntries(entries: readonly Entry[], query: string): readonly Entry[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return entries;
  return entries.filter((entry) => {
    const text = `${entry.name} ${entry.detail ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * The component a person means when they point at a board. Bodies are drawn as thin outlines, so most taps
 * land on the bare board inside one: the smallest outline around that spot, on that face, is the one.
 */
export function componentAt(entries: readonly Entry[], at: readonly [number, number, number], face: "top" | "bottom"): Entry | null {
  let best: Entry | null = null;
  let least = Infinity;
  for (const entry of entries) {
    const { min, max } = entry.box;
    if (!entry.id.startsWith("component-") || (entry.side !== face && entry.side !== "both")) continue;
    if (at[0] < min[0] || at[0] > max[0] || at[1] < min[1] || at[1] > max[1]) continue;
    const area = (max[0] - min[0]) * (max[1] - min[1]);
    if (area < least) [best, least] = [entry, area];
  }
  return best;
}
