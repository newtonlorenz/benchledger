/** Turns model and board files into viewer geometry: millimetres, Z up, one entry per part. */
import type { FileMeta } from "../contract/entities.js";
import { BenchError } from "../contract/errors.js";
import { boundsOf } from "../contract/mesh.js";
import type { MeshPart } from "../contract/mesh.js";
import { readGlb } from "./cad/glb.js";
import { readBoard } from "./cad/kicad-board.js";
import { MAX_MODEL_BYTES, refuse, refuseSize } from "./cad/limits.js";
import { readObj } from "./cad/obj.js";
import { finishParts } from "./cad/parts.js";
import type { RawPart } from "./cad/parts.js";
import { readStep } from "./cad/step.js";
import { readStl } from "./cad/stl.js";

interface Loaded {
  parts: RawPart[];
  warnings: string[];
}

const NO_UNITS = (format: string): string => `${format} files do not say their units. Sizes are read as millimetres.`;

/** Reads an STL, STEP, GLB or OBJ file. Every refusal is a BenchError whose message can be shown as it is. */
export async function loadModel(bytes: Uint8Array, name: string): Promise<{ parts: MeshPart[]; warnings: string[] }> {
  if (!bytes.length) refuse("This file is empty. Upload it again.");
  if (bytes.length > MAX_MODEL_BYTES) refuseSize("This model is larger than 100 MB. Export it with a coarser mesh.");
  return readSafely(async () => {
    const { parts: raw, warnings } = await readModel(bytes, name);
    const parts = finishParts(raw);
    return { parts, warnings: [...warnings, ...sizeWarnings(parts)] };
  });
}

/** Reads a KiCad board (.kicad_pcb). */
export async function loadBoard(bytes: Uint8Array): Promise<{ parts: MeshPart[]; warnings: string[]; board: NonNullable<FileMeta["board"]> }> {
  if (!bytes.length) refuse("This file is empty. Upload it again.");
  return readSafely(async () => {
    const { parts, warnings, board } = readBoard(bytes);
    return { parts: finishParts(parts), warnings, board };
  });
}

async function readModel(bytes: Uint8Array, name: string): Promise<Loaded> {
  switch (/\.([^.]+)$/u.exec(name)?.[1]?.toLowerCase()) {
    case "stl":
      return { parts: readStl(bytes, name), warnings: [NO_UNITS("STL")] };
    case "obj": {
      const { parts, warnings } = readObj(bytes, name);
      return { parts, warnings: [NO_UNITS("OBJ"), ...warnings] };
    }
    case "glb":
      return readGlb(bytes);
    case "step":
    case "stp":
      return readStep(bytes, name);
    case "gltf":
      return refuse("A .gltf file keeps its shape in other files. Export it as .glb instead.");
    default:
      return refuse("The viewer reads STL, STEP, GLB and OBJ. Export the model in one of those formats.");
  }
}

/** Library errors can quote file contents, so only our own messages get out. */
async function readSafely<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof BenchError) throw error;
    return refuse("This file could not be read. Check that it opens in your CAD program, then export it again.");
  }
}

function sizeWarnings(parts: readonly MeshPart[]): string[] {
  const { min, max } = boundsOf(parts);
  const largest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  if (largest < 0.5) return ["This model is less than half a millimetre across. Check the units used for the export."];
  if (largest > 20_000) return ["This model is more than 20 metres across. Check the units used for the export."];
  return [];
}
