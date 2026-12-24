/**
 * What a G-code file says about itself.
 *
 * Slicers write their summary at the start, the end or both, so only those two
 * windows are read, however long the job is.
 */
import { open } from "node:fs/promises";
import type { SliceFilament, Specs } from "../contract/index.js";
import { imageTypeOf } from "./detect.js";
import { cleanText, roundTo, unique } from "./plain.js";
import {
  asNumber, commentEntries, filamentAt, materialName, minutesFrom, nozzleName, plateTypeName, printerName, slicerName, sumKnown, supportsOn,
  textConfig, usefulSettings
} from "./slicer-config.js";
import type { Slice, SlicerConfig } from "./slicer-config.js";

const WINDOW = 256 * 1024;
/** Embedded pictures sit near the start but can be large. */
const PICTURE_WINDOW = 4 * 1024 * 1024;
/** Every space has one place to go. If two could take it, a file full of empty comments would keep this busy for hours. */
const PICTURE_BLOCK = /^; ?thumbnail(?:_JPG|_PNG)? begin (\d{1,5})[x ](\d{1,5})[^\r\n]*\r?\n((?:;(?: ?[A-Za-z0-9+/=]{1,512})? ?\r?\n)+?); ?thumbnail(?:_JPG|_PNG)? end/gmu;

export async function readGcodeInfo(path: string): Promise<Slice | null> {
  const { head, tail, whole } = await readEnds(path);
  if (head.includes("\0")) return null;
  const text = tail ? `${head}\n${tail}` : head;
  const entries = commentEntries(text);
  const config = textConfig(entries);
  const minutes = totalMinutes(text, entries);
  const filaments = usedFilaments(entries, config);
  if (minutes === null && filaments.length === 0 && config.list("layer_height").length === 0) return toolpathInfo(text, whole);

  const grams = sumKnown(filaments.map((filament) => filament.grams)) ?? asNumber(entries.get("total filament used [g]"));
  const meters = sumKnown(filaments.map((filament) => filament.meters));
  const used = filaments.length > 0 ? usedSlots(entries, config) : [];
  const settings = config.list("layer_height").length > 0 ? usefulSettings(config, used) : temperaturesFromCommands(head);
  const layers = asNumber(entries.get("total layer number") ?? entries.get("total layers count") ?? entries.get("layer_count"));
  if (layers !== null && layers > 0) settings.layers = layers;
  return {
    slicer: madeBy(text),
    printer: printerName(config) ?? cleanText(entries.get("target_machine.name")),
    nozzle: nozzleName([...config.list("nozzle_diameter"), entries.get("extruder_train.0.nozzle.diameter") ?? null]),
    layerHeight: asNumber(config.list("layer_height")[0] ?? entries.get("layer height")),
    plateType: plateTypeName(entries.get("curr_bed_type")),
    material: materialName(filaments),
    supports: supportsOn(config),
    totalMinutes: minutes,
    totalGrams: grams,
    totalMeters: meters,
    plates: [{ index: 1, name: null, minutes, grams, filaments, objects: [] }],
    settings
  };
}

/** The largest PNG or JPEG a slicer stored in the comments, or null. */
export async function readGcodeThumbnail(path: string): Promise<Uint8Array | null> {
  const { head } = await readEnds(path, PICTURE_WINDOW);
  let best: { area: number; bytes: Uint8Array } | null = null;
  for (const match of head.matchAll(PICTURE_BLOCK)) {
    const area = Number(match[1]) * Number(match[2]);
    if (best && best.area >= area) continue;
    const bytes = new Uint8Array(Buffer.from(match[3]!.replace(/[;\s]+/gu, ""), "base64"));
    if (["image/png", "image/jpeg"].includes(imageTypeOf(bytes) ?? "")) best = { area, bytes };
  }
  return best?.bytes ?? null;
}

/** The first and last part of a file as text, cut at line ends. `whole` means nothing was left out. */
async function readEnds(path: string, window = WINDOW): Promise<{ head: string; tail: string; whole: boolean }> {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const read = async (position: number, length: number): Promise<string> => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, position);
      return buffer.toString("utf8", 0, bytesRead);
    };
    if (size <= window * 2) return { head: await read(0, size), tail: "", whole: true };
    const [head, tail] = await Promise.all([read(0, window), read(size - window, window)]);
    return { head: head.slice(0, head.lastIndexOf("\n") + 1), tail: tail.slice(tail.indexOf("\n") + 1), whole: false };
  } finally {
    await file.close();
  }
}

