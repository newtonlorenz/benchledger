/** What a file is, judged from its name and, for pictures, its first bytes. */
import type { FileKind } from "../contract/index.js";

export interface Detected {
  kind: FileKind;
  mediaType: string;
}

const BINARY = "application/octet-stream";
const PLAIN = "text/plain";

const BY_EXTENSION = new Map<string, Detected>();

function add(kind: FileKind, mediaType: string, extensions: string): void {
  for (const extension of extensions.split(" ")) BY_EXTENSION.set(extension, { kind, mediaType });
}

add("model", "model/stl", "stl");
add("model", "model/step", "step stp");
add("model", "model/gltf-binary", "glb");
add("model", "model/gltf+json", "gltf");
add("model", "model/3mf", "3mf");
add("model", "model/obj", "obj");
add("model", "model/iges", "iges igs");
add("model", BINARY, "f3d f3z fcstd sldprt sldasm ipt iam 3dm skp blend ply amf brep x_t shapr");
add("slice", "model/3mf", "gcode.3mf");
add("gcode", "text/x-gcode", "gcode gco g nc tap ngc cnc");
add("gcode", BINARY, "bgcode");
add("board", PLAIN, "kicad_pcb kicad_sch kicad_pro kicad_mod kicad_sym kicad_dru brd sch drl xln");
add("board", "application/vnd.gerber", "gbr ger gbrjob gtl gbl gts gbs gto gbo gtp gbp gko gm1");
add("firmware", BINARY, "bin uf2 elf dfu");
add("firmware", PLAIN, "hex");
add("drawing", "image/svg+xml", "svg");
add("drawing", "image/vnd.dxf", "dxf");
add("drawing", "image/vnd.dwg", "dwg");
add("document", "application/pdf", "pdf");
add("document", PLAIN, "txt log ini cfg conf toml");
add("document", "text/markdown", "md markdown");
add("document", "text/csv", "csv");
add("document", "text/tab-separated-values", "tsv");
add("document", "text/html", "html htm");
add("document", "application/json", "json jsonl");
add("document", "application/yaml", "yaml yml");
add("document", "application/xml", "xml");
add("document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx");
add("document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx");
add("document", "application/vnd.oasis.opendocument.text", "odt");
add("document", "application/vnd.oasis.opendocument.spreadsheet", "ods");
add("code", "text/x-openscad", "scad");
add("code", "text/x-python", "py");
add("code", "text/x-c", "ino c cc cpp h hh hpp");
add("code", "text/javascript", "js mjs cjs");
add("code", PLAIN, "ts rs go java lua sh rb sql css");
add("image", "image/png", "png");
add("image", "image/jpeg", "jpg jpeg");
add("image", "image/webp", "webp");
add("image", "image/gif", "gif");
add("image", "image/avif", "avif");
add("image", "image/heic", "heic heif");
add("image", "image/tiff", "tif tiff");
add("image", "image/bmp", "bmp");
add("other", "application/zip", "zip");

/** The lower-case ending of a file name, treating ".gcode.3mf" as one. Empty when there is none. */
export function extensionOf(name: string): string {
  const match = /\.(gcode\.3mf|[^./\\]+)$/iu.exec(name.trim());
  return match ? match[1]!.toLowerCase() : "";
}

/**
 * A 3MF is called a model unless its name or first bytes show a sliced plate.
 * Reading the whole file settles it: a sliced one has `meta.slice.plates`.
 */
export function detectFile(name: string, head?: Uint8Array): Detected {
  const extension = extensionOf(name);
  const picture = head && imageTypeOf(head);
  if (picture) return { kind: "image", mediaType: picture };
  const known = BY_EXTENSION.get(extension);
  if (!known) return { kind: "other", mediaType: head && looksLikeText(head) ? PLAIN : BINARY };
  // Named like a picture but not one: never treat it, or serve it, as one.
  if (known.kind === "image" && head) return { kind: "other", mediaType: BINARY };
  if (extension === "3mf" && head && /Metadata\/plate_\d+\.gcode/u.test(latin(head))) return { ...known, kind: "slice" };
  if (extension === "pdf" && /\b(?:drawing|schematic|blueprint|template|stencil|layout)s?\b/iu.test(name.replace(/[_\d.-]+/gu, " "))) return { ...known, kind: "drawing" };
  return { ...known };
}

/** The media type of a picture from its first bytes, or null when they are not one we know. */
export function imageTypeOf(bytes: Uint8Array): string | null {
  const start = latin(bytes.subarray(0, 32));
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("GIF87a") || start.startsWith("GIF89a")) return "image/gif";
  if (start.startsWith("RIFF") && start.startsWith("WEBP", 8)) return "image/webp";
  if (start.startsWith("II*\0") || start.startsWith("MM\0*")) return "image/tiff";
  // "BM" alone is too common, so the reserved bytes and header offset must fit as well.
  if (start.startsWith("BM") && start.startsWith("\0\0\0\0", 6) && bytes.length >= 14) return "image/bmp";
  if (start.startsWith("ftyp", 4)) {
    const brand = start.slice(8, 12);
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (/^(?:hei[cxms]|hev[cx]|mif1|msf1)$/u.test(brand)) return "image/heic";
  }
  return null;
}

/** True when the bytes of this type are text a person could read. */
export function isTextType(mediaType: string): boolean {
  return mediaType.startsWith("text/") || /^(?:application\/(?:json|yaml|xml|vnd\.gerber)|model\/(?:gltf\+json|obj|step|iges)|image\/(?:svg\+xml|vnd\.dxf))$/u.test(mediaType);
}

function looksLikeText(head: Uint8Array): boolean {
  if (head.length === 0 || head.includes(0)) return false;
  // The sample may stop inside a character, which streaming mode allows.
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

const latin = (bytes: Uint8Array): string => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");

const SERVED_AS_IS = new Set([
  "image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/bmp", "image/tiff", "image/heic",
  "application/pdf", "application/json", "application/zip",
  "model/stl", "model/step", "model/obj", "model/3mf", "model/gltf-binary"
]);

/** The type to put on a response. Anything a browser might run becomes plain text or a plain download. */
export function safeMediaType(mediaType: string): string {
  const type = mediaType.split(";")[0]!.trim().toLowerCase();
  if (SERVED_AS_IS.has(type)) return type;
  return type.startsWith("text/") && type !== "text/html" ? "text/plain; charset=utf-8" : BINARY;
}

const MAX_NAME = 200;

/** A file name that is safe to show, store and offer as a download on any system. */
export function safeFileName(name: string): string {
  const base = name.normalize("NFC").toWellFormed().split(/[/\\]/u).at(-1) ?? "";
  let safe = base
    // Control characters, and the marks that make "gpj.exe" read as "exe.jpg".
    .replace(/[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, "")
    .replace(/[<>:"|?*]/gu, "_")
    .trim()
    .replace(/[. ]+$/u, "");
  if (/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/iu.test(safe)) safe = `_${safe}`;
  if (safe.length > MAX_NAME) {
    const ending = /(?:\.[^.\s]{1,12}){1,2}$/u.exec(safe)?.[0] ?? "";
    safe = safe.slice(0, MAX_NAME - ending.length).replace(/[\ud800-\udbff]$/u, "").replace(/[. ]+$/u, "") + ending;
  }
  return safe || "file";
}
