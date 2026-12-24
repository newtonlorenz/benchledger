/** The shapes in a 3MF: objects, the parts they are built from, and where each one sits. */
import type { MeshPart } from "../contract/index.js";
import { Allowance, MAX_PARTS, MAX_TRIANGLES, refuse, refuseParts, refuseSize, refuseTriangles } from "./cad/limits.js";
import { finishParts, floatList, indexList } from "./cad/parts.js";
import type { Mesh, RawPart } from "./cad/parts.js";
import { cleanText } from "./plain.js";
import { hexColor } from "./slicer-config.js";
import { scanXml } from "./xml.js";
import type { XmlAttributes } from "./xml.js";
import type { ZipReader } from "./zip.js";

/** Large enough for two million triangles as text. */
const MAX_MODEL_XML = 192 * 1024 ** 2;
const MAX_PLACEMENTS = 5_000;
const MAX_DEPTH = 16;

const MILLIMETRES: Readonly<Record<string, number>> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

/** Rows of a 4 by 3 matrix. A point is a row vector, so transforms read left to right. */
type Transform = readonly number[];
const IDENTITY: Transform = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

interface Placement {
  /** Null means the same model file. */
  path: string | null;
  objectId: string;
  transform: Transform;
}

interface ModelObject {
  name: string | null;
  /** Reference into a colour list: resource and position. */
  color: { list: string; index: number } | null;
  mesh: Mesh | null;
  components: Placement[];
}

export interface ModelFile {
  /** The program that saved it, as written: "BambuStudio-02.09.01.70". */
  application: string | null;
  objects: ReadonlyMap<string, ModelObject>;
  colors: ReadonlyMap<string, readonly (string | null)[]>;
  items: readonly Placement[];
}

/** What a slicer adds to the shapes: names, colours, and pieces that are not printed. */
export interface PartDetails {
  /** For an object, or one component of it. */
  nameOf(objectId: string, componentId?: string): string | null;
  colorOf(objectId: string, componentId?: string): string | null;
  /** False for modifiers and support blockers. */
  isPrinted(objectId: string, componentId: string): boolean;
  /** The plate name when there is more than one. */
  plateOf(objectId: string): string | null;
}

export async function readModelFile(zip: ZipReader, path: string): Promise<ModelFile | null> {
  const bytes = await zip.read(path, MAX_MODEL_XML);
  return bytes && parseModel(bytes);
}

export function parseModel(bytes: Uint8Array): ModelFile {
  const objects = new Map<string, ModelObject>();
  const colors = new Map<string, (string | null)[]>();
  const items: Placement[] = [];
  let application: string | null = null;
  let readingApplication = false;
  let scale = 1;
  let triangles = 0;
  let object: ModelObject | null = null;
  let mesh: { positions: ReturnType<typeof floatList>; indices: ReturnType<typeof indexList> } | null = null;
  let colorList: (string | null)[] | null = null;

  scanXml(bytes, {
    open(name, attributes) {
      if (mesh && name === "vertex") {
        mesh.positions.push(coordinate(attributes, "x") * scale, coordinate(attributes, "y") * scale, coordinate(attributes, "z") * scale);
      } else if (mesh && name === "triangle") {
        triangles += 1;
        if (triangles > MAX_TRIANGLES) refuseTriangles();
        mesh.indices.push(corner(attributes, "v1"), corner(attributes, "v2"), corner(attributes, "v3"));
        // A part has one colour here, so an object painted triangle by triangle takes its first.
        if (object && !object.color) object.color = colorReference(attributes, "p1");
      } else if (name === "mesh" && object) {
        mesh = { positions: floatList(), indices: indexList() };
      } else if (name === "component" && object) {
        object.components.push(placement(attributes, scale));
      } else if (name === "object") {
        object = { name: cleanText(attributes.get("name")), color: colorReference(attributes, "pindex"), mesh: null, components: [] };
        objects.set(attributes.get("id") ?? "", object);
      } else if (name === "item" && !object) {
        if (attributes.get("printable") !== "0") items.push(placement(attributes, scale));
      } else if (name === "basematerials" || name === "colorgroup") {
        colorList = [];
        colors.set(attributes.get("id") ?? "", colorList);
      } else if (colorList && (name === "base" || name === "color")) {
        colorList.push(hexColor(attributes.get(name === "base" ? "displaycolor" : "color")));
      } else if (name === "metadata" && !object) {
        readingApplication = attributes.get("name") === "Application";
      } else if (name === "model") {
        const unit = attributes.get("unit") ?? "millimeter";
        scale = MILLIMETRES[unit] ?? refuse("This 3MF uses a unit BenchLedger does not know. Export it in millimetres.");
      }
    },
    text(value) {
      if (readingApplication) application = cleanText(value);
    },
    close(name) {
      if (name === "mesh" && object && mesh) {
        object.mesh = { positions: mesh.positions.toArray(), indices: mesh.indices.toArray() };
        mesh = null;
      } else if (name === "object") object = null;
      else if (name === "metadata") readingApplication = false;
      else if (name === "basematerials" || name === "colorgroup") colorList = null;
    }
  });
  return { application, objects, colors, items };
}

const coordinate = (attributes: XmlAttributes, name: string): number => Number(attributes.get(name) ?? Number.NaN);

