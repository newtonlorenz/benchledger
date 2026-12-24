/** Writes shapes in the formats a workshop really uses: STL, GLB and a sliced 3MF. */
import { strToU8, zipSync } from "fflate";
import type { Piece } from "../shapes/pieces.js";
import type { Shape } from "../shapes/solid.js";

type Triple = [x: number, y: number, z: number];

export function stl({ positions, indices }: Shape): Uint8Array {
  const count = indices.length / 3;
  const bytes = new Uint8Array(84 + count * 50);
  const data = new DataView(bytes.buffer);
  bytes.set(strToU8("BenchLedger demo part"));
  data.setUint32(80, count, true);
  const corner = (index: number): Triple => [positions[index * 3]!, positions[index * 3 + 1]!, positions[index * 3 + 2]!];
  for (let face = 0; face < count; face += 1) {
    const [a, b, c] = [0, 1, 2].map((at) => corner(indices[face * 3 + at]!)) as [Triple, Triple, Triple];
    const normal = facing(a, b, c);
    [...normal, ...a, ...b, ...c].forEach((value, at) => data.setFloat32(84 + face * 50 + at * 4, value, true));
  }
  return bytes;
}

function facing(a: Triple, b: Triple, c: Triple): Triple {
  const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

const linear = (channel: number): number => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
const channels = (color: string): number[] => [1, 3, 5].map((at) => linear(Number.parseInt(color.slice(at, at + 2), 16) / 255));
const padded = (bytes: Uint8Array, filler: number): Uint8Array => {
  const output = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(filler);
  output.set(bytes);
  return output;
};

/** Binary glTF: metres, Y up, one named node per piece under a node for its group. */
export function glb(pieces: readonly Piece[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let offset = 0;
  const store = (values: Float32Array | Uint32Array, target: number): number => {
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    chunks.push(bytes);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    offset += bytes.length;
    return views.length - 1;
  };
  const nodes: { name: string; mesh?: number; children?: number[] }[] = [];
  const roots: number[] = [];
  const groups = new Map<string, number>();
  const materials: object[] = [];
  const meshes = pieces.map(({ name, group, color, shape }, at) => {
    const points = new Float32Array(shape.positions.length);
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let index = 0; index < points.length; index += 3) {
      points.set([shape.positions[index]! / 1000, shape.positions[index + 2]! / 1000, -shape.positions[index + 1]! / 1000], index);
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis]!, points[index + axis]!);
        max[axis] = Math.max(max[axis]!, points[index + axis]!);
      }
    }
    accessors.push({ bufferView: store(points, 34962), componentType: 5126, count: points.length / 3, type: "VEC3", min, max });
    accessors.push({ bufferView: store(shape.indices, 34963), componentType: 5125, count: shape.indices.length, type: "SCALAR" });
    materials.push({ name: color, pbrMetallicRoughness: { baseColorFactor: [...channels(color), 1], metallicFactor: 0, roughnessFactor: 0.7 } });
    const node = nodes.push({ name, mesh: at }) - 1;
    if (!group) roots.push(node);
    else {
      let parent = groups.get(group);
      if (parent === undefined) {
        parent = nodes.push({ name: group, children: [] }) - 1;
        groups.set(group, parent);
        roots.push(parent);
      }
      nodes[parent]!.children!.push(node);
    }
    return { name, primitives: [{ attributes: { POSITION: at * 2 }, indices: at * 2 + 1, material: at }] };
  });
  const json = padded(strToU8(JSON.stringify({
    asset: { version: "2.0", generator: "BenchLedger demo" }, scene: 0, scenes: [{ nodes: roots }], nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: offset }]
  })), 0x20);
  const output = new Uint8Array(28 + json.length + offset);
  const data = new DataView(output.buffer);
  [0x46546c67, 2, output.length, json.length, 0x4e4f534a].forEach((value, at) => data.setUint32(at * 4, value, true));
  output.set(json, 20);
  data.setUint32(20 + json.length, offset, true);
  data.setUint32(24 + json.length, 0x004e4942, true);
  let at = 28 + json.length;
  for (const chunk of chunks) {
    output.set(chunk, at);
    at += chunk.length;
  }
  return output;
}

export interface SlicedPlate {
  /** The parts on the plate, already placed. */
  objects: { name: string; shape: Shape }[];
  filament: { profile: string; type: string; color: string; grams: number; meters: number; nozzle: number; bed: number; flow: number };
  process: { name: string; layer: number; walls: number; infill: number; pattern: string; brim: number; outerWall: number };
  minutes: number;
  picture: Uint8Array;
}

