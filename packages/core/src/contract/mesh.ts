/**
 * Geometry as the viewer receives it: millimetres, Z up, one entry per part.
 *
 * On the wire it is one binary block so a browser can use it without copying:
 *   "BLM1" | uint32 header length | header JSON, space-padded to 4 bytes | float32 positions... | uint32 indices...
 * Numbers are little-endian. Offsets in the header are byte offsets from the end of the padded header.
 */

export interface PcbPartInfo {
  kind: "board" | "copper" | "footprint";
  side: "top" | "bottom" | "both";
  reference?: string;
  value?: string;
  footprint?: string;
}

export interface MeshPart {
  /** Stable within one file. */
  id: string;
  name: string;
  /** Parent assembly or plate name; empty at the top level. */
  group: string;
  /** #rrggbb */
  color: string;
  positions: Float32Array;
  indices: Uint32Array;
  pcb?: PcbPartInfo;
}

export interface MeshDocument {
  parts: MeshPart[];
  /** Overall bounds in millimetres. */
  min: [number, number, number];
  max: [number, number, number];
  warnings: string[];
}

interface Header {
  parts: (Omit<MeshPart, "positions" | "indices"> & { p: [offset: number, length: number]; i: [offset: number, length: number] })[];
  min: [number, number, number];
  max: [number, number, number];
  warnings: string[];
}

const MAGIC = 0x314d4c42; // "BLM1"

export function boundsOf(parts: readonly Pick<MeshPart, "positions">[]): Pick<MeshDocument, "min" | "max"> {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of parts) {
    for (let index = 0; index < positions.length; index += 1) {
      const axis = (index % 3) as 0 | 1 | 2;
      const value = positions[index]!;
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}

export function encodeMesh(document: MeshDocument): Uint8Array {
  let offset = 0;
  const header: Header = {
    min: document.min,
    max: document.max,
    warnings: document.warnings,
    parts: document.parts.map(({ positions, indices, ...rest }) => {
      const p: [number, number] = [offset, positions.length];
      offset += positions.byteLength;
      const i: [number, number] = [offset, indices.length];
      offset += indices.byteLength;
      return { ...rest, p, i };
    })
  };
  const json = new TextEncoder().encode(JSON.stringify(header));
  const headerLength = Math.ceil(json.length / 4) * 4;
  const output = new Uint8Array(8 + headerLength + offset);
  const view = new DataView(output.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, headerLength, true);
  output.fill(0x20, 8, 8 + headerLength);
  output.set(json, 8);
  document.parts.forEach((part, index) => {
    const entry = header.parts[index]!;
    output.set(new Uint8Array(part.positions.buffer, part.positions.byteOffset, part.positions.byteLength), 8 + headerLength + entry.p[0]);
    output.set(new Uint8Array(part.indices.buffer, part.indices.byteOffset, part.indices.byteLength), 8 + headerLength + entry.i[0]);
  });
  return output;
}

export function decodeMesh(buffer: ArrayBuffer): MeshDocument {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8 || view.getUint32(0, true) !== MAGIC) throw new Error("This is not BenchLedger geometry");
  const headerLength = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerLength))) as Header;
  const start = 8 + headerLength;
  return {
    min: header.min,
    max: header.max,
    warnings: header.warnings,
    parts: header.parts.map(({ p, i, ...rest }) => ({
      ...rest,
      positions: new Float32Array(buffer, start + p[0], p[1]),
      indices: new Uint32Array(buffer, start + i[0], i[1])
    }))
  };
}
