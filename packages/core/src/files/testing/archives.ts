/** Builds small archives and 3MF projects in memory. Everything in them is made up. */
import { crc32, deflateRawSync } from "node:zlib";

const utf8 = (value: string | Uint8Array): Uint8Array => (typeof value === "string" ? new TextEncoder().encode(value) : value);

export interface RawEntry {
  name: string;
  data: string | Uint8Array;
  /** Stored as it is instead of packed. */
  stored?: boolean;
  /** Lies to tell in the index. */
  claimedSize?: number;
  claimedCrc?: number;
  claimedOffset?: number;
  flags?: number;
  method?: number;
  /** Writes sizes the way archives over 4 GB do. */
  zip64?: boolean;
}

/** A ZIP writer that does exactly what it is told, including things no honest program would. */
export function rawZip(entries: readonly RawEntry[], options: { claimedCount?: number; zip64?: boolean } = {}): Uint8Array {
  const blocks: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const data = utf8(entry.data);
    const name = Buffer.from(entry.name, "utf8");
    const packed = entry.stored ? Buffer.from(data) : deflateRawSync(data);
    const method = entry.method ?? (entry.stored ? 0 : 8);
    const crc = entry.claimedCrc ?? crc32(data);
    const size = entry.claimedSize ?? data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const extra = Buffer.alloc(entry.zip64 ? 28 : 0);
    if (entry.zip64) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(size), 4);
      extra.writeBigUInt64LE(BigInt(packed.length), 12);
      extra.writeBigUInt64LE(BigInt(entry.claimedOffset ?? offset), 20);
    }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(entry.flags ?? 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(entry.zip64 ? 0xffffffff : packed.length, 20);
    central.writeUInt32LE(entry.zip64 ? 0xffffffff : size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(entry.zip64 ? 0xffffffff : (entry.claimedOffset ?? offset), 42);
    blocks.push(local, name, packed);
    index.push(central, name, extra);
    offset += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(index);
  const count = options.claimedCount ?? entries.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(options.zip64 ? 0xffff : count, 8);
  end.writeUInt16LE(options.zip64 ? 0xffff : count, 10);
  end.writeUInt32LE(options.zip64 ? 0xffffffff : directory.length, 12);
  end.writeUInt32LE(options.zip64 ? 0xffffffff : offset, 16);
  const large = Buffer.alloc(options.zip64 ? 76 : 0);
  if (options.zip64) {
    large.writeUInt32LE(0x06064b50, 0);
    large.writeBigUInt64LE(44n, 4);
    large.writeBigUInt64LE(BigInt(count), 24);
    large.writeBigUInt64LE(BigInt(count), 32);
    large.writeBigUInt64LE(BigInt(directory.length), 40);
    large.writeBigUInt64LE(BigInt(offset), 48);
    large.writeUInt32LE(0x07064b50, 56);
    large.writeBigUInt64LE(BigInt(offset + directory.length), 64);
    large.writeUInt32LE(1, 72);
  }
  return new Uint8Array(Buffer.concat([...blocks, directory, large, end]));
}

/** A box as 3MF text, one corner at the origin, with triangles facing out. */
export function boxMesh(x: number, y: number, z: number, triangleAttributes = ""): string {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((corner) => `<vertex x="${corner & 1 ? x : 0}" y="${corner & 2 ? y : 0}" z="${corner & 4 ? z : 0}"/>`);
  const faces = [[0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5]];
  return `<mesh><vertices>${corners.join("")}</vertices><triangles>${faces.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}" ${triangleAttributes}/>`).join("")}</triangles></mesh>`;
}

export function modelXml(resources: string, build: string, options: { unit?: string; application?: string } = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="${options.unit ?? "millimeter"}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
 ${options.application ? `<metadata name="Application">${options.application}</metadata><metadata name="Title">Demo</metadata>` : ""}
 <resources>${resources}</resources>
 <build>${build}</build>
</model>`;
}

