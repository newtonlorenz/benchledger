/** Reads a 3MF: the plates, time and material a slicer worked out, its picture, and the shapes. */
import { BenchError } from "../contract/index.js";
import type { FileMeta, MeshPart, SliceFilament, SlicePlate } from "../contract/index.js";
import { imageTypeOf } from "./detect.js";
import { cleanText, roundTo, unique } from "./plain.js";
import {
  asNumber, commentEntries, filamentAt, hexColor, jsonConfig, materialName, minutesFrom, nozzleName, plateTypeName, printerName, slicerName, sumKnown,
  supportsOn, textConfig, usefulSettings
} from "./slicer-config.js";
import type { SlicerConfig } from "./slicer-config.js";
import { placeParts, readModelFile } from "./threemf-model.js";
import type { ModelFile, PartDetails } from "./threemf-model.js";
import { scanXml } from "./xml.js";
import { ZipReader } from "./zip.js";

export interface ThreeMf {
  /** `plates` is empty for a project that has settings but has not been sliced. */
  slice: FileMeta["slice"] | null;
  /** PNG or JPEG bytes. */
  thumbnail: Uint8Array | null;
  parts: MeshPart[];
  warnings: string[];
}

const MB = 1024 ** 2;
const MAX_PLATES = 64;
const MAX_FILAMENTS = 64;
const MAX_OBJECTS = 100;
const DEFAULT_MODEL = "3D/3dmodel.model";

export async function read3mf(path: string): Promise<ThreeMf> {
  const zip = await ZipReader.open(path);
  const warnings: string[] = [];
  /** One unreadable part of the archive should not hide the rest. */
  const attempt = async <T>(problem: string, fallback: T, work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      warnings.push(error instanceof BenchError ? `${problem} ${error.message}` : problem);
      return fallback;
    }
  };
  try {
    const links = await attempt("The list of contents could not be read.", NO_LINKS, () => readLinks(zip));
    const modelPath = zip.has(DEFAULT_MODEL) || !links.model ? DEFAULT_MODEL : links.model;
    const model = await attempt<ModelFile | null>("The 3D shape is not shown.", null, () => readModelFile(zip, modelPath));
    const config = await attempt<SlicerConfig | null>("The slicer settings could not be read.", null, () => readConfig(zip));
    const layout = await attempt("The part names could not be read.", NO_LAYOUT, () => readLayout(zip));
    const plates = await attempt<SlicedPlate[]>("The print time and material could not be read.", [], () => readPlates(zip, layout));
    const slice = config || plates.length > 0 ? await describe(zip, model, config ?? jsonConfig(null), layout, plates) : null;
    const thumbnail = await attempt("The preview picture could not be read.", null, () => readThumbnail(zip, plates, links.thumbnail));
    const shape = model && await attempt("The 3D shape is not shown.", { parts: [], warnings: [] }, () => placeParts(zip, modelPath, model, partDetails(layout, config)));
    if (layout.hasCutouts) warnings.push("Holes that the slicer adds itself are not shown.");
    return { slice, thumbnail, parts: shape?.parts ?? [], warnings: unique([...warnings, ...(shape?.warnings ?? [])]) };
  } finally {
    await zip.close();
  }
}

// ---------------------------------------------------------------- package links

interface Links {
  model: string | null;
  thumbnail: string | null;
}

const NO_LINKS: Links = { model: null, thumbnail: null };

async function readLinks(zip: ZipReader): Promise<Links> {
  const links: Links = { ...NO_LINKS };
  const bytes = await zip.read("_rels/.rels", MB);
  if (!bytes) return links;
  scanXml(bytes, {
    open(name, attributes) {
      if (name !== "Relationship") return;
      const type = attributes.get("Type") ?? "";
      if (type.endsWith("/3dmodel")) links.model ??= attributes.get("Target");
      if (type.endsWith("/thumbnail")) links.thumbnail ??= attributes.get("Target");
    }
  });
  return links;
}

