/** Reads STEP with Open CASCADE, compiled to WebAssembly in occt-import-js. */
import { createRequire } from "node:module";
import { hexFromLinear } from "./colors.js";
import { MAX_TRIANGLES, refuse, refuseSize, refuseTriangles } from "./limits.js";
import { cleanName, groupPath, labelFromFile } from "./names.js";
import type { RawPart } from "./parts.js";

const MAX_NODES = 20_000;
const MAX_DEPTH = 64;

interface OcctNode {
  name?: unknown;
  meshes?: number[];
  children?: OcctNode[];
}

interface OcctMesh {
  name?: unknown;
  color?: unknown;
  attributes: { position: { array: number[] } };
  index: { array: number[] };
  brep_faces?: { first: number; last: number; color: unknown }[];
}

interface OcctResult {
  success: boolean;
  root?: OcctNode;
  meshes?: OcctMesh[];
}

interface Occt {
  ReadStepFile(bytes: Uint8Array, options: Record<string, string | number>): OcctResult;
}

/** How closely flat triangles follow a curve: a share of the part's size, and an angle in radians. */
const FINE = { linearDeflection: 0.001, angularDeflection: 0.25 };
const COARSE = { linearDeflection: 0.004, angularDeflection: 0.6 };

export async function readStep(bytes: Uint8Array, filename: string): Promise<{ parts: RawPart[]; warnings: string[] }> {
  let result = await convert(bytes, FINE);
  if (countTriangles(result) > MAX_TRIANGLES) result = await convert(bytes, COARSE);
  if (countTriangles(result) > MAX_TRIANGLES) refuseTriangles();
  const meshes = result.meshes ?? [];
  if (!result.success || !meshes.length) refuse("This STEP file could not be read. Export the solid bodies to STEP again.");

  const groups = groupsByMesh(result.root);
  const label = labelFromFile(filename);
  const several = meshes.length > 1;
  const parts = meshes.map((mesh, index): RawPart => ({
    id: `mesh-${index}`,
    name: isRealName(mesh.name) ? cleanName(mesh.name, label) : several ? `${label} (${index + 1})` : label,
    group: groups.get(index) || (several ? label : ""),
    color: mainColor(mesh),
    positions: Float32Array.from(mesh.attributes.position.array),
    indices: Uint32Array.from(mesh.index.array)
  }));
  return { parts, warnings: ["Curves are simplified for viewing. Measure fits in your CAD program."] };
}

async function convert(bytes: Uint8Array, detail: typeof FINE): Promise<OcctResult> {
  // A fresh instance each time, so memory from one file is never kept for the next.
  const start = createRequire(import.meta.url)("occt-import-js") as (options: { print: () => void; printErr: () => void }) => Promise<Occt>;
  // It prints parts of damaged files, which must not reach logs or a client that listens to standard output.
  const occt = await start({ print: () => undefined, printErr: () => undefined });
  return occt.ReadStepFile(bytes, { linearUnit: "millimeter", linearDeflectionType: "bounding_box_ratio", ...detail });
}

function countTriangles({ meshes = [] }: OcctResult): number {
  return meshes.reduce((sum, mesh) => sum + mesh.index.array.length / 3, 0);
}

function groupsByMesh(root: OcctNode | undefined): Map<number, string> {
  const groups = new Map<number, string>();
  let count = 0;
  const visit = (node: OcctNode, path: readonly string[]): void => {
    count += 1;
    if (count > MAX_NODES || path.length > MAX_DEPTH) refuseSize("This STEP file has too many nested parts. Export a simpler assembly.");
    for (const index of node.meshes ?? []) groups.set(index, groupPath(path));
    const inner = isRealName(node.name) && !/^assembly$/iu.test(node.name.trim()) ? [...path, cleanName(node.name, "")] : path;
    for (const child of node.children ?? []) visit(child, inner);
  };
  if (root) visit(root, []);
  return groups;
}

/** CAD programs fill in placeholders when the maker did not name a part. */
function isRealName(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && !/^(?:open\s*cascade(?:\s+step)?\s+(?:translator|processor)|unnamed|solid\s*\d*$)/iu.test(value.trim());
}

/** Faces can be painted over the colour of their body. The part gets the colour that covers most of it. */
export function mainColor({ color, brep_faces: faces = [] }: Pick<OcctMesh, "color" | "brep_faces">): string | null {
  const body = hexFromLinear(color);
  const totals = new Map<string | null, number>();
  for (const face of faces) {
    const visible = hexFromLinear(face.color) ?? body;
    totals.set(visible, (totals.get(visible) ?? 0) + face.last - face.first + 1);
  }
  let best = body;
  for (const [candidate, total] of totals) if (total > (totals.get(best) ?? 0)) best = candidate;
  return best;
}
