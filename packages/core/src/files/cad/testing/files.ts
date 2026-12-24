/** Builds small model files in memory, so tests can damage them in precise ways. */
import type { Mesh } from "../parts.js";

export function binaryStl({ positions, indices }: Mesh, claimed = indices.length / 3): Uint8Array {
  const bytes = new Uint8Array(84 + (indices.length / 3) * 50);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("solid written by a program that ignores the rules"));
  view.setUint32(80, claimed, true);
  indices.forEach((index, at) => {
    const start = 84 + Math.floor(at / 3) * 50 + 12 + (at % 3) * 12;
    for (let axis = 0; axis < 3; axis += 1) view.setFloat32(start + axis * 4, positions[index * 3 + axis]!, true);
  });
  return bytes;
}

export function textStl({ positions, indices }: Mesh): string {
  const lines = ["solid test"];
  for (let at = 0; at < indices.length; at += 3) {
    lines.push("facet normal 0 0 0", "outer loop");
    for (const index of indices.subarray(at, at + 3)) lines.push(`vertex ${positions.subarray(index * 3, index * 3 + 3).join(" ")}`);
    lines.push("endloop", "endfacet");
  }
  return [...lines, "endsolid test"].join("\n");
}

export interface GltfNode {
  name?: string;
  mesh?: number;
  translation?: number[];
  scale?: number[];
  children?: number[];
}

export interface GltfSurface {
  attributes: { POSITION: number };
  indices?: number;
  material?: number;
  mode?: number;
}

export interface Gltf {
  asset: { version: string };
  buffers: { byteLength: number; uri?: string }[];
  bufferViews: { buffer: number; byteOffset: number; byteLength: number }[];
  accessors: { bufferView: number; componentType: number; count: number; type: string; byteOffset?: number; sparse?: object }[];
  materials?: { pbrMetallicRoughness: { baseColorFactor: number[] } }[];
  images?: { uri: string }[];
  meshes: { primitives: GltfSurface[] }[];
  nodes: GltfNode[];
  scenes: { nodes: number[] }[];
  scene: number;
  animations?: object[];
  extensionsRequired?: string[];
}

/**
 * One right triangle used by two parts of an enclosure. The second is raised
 * by two units and mirrored. Sizes are in metres, with Y up. `spare` adds
 * corners to the list that no triangle uses.
 */
export function glb(change: (file: Gltf) => void = () => undefined, damage: (binary: DataView) => void = () => undefined, spare = 0): Uint8Array {
  const binary = new DataView(new ArrayBuffer(44 + spare * 12));
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, at) => binary.setFloat32(at * 4, value, true));
  [0, 1, 2].forEach((value, at) => binary.setUint16(36 + spare * 12 + at * 2, value, true));
  damage(binary);
  const file: Gltf = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 + spare * 12 }, { buffer: 0, byteOffset: 36 + spare * 12, byteLength: 6 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3 + spare, type: "VEC3" }, { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: [{ name: "Enclosure", children: [1, 2] }, { name: "Base", mesh: 0 }, { name: "Lid", mesh: 0, translation: [0, 2, 0], scale: [-1, 1, 1] }],
    scenes: [{ nodes: [0] }],
    scene: 0
  };
  change(file);
  const text = JSON.stringify(file);
  const json = new TextEncoder().encode(text + " ".repeat((4 - (new TextEncoder().encode(text).length % 4)) % 4));
  const bytes = new Uint8Array(28 + json.length + binary.byteLength);
  const view = new DataView(bytes.buffer);
  [0x46546c67, 2, bytes.length, json.length, 0x4e4f534a].forEach((value, at) => view.setUint32(at * 4, value, true));
  bytes.set(json, 20);
  view.setUint32(20 + json.length, binary.byteLength, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  bytes.set(new Uint8Array(binary.buffer), 28 + json.length);
  return bytes;
}
