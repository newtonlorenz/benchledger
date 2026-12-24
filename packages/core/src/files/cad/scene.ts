/** Everything the renderer needs to know about a model, worked out once and used for every view. */
import type { MeshDocument, MeshPart } from "../../contract/mesh.js";

/** Neighbouring faces that turn less than this are one smooth surface. */
export const CREASE_COSINE = Math.cos((32 * Math.PI) / 180);
/** Corners shared by very many triangles are usually flat fans, where a sample is as good as all of them. */
const MAX_NEIGHBOURS = 48;
const NORMAL_SCALE = 32_767;

export type Vector = readonly [x: number, y: number, z: number];

export interface ScenePart {
  /** Linear light, 0 to 1. */
  color: Vector;
  /** Colour of the lines drawn on this part. */
  line: Vector;
  /** Copper and print on a board: too thin to have edges worth drawing. */
  isFilm: boolean;
}

export interface Scene {
  positions: Float32Array;
  indices: Uint32Array;
  /** For each corner of each triangle, the direction the surface faces there, scaled to 16 bits. */
  normals: Int16Array;
  /** Which part each triangle belongs to. */
  owners: Uint16Array;
  parts: ScenePart[];
  min: Vector;
  max: Vector;
}

/** The parts come from finishParts, so neighbouring triangles share their corners. */
export function buildScene(document: MeshDocument): Scene {
  const meshes = document.parts;
  const positions = new Float32Array(meshes.reduce((sum, mesh) => sum + mesh.positions.length, 0));
  const indices = new Uint32Array(meshes.reduce((sum, mesh) => sum + mesh.indices.length, 0));
  const normals = new Int16Array(indices.length * 3);
  const owners = new Uint16Array(indices.length / 3);
  let vertexAt = 0;
  let indexAt = 0;
  meshes.forEach((mesh, part) => {
    positions.set(mesh.positions, vertexAt);
    for (let at = 0; at < mesh.indices.length; at += 1) indices[indexAt + at] = mesh.indices[at]! + vertexAt / 3;
    normals.set(cornerNormals(mesh.positions, mesh.indices), indexAt * 3);
    owners.fill(part, indexAt / 3, (indexAt + mesh.indices.length) / 3);
    vertexAt += mesh.positions.length;
    indexAt += mesh.indices.length;
  });
  return { positions, indices, normals, owners, parts: document.parts.map(describePart), min: document.min, max: document.max };
}

function describePart({ color, pcb }: MeshPart): ScenePart {
  const value = Number.parseInt(color.slice(1), 16);
  const linear = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => toLinear(channel / 255)) as [number, number, number];
  const brightness = 0.21 * linear[0] + 0.72 * linear[1] + 0.07 * linear[2];
  // Dark lines vanish on dark parts, so those get light ones.
  const line = brightness < 0.045
    ? linear.map((channel) => channel * 0.5 + 0.2)
    : linear.map((channel) => channel * 0.06 + 0.006);
  return { color: linear, line: line as [number, number, number], isFilm: pcb !== undefined && pcb.kind !== "board" };
}

export function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** Averages neighbouring faces into a smooth direction, but not across sharp edges. */
function cornerNormals(positions: Float32Array, indices: Uint32Array): Int16Array {
  const triangles = indices.length / 3;
  const vertices = positions.length / 3;
  // Length is twice the area, so large faces count for more.
  const faces = new Float32Array(indices.length);
  const lengths = new Float32Array(triangles);
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const a = indices[triangle * 3]! * 3;
    const b = indices[triangle * 3 + 1]! * 3;
    const c = indices[triangle * 3 + 2]! * 3;
    const [ux, uy, uz] = [positions[b]! - positions[a]!, positions[b + 1]! - positions[a + 1]!, positions[b + 2]! - positions[a + 2]!];
    const [vx, vy, vz] = [positions[c]! - positions[a]!, positions[c + 1]! - positions[a + 1]!, positions[c + 2]! - positions[a + 2]!];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    faces[triangle * 3] = x;
    faces[triangle * 3 + 1] = y;
    faces[triangle * 3 + 2] = z;
    lengths[triangle] = Math.sqrt(x * x + y * y + z * z);
  }

  // The triangles around each corner, listed one corner after another.
  const starts = new Uint32Array(vertices + 1);
  for (const vertex of indices) starts[vertex + 1]! += 1;
  for (let vertex = 0; vertex < vertices; vertex += 1) starts[vertex + 1]! += starts[vertex]!;
  const filled = starts.slice(0, vertices);
  const around = new Uint32Array(indices.length);
  for (let at = 0; at < indices.length; at += 1) around[filled[indices[at]!]!++] = Math.floor(at / 3);

  const normals = new Int16Array(indices.length * 3);
  for (let at = 0; at < indices.length; at += 1) {
    const own = Math.floor(at / 3);
    const vertex = indices[at]!;
    const [nx, ny, nz, length] = [faces[own * 3]!, faces[own * 3 + 1]!, faces[own * 3 + 2]!, lengths[own]!];
    let [x, y, z] = [nx, ny, nz];
    const end = Math.min(starts[vertex + 1]!, starts[vertex]! + MAX_NEIGHBOURS);
    for (let entry = starts[vertex]!; entry < end; entry += 1) {
      const other = around[entry]!;
      if (other === own) continue;
      const [ox, oy, oz] = [faces[other * 3]!, faces[other * 3 + 1]!, faces[other * 3 + 2]!];
      if (nx * ox + ny * oy + nz * oz > CREASE_COSINE * length * lengths[other]!) {
        x += ox;
        y += oy;
        z += oz;
      }
    }
    const scale = NORMAL_SCALE / (Math.sqrt(x * x + y * y + z * z) || 1);
    normals[at * 3] = x * scale;
    normals[at * 3 + 1] = y * scale;
    normals[at * 3 + 2] = z * scale;
  }
  return normals;
}
