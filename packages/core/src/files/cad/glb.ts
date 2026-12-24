/**
 * Reads static triangle geometry from a binary glTF 2.0 file. Nothing outside
 * the file is opened: no addresses, textures or scripts.
 */
import { Matrix4, Quaternion, Vector3 } from "three";
import { hexFromLinear } from "./colors.js";
import { Allowance, MAX_PARTS, MAX_TRIANGLES, refuse, refuseParts, refuseSize, refuseTriangles } from "./limits.js";
import { cleanName, groupPath } from "./names.js";
import { cornerPicker, countingIndices, floatList, indexList } from "./parts.js";
import type { Mesh, RawPart } from "./parts.js";

const MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BINARY_CHUNK = 0x004e4942;
const MAX_JSON_BYTES = 10 * 1024 * 1024;
const MAX_NODES = 20_000;
const MAX_DEPTH = 64;
const MAX_FRAGMENTS = 20_000;

const FLOAT = 5126;
const INDEX_BYTES: Readonly<Record<number, 1 | 2 | 4>> = { 5121: 1, 5123: 2, 5125: 4 };

/** Larger than this and the numbers were almost certainly written in millimetres. */
const LARGEST_BENCH_METRES = 5;

type Json = Record<string, unknown>;

interface Glb {
  json: Json;
  binary: DataView;
}

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function damaged(): never {
  refuse("This GLB is damaged. Export or upload it again.");
}

function notStatic(): never {
  refuse("This GLB uses features the viewer cannot read. Export it as a plain, uncompressed GLB without animation.");
}

export function readGlb(bytes: Uint8Array): { parts: RawPart[]; warnings: string[] } {
  const glb = open(bytes);
  const warnings: string[] = [];
  let parts = collect(glb, false);
  if (parts.length > MAX_PARTS) {
    parts = collect(glb, true);
    warnings.push("This file is split into very many surfaces. Surfaces of the same part and colour are joined.");
  }
  warnings.push(...toBenchAxes(parts));
  return { parts, warnings };
}

function open(bytes: Uint8Array): Glb {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || data.getUint32(0, true) !== MAGIC || data.getUint32(4, true) !== 2) {
    refuse("This is not a GLB 2.0 file. Export it again as binary glTF (.glb).");
  }
  if (data.getUint32(8, true) !== bytes.length) damaged();

  let json: Json | undefined;
  let binary: DataView | undefined;
  for (let at = 12; at < bytes.length;) {
    if (at + 8 > bytes.length) damaged();
    const length = data.getUint32(at, true);
    const kind = data.getUint32(at + 4, true);
    const start = at + 8;
    at = start + length;
    if (length % 4 || at > bytes.length) damaged();
    if (kind === JSON_CHUNK) {
      if (json) damaged();
      if (length > MAX_JSON_BYTES) refuseSize("This GLB describes too many separate pieces. Export a simpler model.");
      json = parseJson(bytes.subarray(start, at));
    } else if (kind === BINARY_CHUNK) {
      if (binary) damaged();
      binary = new DataView(bytes.buffer, bytes.byteOffset + start, length);
    }
  }

  if (!json || !isObject(json.asset) || json.asset.version !== "2.0") return damaged();
  const buffers = listOf(json.buffers);
  const [buffer] = buffers;
  if (!binary || buffers.length !== 1 || !isObject(buffer) || buffer.uri !== undefined || !isCount(buffer.byteLength) || buffer.byteLength > binary.byteLength) {
    return refuse("This GLB keeps its shape in another file. Export one self-contained .glb file.");
  }
  if ([json.extensionsRequired, json.skins, json.animations].some((list) => listOf(list).length)) notStatic();
  return { json, binary };
}

function parseJson(bytes: Uint8Array): Json {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (isObject(value)) return value;
  } catch {
    // Reported below, without the parser's own wording.
  }
  return damaged();
}

/**
 * Walks the scene and returns one part per surface, or stops at one more than
 * can be shown. With `join`, surfaces of the same node and material become one
 * part, and too many are refused.
 */