async function readThumbnail(zip: ZipReader, plates: readonly SlicedPlate[], linked: string | null): Promise<Uint8Array | null> {
  const names = [...plates.slice(0, 4).map((plate) => `Metadata/plate_${plate.index}.png`), "Metadata/plate_1.png", linked, "Metadata/thumbnail.png", "Auxiliaries/.thumbnails/thumbnail_middle.png"];
  for (const name of unique(names)) {
    const bytes = name && zip.has(name) ? await zip.read(name, 16 * MB) : null;
    if (bytes && ["image/png", "image/jpeg"].includes(imageTypeOf(bytes) ?? "")) return new Uint8Array(bytes);
  }
  return null;
}

// ---------------------------------------------------------------- slicer settings and layout

async function readConfig(zip: ZipReader): Promise<SlicerConfig | null> {
  const project = await zip.read("Metadata/project_settings.config", 16 * MB);
  if (project) {
    try {
      return jsonConfig(JSON.parse(project.toString("utf8")));
    } catch {
      throw new BenchError("invalid", "Open it in your slicer and save it again.");
    }
  }
  const prusa = await zip.read("Metadata/Slic3r_PE.config", 16 * MB);
  return prusa && textConfig(commentEntries(prusa.toString("utf8")));
}

interface LayoutPart {
  name: string | null;
  slot: number | null;
  isPrinted: boolean;
}

interface LayoutObject {
  name: string | null;
  slot: number | null;
  parts: Map<string, LayoutPart>;
}

interface Layout {
  objects: Map<string, LayoutObject>;
  plates: { index: number; name: string | null; objectIds: string[] }[];
  hasCutouts: boolean;
}

const NO_LAYOUT: Layout = { objects: new Map(), plates: [], hasCutouts: false };

/** Bambu Studio and OrcaSlicer: names, filament slots, and which object is on which plate. */
async function readLayout(zip: ZipReader): Promise<Layout> {
  const layout: Layout = { objects: new Map(), plates: [], hasCutouts: false };
  const bytes = await zip.read("Metadata/model_settings.config", 32 * MB);
  if (!bytes) return layout;
  let object: LayoutObject | null = null;
  let part: LayoutPart | null = null;
  let plate: Layout["plates"][number] | null = null;
  scanXml(bytes, {
    open(name, attributes) {
      if (name === "object") {
        object = { name: null, slot: null, parts: new Map() };
        layout.objects.set(attributes.get("id") ?? "", object);
      } else if (name === "part" && object) {
        const subtype = attributes.get("subtype") ?? "normal_part";
        part = { name: null, slot: null, isPrinted: subtype === "normal_part" };
        if (subtype === "negative_part") layout.hasCutouts = true;
        object.parts.set(attributes.get("id") ?? "", part);
      } else if (name === "plate") {
        plate = { index: layout.plates.length + 1, name: null, objectIds: [] };
        layout.plates.push(plate);
      } else if (name === "metadata") {
        const key = attributes.get("key");
        const value = attributes.get("value");
        const target = part ?? object;
        if (target && key === "name") target.name = cleanText(value);
        else if (target && key === "extruder") target.slot = slotNumber(value);
        else if (plate && key === "plater_id") plate.index = slotNumber(value) ?? plate.index;
        else if (plate && key === "plater_name") plate.name = cleanText(value);
        else if (plate && key === "object_id" && value) plate.objectIds.push(value);
      }
    },
    close(name) {
      if (name === "part") part = null;
      else if (name === "object") object = null;
      else if (name === "plate") plate = null;
    }
  });
  return layout;
}

/** A filament slot or plate number. Zero means "same as the object" and counts as not given. */
function slotNumber(value: string | null): number | null {
  const number = asNumber(value);
  return number !== null && Number.isInteger(number) && number > 0 && number <= 1_000 ? number : null;
}

