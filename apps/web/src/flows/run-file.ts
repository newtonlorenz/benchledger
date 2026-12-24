/** What a sliced file already knows, so nobody has to type it. */
import type { BenchFile, Item, MachineInfo, MaterialUse, RunProcess, Specs } from "@benchledger/core/contract";
import { say } from "../kit/index.js";
import { settingsOf } from "./run-settings.js";
import { readAmount } from "./stock-units.js";

/** One material in the dialog. Amounts stay text until they are saved, so half-typed numbers survive. */
export interface MaterialLine {
  itemId: string | null;
  name: string;
  amount: string;
  unit: string;
  /** Not from stock: the name is typed. */
  other?: boolean;
}

/** Kinds of file that a machine or a pair of hands works from. */
export const WORKS_FROM: ReadonlySet<BenchFile["kind"]> = new Set(["slice", "gcode", "model", "board", "firmware", "drawing"]);

type Slice = NonNullable<BenchFile["meta"]["slice"]>;

export function settingsFrom(slice: Slice): Specs {
  return {
    ...slice.settings,
    ...(slice.nozzle === null ? {} : { nozzle: slice.nozzle }),
    ...(slice.layerHeight === null ? {} : { layer_height_mm: slice.layerHeight }),
    ...(slice.plateType === null ? {} : { plate: slice.plateType }),
    ...(slice.supports === null ? {} : { supports: slice.supports ? "yes" : "no" }),
    ...(slice.printer === null ? {} : { sliced_for: slice.printer })
  };
}

/** One line per filament, already pointing at a spool when there is no doubt which. `wanted` is what the parts list asks for. */
export function materialsFrom(slice: Slice, machine: MachineInfo | null, items: readonly Item[], wanted: readonly (string | null)[] = []): MaterialLine[] {
  const totals = new Map<string, { type: string | null; color: string | null; grams: number }>();
  for (const { type, color, grams } of slice.plates.flatMap((plate) => plate.filaments)) {
    if (!grams) continue;
    const key = `${type ?? ""}|${color?.slice(0, 7).toLowerCase() ?? ""}`;
    totals.set(key, { type, color, grams: grams + (totals.get(key)?.grams ?? 0) });
  }
  if (totals.size === 0 && slice.totalGrams) totals.set("all", { type: slice.material, color: null, grams: slice.totalGrams });
  return [...totals.values()].map(({ type, color, grams }) => {
    const item = spoolFor(type, color, machine, items, wanted);
    return { itemId: item?.id ?? null, name: item?.name ?? type ?? "Filament", amount: String(Math.round(grams * 10) / 10), unit: "g", other: !item };
  });
}

/** Loaded in that colour, loaded at all, on the parts list, in stock: the first of these that leaves only one. */
function spoolFor(type: string | null, color: string | null, machine: MachineInfo | null, items: readonly Item[], wanted: readonly (string | null)[]): Item | null {
  const isType = (item: Item, label = ""): boolean => !type || words([item.name, label, ...Object.values(item.specs)].join(" ")).has(type.toLowerCase());
  const loaded = (machine?.loaded ?? []).flatMap((slot) => items.filter((item) => item.id === slot.itemId && isType(item, slot.label)).map((item) => ({ slot, item })));
  const inColor = loaded.filter(({ slot }) => color !== null && slot.color?.toLowerCase() === color.slice(0, 7).toLowerCase());
  const tries = [inColor.map(({ item }) => item), loaded.map(({ item }) => item), items.filter((item) => wanted.includes(item.id) && isType(item)), type ? items.filter((item) => isType(item)) : []];
  return tries.map((found) => [...new Set(found)]).find((found) => found.length === 1)?.[0] ?? null;
}
const words = (text: string): Set<string> => new Set(text.toLowerCase().split(/[^\p{L}\p{N}-]+/u));

/** "6 h 42 min, 212 g, 0.2 mm layers, sliced for a 0.4 mm nozzle". Only who prints knows what a sliced plate is. */
export function sayFile(file: Pick<BenchFile, "meta" | "analysis">, process: RunProcess): string | null {
  if (file.analysis === "pending") return "Reading the file. Time, material and settings will be filled in.";
  const { slice, model } = file.meta;
  if (!slice && process === "print") return model ? "A model, not a sliced plate, so it does not know the time or the settings." : null;
  if (!slice) return ["mill", "laser", "other"].includes(process) ? "This file does not hold the time or the settings." : null;
  const said = [slice.totalMinutes && say.duration(slice.totalMinutes), slice.totalGrams && say.amount(Math.round(slice.totalGrams), "g"), slice.layerHeight && `${slice.layerHeight} mm layers`, slice.printer && `sliced for ${slice.printer}`].filter(Boolean);
  return said.length ? said.join(", ") : `${say.plural(settingsOf(slice.settings).length, "setting")} read from the file.`;
}

export const linesOf = (materials: readonly MaterialUse[]): MaterialLine[] => materials.map((use) => ({ itemId: use.itemId, name: use.name, amount: use.amount === null ? "" : String(use.amount), unit: use.unit, other: !use.itemId }));

/** Null while nothing is typed, and also for what cannot be read: ask isUnread() first. */
export const amountOf = (line: MaterialLine): number | null => readAmount(line.amount, line.unit);
export const isBadAmount = (line: MaterialLine): boolean => line.amount.trim() !== "" && amountOf(line) === null;
/** An amount of nothing in particular. It would be lost. */
export const isNameless = (line: MaterialLine): boolean => line.amount.trim() !== "" && !line.itemId && !line.name.trim();
/** Its field says what is wrong, and saving waits for it. */
export const isUnread = (line: MaterialLine): boolean => isBadAmount(line) || isNameless(line);

/** What is saved: lines somebody filled in, with numbers as numbers. */
export function toMaterials(lines: readonly MaterialLine[]): { item: string | null; name: string; amount: number | null; unit: string }[] {
  return lines.filter((line) => line.itemId || line.name.trim()).map((line) => ({ item: line.itemId, name: line.name.trim(), amount: amountOf(line), unit: line.unit }));
}