function collect(glb: Glb, join: boolean): RawPart[] {
  const { json } = glb;
  const nodes = listOf(json.nodes);
  const meshes = listOf(json.meshes);
  const materials = listOf(json.materials);
  const parts: RawPart[] = [];
  const visited = new Set<number>();
  const readSurface = surfaceReader(glb);
  let fragments = 0;

  const visit = (index: unknown, parent: Matrix4, path: readonly string[]): void => {
    const node = isCount(index) ? nodes[index] : undefined;
    if (!isCount(index) || !isObject(node) || visited.has(index)) return damaged();
    if (path.length > MAX_DEPTH || visited.size >= MAX_NODES) refuseSize("This GLB has too many nested parts. Export a simpler model.");
    visited.add(index);
    const placement = nodeMatrix(node).premultiply(parent);
    const title = cleanName(node.name, `Part ${index + 1}`);
    if (node.mesh !== undefined) {
      const mesh = isCount(node.mesh) ? meshes[node.mesh] : undefined;
      if (!isObject(mesh) || !Array.isArray(mesh.primitives)) return damaged();
      const surfaces = mesh.primitives as unknown[];
      const byMaterial = new Map<unknown, { part: RawPart; positions: ReturnType<typeof floatList>; indices: ReturnType<typeof indexList> }>();
      surfaces.forEach((surface, order) => {
        if (parts.length > MAX_PARTS) return;
        fragments += 1;
        if (fragments > MAX_FRAGMENTS) refuseSize("This GLB has too many separate surfaces. Export a simpler model.");
        if (!isObject(surface)) return damaged();
        if (surface.material !== undefined && !isCount(surface.material)) damaged();
        const shape = readSurface(surface, placement);
        const joined = join ? byMaterial.get(surface.material) : undefined;
        if (joined) {
          const offset = joined.positions.length / 3;
          joined.positions.append(shape.positions);
          joined.indices.append(shape.indices, offset);
          return;
        }
        if (join && parts.length === MAX_PARTS) refuseParts();
        const material = isCount(surface.material) ? materials[surface.material] : undefined;
        const look = isObject(material) ? material.pbrMetallicRoughness : undefined;
        const part: RawPart = {
          id: join ? `node-${index}-group-${order}` : `node-${index}-${order}`,
          name: surfaces.length > 1 ? `${title.slice(0, 140)} (${order + 1})` : title,
          group: groupPath(path),
          color: isObject(look) ? hexFromLinear(look.baseColorFactor) : null,
          ...shape
        };
        parts.push(part);
        if (join) {
          const gathered = { part, positions: floatList(), indices: indexList() };
          gathered.positions.append(shape.positions);
          gathered.indices.append(shape.indices);
          byMaterial.set(surface.material, gathered);
        }
      });
      for (const { part, positions, indices } of byMaterial.values()) {
        part.positions = positions.toArray();
        part.indices = indices.toArray();
      }
    }
    for (const child of listOf(node.children)) visit(child, placement, [...path, title]);
  };

  const scene = listOf(json.scenes)[isCount(json.scene) ? json.scene : 0];
  if (!isObject(scene) || !Array.isArray(scene.nodes)) return refuse("This GLB has no scene to show. Select the parts and export it again.");
  for (const root of scene.nodes as unknown[]) visit(root, new Matrix4(), []);
  return parts;
}

function nodeMatrix(node: Json): Matrix4 {
  const numbers = (key: string, length: number): number[] | undefined => {
    const value = node[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.length !== length || !value.every((entry) => Number.isFinite(entry))) return damaged();
    return value as number[];
  };
  const matrix = numbers("matrix", 16);
  if (matrix) return new Matrix4().fromArray(matrix);
  return new Matrix4().compose(
    new Vector3().fromArray(numbers("translation", 3) ?? [0, 0, 0]),
    new Quaternion().fromArray(numbers("rotation", 4) ?? [0, 0, 0, 1]).normalize(),
    new Vector3().fromArray(numbers("scale", 3) ?? [1, 1, 1])
  );
}

interface CornerList {
  corners: number;
  pick: (indices: Uint32Array) => Mesh;
}

/** Exporters often keep the corners of a whole model in one list, so each list is read once and surfaces take what they use. */
function surfaceReader(glb: Glb): (surface: Json, placement: Matrix4) => Mesh {
  const allowance = new Allowance();
  const lists = new Map<unknown, CornerList>();

  const listAt = (index: unknown): CornerList => {
    const known = lists.get(index);
    if (known) return known;
    const positions = readPositions(glb, index, allowance);
    const list = { corners: positions.length / 3, pick: cornerPicker(positions) };
    lists.set(index, list);
    return list;
  };

  return (surface, placement) => {
    if ((surface.mode ?? 4) !== 4 || listOf(surface.targets).length || surface.extensions !== undefined) notStatic();
    const { corners, pick } = listAt(isObject(surface.attributes) ? surface.attributes.POSITION : undefined);
    const listed = surface.indices === undefined ? countingIndices(corners) : readIndices(glb, surface.indices);
    allowance.take(0, listed.length / 3);
    // Checked here, before surfaces are joined and a wrong index could point into its neighbour.
    if (!listed.length || listed.length % 3 || listed.some((index) => index >= corners)) damaged();

    const { positions, indices } = pick(listed);
    const point = new Vector3();
    for (let at = 0; at < positions.length; at += 3) point.fromArray(positions, at).applyMatrix4(placement).toArray(positions, at);
    if (placement.determinant() < 0) {
      // A mirrored placement turns triangles inside out, so turn them back.
      for (let at = 0; at < indices.length; at += 3) [indices[at + 1], indices[at + 2]] = [indices[at + 2]!, indices[at + 1]!];
    }
    return { positions, indices };
  };
}