function partDetails(layout: Layout, config: SlicerConfig | null): PartDetails {
  const partOf = (objectId: string, componentId?: string): LayoutPart | undefined => (componentId === undefined ? undefined : layout.objects.get(objectId)?.parts.get(componentId));
  const plateNames = new Map(layout.plates.length > 1 ? layout.plates.flatMap((plate) => plate.objectIds.map((id) => [id, plate.name ?? `Plate ${plate.index}`] as const)) : []);
  return {
    nameOf: (objectId, componentId) => (componentId === undefined ? layout.objects.get(objectId)?.name : partOf(objectId, componentId)?.name) ?? null,
    colorOf: (objectId, componentId) => {
      const slot = partOf(objectId, componentId)?.slot ?? layout.objects.get(objectId)?.slot;
      return slot && config ? filamentAt(config, slot).color : null;
    },
    isPrinted: (objectId, componentId) => partOf(objectId, componentId)?.isPrinted ?? true,
    plateOf: (objectId) => plateNames.get(objectId) ?? null
  };
}

/** The filament slots the printed parts are set to use. Empty when there are several and the file does not say. */
function slotsInUse(layout: Layout, config: SlicerConfig): number[] {
  if (layout.objects.size === 0) return config.list("filament_type").length === 1 ? [1] : [];
  const slots = [...layout.objects.values()].flatMap((object) => {
    const printed = [...object.parts.values()].filter((part) => part.isPrinted);
    return printed.length > 0 ? printed.map((part) => part.slot ?? object.slot ?? 1) : [object.slot ?? 1];
  });
  return unique(slots).sort((a, b) => a - b).slice(0, MAX_FILAMENTS);
}

// ---------------------------------------------------------------- slicing results

interface SlicedPlate extends SlicePlate {
  slots: number[];
  nozzles: string[];
  supports: boolean | null;
  printerId: string | null;
}

async function readPlates(zip: ZipReader, layout: Layout): Promise<SlicedPlate[]> {
  const bytes = await zip.read("Metadata/slice_info.config", 16 * MB);
  const plates = bytes ? parseSliceInfo(bytes) : [];
  if (plates.length === 0) {
    // Sliced, but without a summary: say which plates there are and leave the numbers out.
    for (const name of zip.names()) {
      const index = /^Metadata\/plate_(\d{1,3})\.gcode$/iu.exec(name)?.[1];
      if (index) plates.push(emptyPlate(Number(index)));
    }
  }
  plates.sort((a, b) => a.index - b.index);
  for (const plate of plates) plate.name = layout.plates.find(({ index }) => index === plate.index)?.name ?? null;
  return plates.slice(0, MAX_PLATES);
}

const emptyPlate = (index: number): SlicedPlate => ({ index, name: null, minutes: null, grams: null, filaments: [], objects: [], slots: [], nozzles: [], supports: null, printerId: null });

function parseSliceInfo(bytes: Uint8Array): SlicedPlate[] {
  const plates: SlicedPlate[] = [];
  let plate: SlicedPlate | null = null;
  scanXml(bytes, {
    open(name, attributes) {
      if (name === "plate") {
        plate = emptyPlate(plates.length + 1);
        plates.push(plate);
      } else if (!plate) return;
      else if (name === "metadata") setPlateFact(plate, attributes.get("key"), attributes.get("value"));
      else if (name === "object") {
        const label = attributes.get("skipped") === "true" ? null : cleanText(attributes.get("name"));
        if (label && plate.objects.length < MAX_OBJECTS) plate.objects.push(label);
      } else if (name === "filament" && plate.filaments.length < MAX_FILAMENTS) {
        const filament: SliceFilament = {
          type: cleanText(attributes.get("type"), 40),
          color: hexColor(attributes.get("color")),
          grams: asNumber(attributes.get("used_g")),
          meters: asNumber(attributes.get("used_m"))
        };
        plate.filaments.push(filament);
        const slot = slotNumber(attributes.get("id"));
        if (slot) plate.slots.push(slot);
        const nozzle = attributes.get("nozzle_diameter");
        if (nozzle) plate.nozzles.push(nozzle);
      }
    },
    close(name) {
      if (name === "plate") plate = null;
    }
  });
  return plates;
}