const PRINTER = "Bambu Lab P1S";
const xml = (body: string): Uint8Array => strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n${body}\n`);
const fixed = (value: number): string => String(Math.round(value * 1000) / 1000);

/** A sliced project laid out as Bambu Studio lays it out. The toolpaths are left out on purpose. */
export function slicedProject({ objects, filament, process, minutes, picture }: SlicedPlate): Uint8Array {
  const { profile, type, color, grams, meters, nozzle, bed, flow } = filament;
  const meshes = objects.map(({ shape: { positions, indices } }, at) => {
    const corners: string[] = [];
    for (let index = 0; index < positions.length; index += 3) corners.push(`<vertex x="${fixed(positions[index]!)}" y="${fixed(positions[index + 1]!)}" z="${fixed(positions[index + 2]!)}"/>`);
    const faces: string[] = [];
    for (let index = 0; index < indices.length; index += 3) faces.push(`<triangle v1="${indices[index]}" v2="${indices[index + 1]}" v3="${indices[index + 2]}"/>`);
    return `<object id="${at + 1}" type="model"><mesh><vertices>${corners.join("")}</vertices><triangles>${faces.join("")}</triangles></mesh></object>`;
  });
  const settings = {
    printer_model: PRINTER, printer_settings_id: `${PRINTER} 0.4 nozzle`, nozzle_diameter: ["0.4"], curr_bed_type: "Textured PEI Plate",
    print_settings_id: process.name, layer_height: String(process.layer), initial_layer_print_height: "0.2", wall_loops: String(process.walls), top_shell_layers: "5", bottom_shell_layers: "4",
    sparse_infill_density: `${process.infill}%`, sparse_infill_pattern: process.pattern, brim_type: process.brim ? "outer_only" : "no_brim", brim_width: String(process.brim), outer_wall_speed: [String(process.outerWall)],
    seam_position: "aligned", enable_support: "0", ironing_type: "no ironing",
    filament_settings_id: [profile], filament_type: [type], filament_colour: [color.toUpperCase()], nozzle_temperature: [String(nozzle)], textured_plate_temp: [String(bed)],
    filament_max_volumetric_speed: [String(flow)], fan_max_speed: ["40"]
  };
  const gcode = `; HEADER_BLOCK_START\n; BambuStudio 02.04.00.70\n; model printing time: ${minutes}m 0s\n; HEADER_BLOCK_END\n; Made up for the BenchLedger demo. There are no moves in this file, so nothing will print.\n`;
  const plain = (text: string): Uint8Array => strToU8(text);
  return zipSync({
    "[Content_Types].xml": xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="gcode" ContentType="text/x.gcode"/></Types>`),
    "_rels/.rels": xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/><Relationship Target="/Metadata/plate_1.png" Id="rel-2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/></Relationships>`),
    "3D/3dmodel.model": xml(`<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">BambuStudio-02.04.00.70</metadata><resources>${meshes.join("")}</resources><build>${objects.map((_, at) => `<item objectid="${at + 1}" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>`).join("")}</build></model>`),
    "Metadata/model_settings.config": xml(`<config>${objects.map(({ name }, at) => `<object id="${at + 1}"><metadata key="name" value="${name}"/><metadata key="extruder" value="1"/></object>`).join("")}<plate><metadata key="plater_id" value="1"/><metadata key="plater_name" value=""/>${objects.map((_, at) => `<model_instance><metadata key="object_id" value="${at + 1}"/></model_instance>`).join("")}</plate></config>`),
    "Metadata/project_settings.config": plain(JSON.stringify(settings, null, 2)),
    "Metadata/slice_info.config": xml(`<config><header><header_item key="X-BBL-Client-Type" value="slicer"/><header_item key="X-BBL-Client-Version" value="02.04.00.70"/></header><plate><metadata key="index" value="1"/><metadata key="printer_model_id" value="C12"/><metadata key="nozzle_diameters" value="0.4"/><metadata key="prediction" value="${minutes * 60}"/><metadata key="weight" value="${grams}"/><metadata key="support_used" value="false"/>${objects.map(({ name }, at) => `<object identify_id="${at + 1}" name="${name}" skipped="false"/>`).join("")}<filament id="1" type="${type}" color="${color.toUpperCase()}" used_m="${meters}" used_g="${grams}"/></plate></config>`),
    "Metadata/plate_1.json": plain(JSON.stringify({ bed_type: "textured_plate", nozzle_diameter: 0.4, version: 2, bbox_objects: objects.map(({ name }, at) => ({ id: at + 1, name, layer_height: process.layer })) })),
    "Metadata/plate_1.png": picture,
    "Metadata/plate_1.gcode": plain(gcode)
  }, { level: 6, mtime: "2026-01-01T12:00:00" });
}