interface Span {
  type: number;
  count: number;
  start: number;
  stride: number;
}

/** Finds the bytes for a list of numbers and proves that they lie inside the file. */
function locate({ json, binary }: Glb, index: unknown, shape: "VEC3" | "SCALAR", bytesFor: (type: number) => number | undefined): Span {
  const accessor = isCount(index) ? listOf(json.accessors)[index] : undefined;
  if (!isObject(accessor)) return damaged();
  const buffer = isCount(accessor.bufferView) ? listOf(json.bufferViews)[accessor.bufferView] : undefined;
  if (!isObject(buffer) || buffer.buffer !== 0) return damaged();
  if (accessor.sparse !== undefined || accessor.normalized || accessor.type !== shape) return notStatic();
  const type = Number(accessor.componentType);
  const size = bytesFor(type);
  if (!size) return notStatic();
  const { count, byteOffset: inner = 0 } = accessor;
  const { byteOffset: outer = 0, byteLength, byteStride: stride = size } = buffer;
  if (![count, inner, outer, byteLength, stride].every(isCount)) return damaged();
  const [length, start, step, end] = [count as number, (outer as number) + (inner as number), stride as number, (outer as number) + (byteLength as number)];
  if (length > MAX_TRIANGLES * 3) refuseTriangles();
  if (length < 1 || step < size || start + (length - 1) * step + size > Math.min(binary.byteLength, end)) return damaged();
  return { type, count: length, start, stride: step };
}

function readPositions(glb: Glb, index: unknown, allowance: Allowance): Float32Array {
  const { count, start, stride } = locate(glb, index, "VEC3", (type) => (type === FLOAT ? 12 : undefined));
  allowance.take(count, 0);
  const positions = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) {
    for (let axis = 0; axis < 3; axis += 1) positions[vertex * 3 + axis] = glb.binary.getFloat32(start + vertex * stride + axis * 4, true);
  }
  return positions;
}

function readIndices(glb: Glb, index: unknown): Uint32Array {
  const { type, count, start, stride } = locate(glb, index, "SCALAR", (kind) => INDEX_BYTES[kind]);
  const { binary } = glb;
  const size = INDEX_BYTES[type];
  const indices = new Uint32Array(count);
  for (let entry = 0; entry < count; entry += 1) {
    const at = start + entry * stride;
    indices[entry] = size === 1 ? binary.getUint8(at) : size === 2 ? binary.getUint16(at, true) : binary.getUint32(at, true);
  }
  return indices;
}

/**
 * glTF is metres with Y up; the bench is millimetres with Z up. Some CAD
 * exporters write plain millimetres instead, which would turn a small box into
 * a building, so sizes no bench could hold are read as millimetres.
 */
function toBenchAxes(parts: readonly RawPart[]): string[] {
  let largest = 0;
  for (let axis = 0; axis < 3; axis += 1) {
    let [low, high] = [Infinity, -Infinity];
    for (const { positions } of parts) {
      for (let at = axis; at < positions.length; at += 3) {
        low = Math.min(low, positions[at]!);
        high = Math.max(high, positions[at]!);
      }
    }
    largest = Math.max(largest, high - low);
  }
  const alreadyMillimetres = largest > LARGEST_BENCH_METRES;
  const scale = alreadyMillimetres ? 1 : 1000;
  for (const { positions } of parts) {
    for (let at = 0; at < positions.length; at += 3) {
      const [x, y, z] = [positions[at]!, positions[at + 1]!, positions[at + 2]!];
      positions[at] = x * scale;
      positions[at + 1] = -z * scale;
      positions[at + 2] = y * scale;
    }
  }
  return alreadyMillimetres ? ["The sizes in this GLB only make sense as millimetres, so they are read that way. Check the overall size."] : [];
}
