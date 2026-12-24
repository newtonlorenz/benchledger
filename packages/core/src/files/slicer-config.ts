/**
 * Slicer settings, whichever way they were saved.
 *
 * Bambu Studio and OrcaSlicer keep them as JSON in a project and as comments in
 * G-code. PrusaSlicer uses comments in both, with its own names for things.
 */
import type { FileMeta, SliceFilament, Specs } from "../contract/index.js";
import { cleanText, roundTo, unique } from "./plain.js";

export type Slice = NonNullable<FileMeta["slice"]>;

export interface SlicerConfig {
  /** All values of a setting: one per filament or nozzle, or a single one. Empty when it is not there. */
  list(key: string): string[];
}

export function jsonConfig(value: unknown): SlicerConfig {
  const settings = new Map(value !== null && typeof value === "object" ? Object.entries(value) : []);
  return {
    list(key) {
      const found: unknown = settings.get(key);
      return (Array.isArray(found) ? found : [found]).filter((item) => typeof item === "string" || typeof item === "number").map(String);
    }
  };
}

const NUMBER_LIST = /^(?:nil|-?[\d.]+%?)(?:\s*,\s*(?:nil|-?[\d.]+%?))+$/u;

/** Settings written as text: "PLA;PETG", "\"Profile A\";\"Profile B\"" or "220,250". */
export function textConfig(entries: ReadonlyMap<string, string>): SlicerConfig {
  return {
    list(key) {
      const value = entries.get(key)?.trim();
      if (!value) return [];
      if (NUMBER_LIST.test(value)) return value.split(",").map((part) => part.trim());
      return [...value.matchAll(/"((?:[^"\\]|\\.)*)"|([^;"]+)/gu)].map((match) => (match[1] ?? match[2]!).trim());
    }
  };
}

/** Comment lines of the form "; name = value" or ";NAME:value". The first mention of a name counts. Lengths are bounded so an odd file cannot stall the search. */
export function commentEntries(text: string, into = new Map<string, string>()): Map<string, string> {
  for (const match of text.matchAll(/^;[ \t]{0,8}([^:=\s](?:[^:=\r\n]{0,78}[^:=\s])?)[ \t]{0,40}[:=]([^\r\n]*)/gmu)) {
    const key = match[1]!.toLowerCase();
    if (!into.has(key)) into.set(key, match[2]!.slice(0, 20_000).trim());
  }
  return into;
}

const firstOf = (config: SlicerConfig, ...keys: string[]): string[] => keys.map((key) => config.list(key)).find((values) => values.length > 0) ?? [];

export const asNumber = (value: string | null | undefined): number | null => {
  const text = value?.trim().replace(/%$/u, "");
  if (!text) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
};

const shared = (values: readonly string[]): string | null => (new Set(values).size === 1 ? values[0]! : null);

/** Some Bambu lists hold one value per nozzle type. Keeps the ones for the type that is fitted. */
function forFittedNozzle(config: SlicerConfig, values: string[], variants: readonly string[]): string[] {
  const fitted = shared(config.list("nozzle_volume_type"));
  if (fitted === null || variants.length !== values.length) return values;
  const kept = values.filter((_, index) => variants[index]!.replace(/^(?:Direct Drive|Bowden) /u, "") === fitted);
  return kept.length > 0 ? kept : values;
}

/** One setting for one filament, or null when the file does not say which value applies. */
function forFilament(config: SlicerConfig, values: string[], slot: number): string | null {
  const count = Math.max(1, config.list("filament_type").length);
  if (values.length === count) return values[slot - 1] ?? null;
  if (values.length === 1) return values[0]!;
  // Newer Bambu projects repeat a filament once for every kind of nozzle it has settings for.
  const owners = config.list("filament_self_index");
  const mine = values.flatMap((_, index) => ((owners.length === values.length ? Number(owners[index]) : Math.floor((index * count) / values.length) + 1) === slot ? [index] : []));
  const variants = config.list("filament_extruder_variant");
  return shared(forFittedNozzle(config, mine.map((index) => values[index]!), variants.length === values.length ? mine.map((index) => variants[index]!) : []));
}

/** Bambu's bed names and the setting that holds the temperature for each. */
const PLATES: readonly [name: RegExp, label: string, setting: string][] = [
  [/supertack/iu, "Cool Plate (SuperTack)", "supertack_plate_temp"],
  [/^textured cool|^textured_cool/iu, "Textured Cool Plate", "textured_cool_plate_temp"],
  [/^textured/iu, "Textured PEI Plate", "textured_plate_temp"],
  [/^eng/iu, "Engineering Plate", "eng_plate_temp"],
  [/^high temp|^hot_plate|smooth pei/iu, "High Temp Plate", "hot_plate_temp"],
  [/^cool/iu, "Cool Plate", "cool_plate_temp"]
];

export function plateTypeName(value: string | null | undefined): string | null {
  const text = cleanText(value);
  if (!text) return null;
  // Metadata uses "textured_plate" where the settings say "Textured PEI Plate".
  return text.includes("_") ? (PLATES.find(([name]) => name.test(text))?.[1] ?? text.replaceAll("_", " ")) : text;
}

/**
 * The settings a maker would want back next time, with units in their names.
 * `used` holds 1-based filament slots; when nobody knows which, all of them count.
 */