/** Seconds in "1d 2h 3m 4s", or null when it is not a duration. */
export function parseDuration(value: string): number | null {
  const match = /^\s*(?:(\d+)\s*d(?:ays?)?)?\s*(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?\s*(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?/iu.exec(value);
  if (!match?.[0].trim()) return null;
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return days! * 86_400 + hours! * 3_600 + minutes! * 60 + seconds!;
}

function totalMinutes(text: string, entries: ReadonlyMap<string, string>): number | null {
  // Bambu puts two times on one line: "model printing time: 23m 35s; total estimated time: 28m 53s".
  const written = /^;.*?total estimated time\s*[:=]\s*([^;\r\n]+)/imu.exec(text)?.[1]
    ?? entries.get("estimated printing time (normal mode)")
    ?? entries.get("estimated printing time")
    ?? entries.get("model printing time");
  const seconds = written === undefined ? asNumber(entries.get("time") ?? entries.get("print.time")) : parseDuration(written);
  return minutesFrom(seconds);
}

const numbers = (value: string | undefined): (number | null)[] => (value === undefined ? [] : value.split(",").map((part) => asNumber(part)));

/** Bambu lists only the filaments a plate uses and names their slots; others list every slot and write 0 for the rest. */
function usedSlots(entries: ReadonlyMap<string, string>, config: SlicerConfig): number[] {
  const named = numbers(entries.get("filament")).filter((slot): slot is number => slot !== null && Number.isInteger(slot) && slot > 0 && slot <= 64);
  if (named.length > 0 && entries.has("total filament length [mm]")) return unique(named);
  const amounts = numbers(entries.get("filament used [g]") ?? entries.get("filament used [mm]"));
  const used = amounts.flatMap((amount, index) => (amount !== null && amount > 0 ? [index + 1] : []));
  return used.length > 0 ? used : config.list("filament_type").length === 1 ? [1] : [];
}

function usedFilaments(entries: ReadonlyMap<string, string>, config: SlicerConfig): SliceFilament[] {
  const grams = numbers(entries.get("total filament weight [g]") ?? entries.get("filament used [g]"));
  const cura = entries.get("filament used");
  const meters = cura === undefined
    ? numbers(entries.get("total filament length [mm]") ?? entries.get("filament used [mm]")).map((length) => (length === null ? null : length / 1000))
    : cura.split(",").map((part) => {
      const match = /^\s*([\d.]+)\s*(mm|m)?\s*$/iu.exec(part);
      const length = asNumber(match?.[1]);
      return length === null ? null : match?.[2]?.toLowerCase() === "mm" ? length / 1000 : length;
    });
  const slots = usedSlots(entries, config);
  const onlyUsed = entries.has("total filament length [mm]") && slots.length === Math.max(grams.length, meters.length);
  const count = Math.min(64, onlyUsed ? slots.length : Math.max(grams.length, meters.length));
  return Array.from({ length: count }, (_, index) => ({
    ...filamentAt(config, onlyUsed ? slots[index]! : index + 1),
    grams: rounded(grams[index]),
    meters: rounded(meters[index])
  })).filter((filament) => (filament.grams ?? 0) > 0 || (filament.meters ?? 0) > 0);
}

const rounded = (value: number | null | undefined): number | null => (value === null || value === undefined ? null : roundTo(value, 2));

function madeBy(text: string): string | null {
  const direct = /^;[ \t]*((?:BambuStudio|OrcaSlicer)[ \t-]+v?\d[\w.]*)/imu.exec(text)?.[1];
  const match = direct ?? /^[ \t]*[;(].*?\b(?:(?:generated|sliced|exported)[ \t]+(?:by|with|using)|created[ \t]+(?:with|using))[ \t]*:?[ \t]*([^\r\n();]+)/imu.exec(text)?.[1] ?? /^;[ \t]*(LightBurn[ \t]+[\d.]+)/imu.exec(text)?.[1];
  return slicerName(match?.replace(/\s+(?:on|at)\s.*$/iu, ""));
}

/** Cura leaves its settings out, but the warm-up commands still give the temperatures. */
function temperaturesFromCommands(head: string): Specs {
  const first = (command: RegExp): number | null => {
    for (const match of head.matchAll(command)) if (Number(match[1]) > 0) return Number(match[1]);
    return null;
  };
  const nozzle = first(/^M10[49]\b[^;\r\n]*?\bS(\d+(?:\.\d+)?)/gmu);
  const bed = first(/^M1[49]0\b[^;\r\n]*?\bS(\d+(?:\.\d+)?)/gmu);
  return { ...(nozzle === null ? {} : { nozzle_c: nozzle }), ...(bed === null ? {} : { bed_c: bed }) };
}

/** Comments that describe a cutter, but not ones about setting up, such as "fresh tool zero required". */
const TOOL_NOTE = /\b(?:tool(?! ?(?:zero|path|change|length|offset))|cutter|end ?mill|v-?bit|drill|engrav(?:er|ing) bit|ball ?nose|T\d+\s+D=)/iu;
const WORD = String.raw`(-?\d+(?:\.\d*)?|-?\.\d+)`;

/** A milling, laser or hand-written job: units, tools, speed and feeds, and nothing that has to be guessed. */
function toolpathInfo(text: string, whole: boolean): Slice | null {
  const comments = [...text.matchAll(/\(([^()\r\n]*)\)|;([^\r\n]*)/gu)].map((match) => cleanText(match[1] ?? match[2])).filter((comment) => comment !== null);
  const code = text.replace(/\([^()\r\n]*\)|;[^\r\n]*/gu, "").toUpperCase();
  const values = (pattern: string): number[] => unique([...code.matchAll(new RegExp(pattern, "gu"))].map((match) => Number(match[1])));
  // Numbers alone do not make a toolpath: there has to be some movement.
  if (!/(?<![A-Z])G0?[0-3](?!\d)/u.test(code)) return null;

  const settings: Specs = {};
  const inches = /(?<![A-Z])G20(?!\d)/u.test(code);
  if (inches || /(?<![A-Z])G21(?!\d)/u.test(code)) settings.units = inches ? "inch" : "mm";
  const tools = values(String.raw`(?<![A-Z])T(\d{1,4})(?!\d)`).slice(0, 12);
  if (tools.length > 0) settings.tools = tools.map((tool) => `T${tool}`).join(", ");
  const toolComments = unique(comments.filter((comment) => TOOL_NOTE.test(comment) && !/\.\w{1,5}$/u.test(comment))).slice(0, 6);
  if (toolComments.length > 0) settings.tool_notes = toolComments.join("; ").slice(0, 400);
  const speeds = values(`S${WORD}`).filter((speed) => speed > 0);
  const slicer = madeBy(text);
  if (speeds.length > 0 && !/\bM10[49]\b|\bM1[49]0\b/u.test(code)) {
    // The number is what the file asks for. A laser reads it as power, a spindle as speed.
    settings[/laser|lightburn/iu.test(`${slicer ?? ""} ${comments.join(" ")}`) ? "laser_power" : "spindle_speed"] = speeds.length === 1 ? speeds[0]! : `${Math.min(...speeds)} to ${Math.max(...speeds)}`;
  }
  // A range taken from part of a long job could be wrong, so it is only given when all of it was read.
  const feeds = whole ? values(`F${WORD}`).filter((feed) => feed > 0) : [];
  const unit = inches ? "in_min" : "mm_min";
  if (feeds.length > 0) {
    settings[`feed_min_${unit}`] = feeds.reduce((low, feed) => Math.min(low, feed));
    settings[`feed_max_${unit}`] = feeds.reduce((high, feed) => Math.max(high, feed));
  }
  const temperatures = temperaturesFromCommands(text);
  if (Object.keys(settings).length + Object.keys(temperatures).length === 0) return null;
  return {
    slicer, printer: null, nozzle: null, layerHeight: null, plateType: null, material: null, supports: null,
    totalMinutes: null, totalGrams: null, totalMeters: null, plates: [], settings: { ...settings, ...temperatures }
  };
}