function setPlateFact(plate: SlicedPlate, key: string | null, value: string | null): void {
  if (key === "index") plate.index = slotNumber(value) ?? plate.index;
  else if (key === "prediction") plate.minutes = minutesFrom(asNumber(value));
  else if (key === "weight") plate.grams = positive(asNumber(value));
  else if (key === "support_used") plate.supports = value === "true" ? true : value === "false" ? false : null;
  else if (key === "printer_model_id") plate.printerId = cleanText(value);
  else if (key === "nozzle_diameters" && plate.nozzles.length === 0) plate.nozzles = value?.split(",") ?? [];
}

/** Slicers write 0 for "not worked out", which is not an answer. */
const positive = (value: number | null): number | null => (value !== null && value > 0 ? roundTo(value, 2) : null);

async function describe(zip: ZipReader, model: ModelFile | null, config: SlicerConfig, layout: Layout, plates: SlicedPlate[]): Promise<NonNullable<ThreeMf["slice"]>> {
  const sliced = plates.length > 0;
  const facts = await Promise.all(plates.slice(0, 16).map((plate) => readPlateFacts(zip, plate.index)));
  const plateTypes = unique(facts.map((fact) => fact.plateType).filter((type) => type !== null));
  const plateType = plateTypes.length > 0 ? plateTypes.join(" / ") : plateTypeName(config.list("curr_bed_type")[0]);
  const layerHeights = unique(facts.flatMap((fact) => fact.layerHeights));
  const slots = sliced ? unique(plates.flatMap((plate) => plate.slots)) : slotsInUse(layout, config);
  const filaments = sliced ? plates.flatMap((plate) => plate.filaments) : slots.map((slot) => filamentAt(config, slot));
  const nozzles = plates.flatMap((plate) => plate.nozzles);
  const supports = plates.map((plate) => plate.supports).filter((used) => used !== null);
  return {
    slicer: slicerName(model?.application),
    printer: printerName(config) ?? plates.find((plate) => plate.printerId)?.printerId ?? null,
    nozzle: nozzleName(nozzles.length > 0 ? nozzles : config.list("nozzle_diameter")),
    layerHeight: layerHeights.length === 1 ? layerHeights[0]! : asNumber(config.list("layer_height")[0]),
    plateType,
    material: materialName(filaments),
    supports: supports.length > 0 ? supports.includes(true) : supportsOn(config),
    totalMinutes: sumKnown(plates.map((plate) => plate.minutes), 0),
    totalGrams: sumKnown(plates.map((plate) => plate.grams)),
    totalMeters: sumKnown(plates.flatMap((plate) => plate.filaments.map((filament) => filament.meters))),
    plates: plates.map(({ index, name, minutes, grams, filaments: used, objects }) => ({ index, name, minutes, grams, filaments: used, objects })),
    settings: usefulSettings(config, slots, plateTypes.length > 1 ? "several" : plateType)
  };
}

/** The bed and layer heights a plate was really sliced with, which can differ from the project's defaults. */
async function readPlateFacts(zip: ZipReader, index: number): Promise<{ plateType: string | null; layerHeights: number[] }> {
  try {
    const bytes = await zip.read(`Metadata/plate_${index}.json`, 8 * MB);
    const facts = JSON.parse(bytes?.toString("utf8") ?? "{}") as { bed_type?: unknown; bbox_objects?: unknown };
    const objects = Array.isArray(facts.bbox_objects) ? (facts.bbox_objects as { name?: unknown; layer_height?: unknown }[]) : [];
    const heights = objects.filter((object) => !/wipe_tower/iu.test(String(object.name))).map((object) => object.layer_height).filter((height) => typeof height === "number" && height > 0);
    return { plateType: typeof facts.bed_type === "string" ? plateTypeName(facts.bed_type) : null, layerHeights: unique(heights.map((height) => roundTo(height as number, 3))) };
  } catch {
    // Only a refinement: the project settings answer the same questions.
    return { plateType: null, layerHeights: [] };
  }
}
