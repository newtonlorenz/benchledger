import { Allowance, MAX_PARTS, refuse } from "./limits.js";
import { cleanName, labelFromFile } from "./names.js";
import { cornerPicker, floatList, indexList } from "./parts.js";
import type { RawPart } from "./parts.js";

const MAX_LINE = 1_000_000;

interface Section {
  name: string;
  group: string;
  indices: ReturnType<typeof indexList>;
}

/**
 * Reads the parts of OBJ that describe shape: corners, faces, objects and groups.
 * Material files and textures are separate files, so colours are not available.
 */
export function readObj(bytes: Uint8Array, filename: string): { parts: RawPart[]; warnings: string[] } {
  const text = new TextDecoder().decode(bytes);
  const label = labelFromFile(filename);
  const corners = floatList();
  const allowance = new Allowance();
  const sections = new Map<string, Section>();
  /** The whole file as one part, once it has turned out to have too many groups. */
  let everything: Section | null = null;
  let object = "";
  let group = "";
  let current: Section | null = null;

  /** Exporters often return to a group they already started. */
  const sectionNow = (): Section => {
    if (everything) return everything;
    const section: Section = { name: group || object || label, group: group ? object : "", indices: indexList() };
    const key = `${section.group}\n${section.name}`;
    const earlier = sections.get(key);
    if (earlier) return earlier;
    if (sections.size < MAX_PARTS) {
      sections.set(key, section);
      return section;
    }
    everything = { name: label, group: "", indices: indexList() };
    for (const { indices } of sections.values()) everything.indices.append(indices.toArray());
    return everything;
  };

  const cornerIndex = (reference: string): number => {
    const number = Number(reference.split("/", 1)[0]);
    const index = number < 0 ? corners.length / 3 + number : number - 1;
    if (!Number.isInteger(number) || index < 0 || index >= corners.length / 3) refuse("This OBJ has faces that point at missing corners. Export it again.");
    return index;
  };

  for (const line of lines(text)) {
    if (line.length > MAX_LINE) refuse("This OBJ has a face with too many corners. Export it as triangles.");
    const [keyword, ...values] = line.trim().split(/\s+/u);
    if (keyword === "v") {
      allowance.take(1, 0);
      corners.push(coordinate(values[0]), coordinate(values[1]), coordinate(values[2]));
    } else if (keyword === "o") {
      object = cleanName(values.join(" "), "");
      group = "";
      current = null;
    } else if (keyword === "g") {
      group = cleanName(values.join(" "), "");
      current = null;
    } else if (keyword === "f") {
      if (values.length < 3) refuse("This OBJ has a face with fewer than three corners. Export it again.");
      current ??= sectionNow();
      const face = values.map(cornerIndex);
      allowance.take(0, face.length - 2);
      for (let at = 2; at < face.length; at += 1) current.indices.push(face[0]!, face[at - 1]!, face[at]!);
    }
  }

  const pick = cornerPicker(corners.toArray());
  const toPart = (section: Section, index: number): RawPart => ({
    id: `mesh-${index}`, name: section.name, group: section.group, color: null, ...pick(section.indices.toArray())
  });
  if (everything) return { parts: [toPart(everything, 0)], warnings: ["This file has more than 1,000 groups, so it is shown as one part."] };
  return { parts: [...sections.values()].map(toPart), warnings: [] };
}

function coordinate(value: string | undefined): number {
  return value === undefined ? NaN : Number(value);
}

function* lines(text: string): Generator<string> {
  for (let start = 0; start < text.length;) {
    const end = text.indexOf("\n", start);
    if (end !== start) yield text.slice(start, end === -1 ? text.length : end);
    start = end === -1 ? text.length : end + 1;
  }
}