function corner(attributes: XmlAttributes, name: string): number {
  const value = Number(attributes.get(name) ?? Number.NaN);
  // Checked here because a typed array would quietly turn nonsense into corner 0.
  return Number.isInteger(value) && value >= 0 && value < 2 ** 32 ? value : refuse("This 3MF has triangles that point at missing corners. Export it again.");
}

function colorReference(attributes: XmlAttributes, position: string): ModelObject["color"] {
  const list = attributes.get("pid");
  const index = Number(attributes.get(position) ?? 0);
  return list !== null && Number.isInteger(index) ? { list, index } : null;
}

function placement(attributes: XmlAttributes, scale: number): Placement {
  const written = attributes.get("transform");
  let transform = IDENTITY;
  if (written !== null) {
    const values = written.trim().split(/\s+/u).map(Number);
    if (values.length !== 12 || !values.every(Number.isFinite)) refuse("This 3MF places a part in a way that makes no sense. Export it again.");
    transform = values.map((value, index) => (index >= 9 ? value * scale : value));
  }
  return { path: attributes.get("path"), objectId: attributes.get("objectid") ?? "", transform };
}

/** Puts every printed part where it sits on the plate, in millimetres. */
export async function placeParts(zip: ZipReader, rootPath: string, root: ModelFile, details: PartDetails): Promise<{ parts: MeshPart[]; warnings: string[] }> {
  const files = new Map<string, ModelFile | null>([[rootPath.toLowerCase(), root]]);
  const raw: RawPart[] = [];
  const allowance = new Allowance();
  let placements = 0;
  let missing = 0;

  const load = async (path: string | null, from: ModelFile): Promise<ModelFile | null> => {
    if (path === null) return from;
    const key = path.replace(/^\/+/u, "").toLowerCase();
    const known = files.get(key);
    if (known !== undefined) return known;
    const file = await readModelFile(zip, key);
    files.set(key, file);
    return file;
  };

  const place = async (from: ModelFile, at: Placement, parent: Transform, itemId: string, group: string[], inherited: string | null, depth: number): Promise<void> => {
    placements += 1;
    if (depth > MAX_DEPTH || placements > MAX_PLACEMENTS) refuseSize("This 3MF repeats its parts too many times to show. Export the parts you need on their own.");
    const file = await load(at.path, from);
    const object = file?.objects.get(at.objectId);
    if (!file || !object) {
      missing += 1;
      return;
    }
    const isItem = depth === 0;
    const componentId = isItem ? undefined : at.objectId;
    const name = details.nameOf(itemId, componentId) ?? object.name ?? inherited;
    const transform = combine(at.transform, parent);
    if (object.mesh && object.mesh.indices.length > 0) {
      if (raw.length === MAX_PARTS) refuseParts();
      allowance.take(object.mesh.positions.length / 3, object.mesh.indices.length / 3);
      raw.push({
        id: `part-${raw.length + 1}`,
        name: name ?? `Part ${raw.length + 1}`,
        group: group.join(" / ").slice(0, 160),
        color: (object.color && file.colors.get(object.color.list)?.[object.color.index]) ?? details.colorOf(itemId, componentId),
        ...moved(object.mesh, transform)
      });
    }
    const components = isItem ? object.components.filter((component) => details.isPrinted(itemId, component.objectId)) : object.components;
    // An object made of one piece needs no heading above it.
    const inside = components.length > 1 && name ? [...group, name] : group;
    for (const component of components) await place(file, component, transform, itemId, inside, name, depth + 1);
  };

  for (const item of root.items) {
    const plate = details.plateOf(item.objectId);
    await place(root, item, IDENTITY, item.objectId, plate ? [plate] : [], null, 0);
  }
  if (raw.length === 0) return { parts: [], warnings: [] };
  return { parts: finishParts(raw), warnings: missing > 0 ? ["Some parts of this 3MF are missing, so they are not shown."] : [] };
}

/** The transform that does `first`, then `second`. */
function combine(first: Transform, second: Transform): Transform {
  const result: number[] = [];
  for (let row = 0; row < 4; row += 1) {
    const [x, y, z] = [first[row * 3]!, first[row * 3 + 1]!, first[row * 3 + 2]!];
    for (let column = 0; column < 3; column += 1) {
      result.push(x * second[column]! + y * second[3 + column]! + z * second[6 + column]! + (row === 3 ? second[9 + column]! : 0));
    }
  }
  return result;
}

function moved({ positions, indices }: Mesh, t: Transform): Mesh {
  const placed = new Float32Array(positions.length);
  for (let at = 0; at + 2 < positions.length; at += 3) {
    const [x, y, z] = [positions[at]!, positions[at + 1]!, positions[at + 2]!];
    for (let axis = 0; axis < 3; axis += 1) placed[at + axis] = x * t[axis]! + y * t[3 + axis]! + z * t[6 + axis]! + t[9 + axis]!;
  }
  const mirrored = t[0]! * (t[4]! * t[8]! - t[5]! * t[7]!) - t[1]! * (t[3]! * t[8]! - t[5]! * t[6]!) + t[2]! * (t[3]! * t[7]! - t[4]! * t[6]!) < 0;
  if (!mirrored) return { positions: placed, indices };
  // A mirrored part turns inside out unless its triangles are wound the other way.
  const flipped = indices.slice();
  for (let at = 0; at + 2 < flipped.length; at += 3) [flipped[at + 1], flipped[at + 2]] = [flipped[at + 2]!, flipped[at + 1]!];
  return { positions: placed, indices: flipped };
}
