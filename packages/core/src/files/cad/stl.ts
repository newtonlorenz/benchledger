import { MAX_TRIANGLES, refuse, refuseTriangles } from "./limits.js";
import { cleanName, labelFromFile } from "./names.js";
import { countingIndices, floatList } from "./parts.js";
import type { RawPart } from "./parts.js";

const HEADER_BYTES = 84;
const TRIANGLE_BYTES = 50;

/** An STL is always one part, and never says its units. */
export function readStl(bytes: Uint8Array, filename: string): RawPart[] {
  const positions = isText(bytes) ? readText(bytes) : readBinary(bytes);
  return [{
    id: "mesh-0",
    name: cleanName(filename.replace(/\.stl$/iu, ""), labelFromFile(filename)),
    group: "",
    color: null,
    positions,
    indices: countingIndices(positions.length / 3)
  }];
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function isText(bytes: Uint8Array): boolean {
  // Many programs start binary files with "solid" too, so trust an exact binary length first.
  if (bytes.length >= HEADER_BYTES && HEADER_BYTES + view(bytes).getUint32(80, true) * TRIANGLE_BYTES === bytes.length) return false;
  // Text never holds zero bytes. This way a damaged binary file is reported as one.
  const start = bytes.subarray(0, 512);
  return !start.includes(0) && /^(?:\u00ef\u00bb\u00bf)?\s*solid\b/iu.test(new TextDecoder("latin1").decode(start));
}

function readBinary(bytes: Uint8Array): Float32Array {
  if (bytes.length < HEADER_BYTES) refuse("This is not a complete STL file. Export it again.");
  const data = view(bytes);
  const count = data.getUint32(80, true);
  if (HEADER_BYTES + count * TRIANGLE_BYTES !== bytes.length) {
    refuse("This STL does not hold the number of triangles it claims. It may be cut short. Export or upload it again.");
  }
  if (count > MAX_TRIANGLES) refuseTriangles();
  const positions = new Float32Array(count * 9);
  for (let triangle = 0; triangle < count; triangle += 1) {
    // Skip the stored normal: it is often zero or wrong, and the corners already say which way is out.
    const start = HEADER_BYTES + triangle * TRIANGLE_BYTES + 12;
    for (let value = 0; value < 9; value += 1) positions[triangle * 9 + value] = data.getFloat32(start + value * 4, true);
  }
  return positions;
}

function readText(bytes: Uint8Array): Float32Array {
  const text = new TextDecoder("latin1").decode(bytes);
  const positions = floatList();
  for (const [, x, y, z] of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/giu)) {
    positions.push(Number(x), Number(y), Number(z));
    if (positions.length > MAX_TRIANGLES * 9) refuseTriangles();
  }
  let triangles = 0;
  for (const _ of text.matchAll(/\bendfacet\b/giu)) triangles += 1;
  if (!triangles || triangles * 9 !== positions.length) refuse("This text STL is incomplete. Export or upload it again.");
  return positions.toArray();
}