export function usefulSettings(config: SlicerConfig, used: readonly number[], plate = shared(config.list("curr_bed_type"))): Specs {
  const settings: Specs = {};
  const filaments = used.length > 0 ? used : Array.from({ length: Math.max(1, config.list("filament_type").length) }, (_, index) => index + 1);
  const number = (key: string, values: readonly (string | null)[], accept: (value: number) => boolean = () => true): void => {
    const found = unique(values.map(asNumber).filter((value): value is number => value !== null && accept(value)));
    if (found.length === 1) settings[key] = roundTo(found[0]!, 3);
    else if (found.length > 1) settings[key] = found.map((value) => roundTo(value, 3)).join(" / ");
  };
  const text = (key: string, values: readonly (string | null)[], skip = /^(?:nil|none|)$/iu): void => {
    const found = unique(values.map((value) => cleanText(value, 100)).filter((value): value is string => value !== null && !skip.test(value)));
    if (found.length > 0) settings[key] = found.join(" / ").slice(0, 200);
  };
  const perFilament = (...keys: string[]): (string | null)[] => filaments.map((filament) => forFilament(config, firstOf(config, ...keys), filament));
  const process = (...keys: string[]): (string | null)[] => [shared(forFittedNozzle(config, firstOf(config, ...keys), config.list("print_extruder_variant")))];
  const positive = (value: number): boolean => value > 0;

  text("profile", process("print_settings_id"));
  text("filament_profile", perFilament("filament_settings_id"));
  number("nozzle_c", perFilament("nozzle_temperature", "temperature"), positive);
  const plateSetting = plate === null ? "bed_temperature" : PLATES.find(([name]) => name.test(plate))?.[2];
  // One bed cannot be two temperatures: the slicer uses the highest.
  const bed = plateSetting === undefined ? [] : perFilament(plateSetting).map(asNumber).filter((value): value is number => value !== null && value > 0);
  if (bed.length > 0) settings.bed_c = Math.max(...bed);
  number("chamber_c", perFilament("chamber_temperatures", "chamber_temperature"), positive);
  number("first_layer_mm", process("initial_layer_print_height", "first_layer_height"), positive);
  number("wall_loops", process("wall_loops", "perimeters"));
  number("top_layers", process("top_shell_layers", "top_solid_layers"));
  number("bottom_layers", process("bottom_shell_layers", "bottom_solid_layers"));
  number("infill_percent", process("sparse_infill_density", "fill_density"));
  text("infill_pattern", process("sparse_infill_pattern", "fill_pattern"));
  // A percentage here means "relative to another speed", which is not a speed.
  number("outer_wall_mm_s", process("outer_wall_speed", "external_perimeter_speed").map((value) => (value?.includes("%") ? null : value)), positive);
  number("max_flow_mm3_s", perFilament("filament_max_volumetric_speed"), positive);
  number("fan_max_percent", perFilament("fan_max_speed", "max_fan_speed"));
  if (asNumber(process("brim_width")[0]) !== 0) text("brim", process("brim_type").map((value) => value?.replaceAll("_", " ") ?? null), /^(?:nil|none|no brim|)$/iu);
  text("seam", process("seam_position"));
  if (supportsOn(config)) text("support_type", process("support_type", "support_material_style"));
  text("ironing", process("ironing_type"), /^(?:no ironing|)$/iu);
  return settings;
}

export function supportsOn(config: SlicerConfig): boolean | null {
  const value = shared(firstOf(config, "enable_support", "support_material"));
  return value === "1" ? true : value === "0" ? false : null;
}

/** "0.4 mm", or "0.4 / 0.6 mm" when different sizes are used. */
export function nozzleName(sizes: readonly (string | null)[]): string | null {
  const found = unique(sizes.map(asNumber).filter((value): value is number => value !== null && value > 0));
  return found.length > 0 ? `${found.map((value) => roundTo(value, 2)).join(" / ")} mm` : null;
}

export function printerName(config: SlicerConfig): string | null {
  return cleanText(firstOf(config, "printer_model", "printer_settings_id")[0]);
}

/** What the settings know about one filament slot. */
export function filamentAt(config: SlicerConfig, slot: number): SliceFilament {
  return {
    type: cleanText(config.list("filament_type")[slot - 1], 40),
    color: hexColor(firstOf(config, "filament_colour", "extruder_colour")[slot - 1]),
    grams: null,
    meters: null
  };
}

export function materialName(filaments: readonly SliceFilament[]): string | null {
  return unique(filaments.map((filament) => filament.type).filter((type) => type !== null)).join(", ") || null;
}

/** #rrggbb from the ways files write colours, or null for none and for fully clear. */
export function hexColor(value: string | null | undefined): string | null {
  const match = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/iu.exec(value?.trim() ?? "");
  return match && match[2] !== "00" ? `#${match[1]!.toLowerCase()}` : null;
}

/** "BambuStudio-02.09.01.70" and "Cura_SteamEngine 5.13.0" as a person would say them. */
export function slicerName(value: string | null | undefined): string | null {
  const text = cleanText(value, 80);
  const match = text && /^(.+?)[\s_-]+v?(\d+(?:\.\d+)+)/u.exec(text);
  if (!match) return text;
  const name = match[1]!.replace(/^BambuStudio$/iu, "Bambu Studio").replace(/^Cura_SteamEngine$/iu, "Cura");
  return `${name} ${match[2]}`;
}

/** Adds up what is known. Null when nothing is, so a gap never shows as zero. */
export function sumKnown(values: readonly (number | null)[], decimals = 2): number | null {
  const known = values.filter((value) => value !== null);
  return known.length > 0 ? roundTo(known.reduce((total, value) => total + value, 0), decimals) : null;
}

/** Whole minutes, never rounding a real job down to nothing. */
export const minutesFrom = (seconds: number | null): number | null => (seconds === null || seconds <= 0 ? null : Math.max(1, Math.round(seconds / 60)));