/** Part of the settings Bambu Studio saves, for a printer with two nozzles and three filaments loaded. */
export const PROJECT_SETTINGS = {
  printer_model: "Bambu Lab H2D",
  printer_settings_id: "Bambu Lab H2D 0.4 nozzle",
  print_settings_id: "0.20mm Demo",
  layer_height: "0.2",
  initial_layer_print_height: "0.25",
  nozzle_diameter: ["0.4", "0.4"],
  nozzle_volume_type: ["Standard", "Standard"],
  curr_bed_type: "Textured PEI Plate",
  filament_type: ["PLA", "PETG", "TPU"],
  filament_colour: ["#FFFFFF", "#112233FF", "#00000000"],
  filament_settings_id: ["Demo PLA", "Demo PETG", "Demo TPU"],
  filament_self_index: ["1", "1", "2", "2", "3"],
  filament_extruder_variant: ["Direct Drive Standard", "Direct Drive High Flow", "Direct Drive Standard", "Direct Drive High Flow", "Direct Drive Standard"],
  nozzle_temperature: ["220", "225", "250", "255", "230"],
  filament_max_volumetric_speed: ["21", "29", "8", "12", "3"],
  textured_plate_temp: ["55", "70", "35"],
  hot_plate_temp: ["60", "75", "40"],
  chamber_temperatures: ["0", "0", "0"],
  fan_max_speed: ["100", "40", "80"],
  wall_loops: "3",
  top_shell_layers: "5",
  bottom_shell_layers: "4",
  sparse_infill_density: "15%",
  sparse_infill_pattern: "gyroid",
  print_extruder_variant: ["Direct Drive Standard", "Direct Drive High Flow"],
  outer_wall_speed: ["150", "300"],
  brim_type: "auto_brim",
  brim_width: "5",
  seam_position: "aligned",
  ironing_type: "no ironing",
  enable_support: "0",
  support_type: "tree(auto)"
};

export const MODEL_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="8">
    <metadata key="name" value="Lamp"/>
    <metadata key="extruder" value="1"/>
    <part id="1" subtype="normal_part"><metadata key="name" value="Lamp &amp; base"/><metadata key="extruder" value="0"/></part>
    <part id="2" subtype="normal_part"><metadata key="name" value="Lamp ring"/><metadata key="extruder" value="2"/></part>
    <part id="3" subtype="modifier_part"><metadata key="name" value="Denser here"/><metadata key="extruder" value="3"/></part>
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value="Shades"/>
    <model_instance><metadata key="object_id" value="8"/><metadata key="instance_id" value="0"/></model_instance>
  </plate>
</config>`;

export const SLICE_INFO = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header><header_item key="X-BBL-Client-Type" value="slicer"/></header>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="printer_model_id" value=""/>
    <metadata key="nozzle_diameters" value="0.4,0.4"/>
    <metadata key="prediction" value="5430"/>
    <metadata key="weight" value="42.35"/>
    <metadata key="support_used" value="true"/>
    <object identify_id="1" name="Lamp" skipped="false" />
    <object identify_id="2" name="Left out" skipped="true" />
    <filament id="1" type="PLA" color="#FFFFFF" used_m="10.50" used_g="31.35" nozzle_diameter="0.40"/>
    <filament id="2" type="PETG" color="#112233" used_m="3.50" used_g="11.00" nozzle_diameter="0.40"/>
    <layer_filament_lists><layer_filament_list filament_list="0" layer_ranges="0 9" /></layer_filament_lists>
  </plate>
</config>`;

/** The parts of a Bambu Studio project: two printed pieces in their own file, and one modifier. */
export function bambuFiles(options: { sliced: boolean; thumbnail?: Uint8Array }): Record<string, string | Uint8Array> {
  const component = (id: number, transform: string): string => `<component p:path="/3D/Objects/lamp.model" objectid="${id}" transform="${transform}"/>`;
  return {
    "[Content_Types].xml": "<Types/>",
    "_rels/.rels": `<Relationships><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
    "3D/3dmodel.model": modelXml(
      `<object id="8" type="model"><components>${component(1, "1 0 0 0 1 0 0 0 1 0 0 0")}${component(2, "1 0 0 0 1 0 0 0 1 0 0 10")}${component(3, "1 0 0 0 1 0 0 0 1 0 0 0")}</components></object>`,
      `<item objectid="8" transform="1 0 0 0 1 0 0 0 1 100 50 0" printable="1"/>`,
      { application: "BambuStudio-02.09.01.70" }
    ),
    "3D/Objects/lamp.model": modelXml([boxMesh(40, 30, 10), boxMesh(40, 30, 5), boxMesh(400, 400, 400)].map((mesh, index) => `<object id="${index + 1}" type="model">${mesh}</object>`).join(""), ""),
    "Metadata/project_settings.config": JSON.stringify(PROJECT_SETTINGS),
    "Metadata/model_settings.config": MODEL_SETTINGS,
    "Metadata/slice_info.config": options.sliced ? SLICE_INFO : `<config><header><header_item key="X-BBL-Client-Type" value="slicer"/></header></config>`,
    ...(options.thumbnail ? { "Metadata/plate_1.png": options.thumbnail } : {}),
    ...(options.sliced
      ? {
        "Metadata/plate_1.gcode": "; HEADER_BLOCK_START\n",
        "Metadata/plate_1.json": JSON.stringify({ bed_type: "textured_plate", bbox_objects: [{ name: "Lamp", layer_height: 0.20000000298023224 }, { name: "wipe_tower", layer_height: 0.4 }] })
      }
      : {})
  };
}

export const zipOf = (files: Record<string, string | Uint8Array>): Uint8Array => rawZip(Object.entries(files).map(([name, data]) => ({ name, data })));
