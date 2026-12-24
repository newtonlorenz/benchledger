/** Reads a stored file and says what is in it, with previews where they make sense. */
import { createReadStream } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { BenchError, boundsOf, encodeMesh } from "../contract/index.js";
import type { FileMeta, MeshDocument, MeshPart } from "../contract/index.js";
import { detectFile, extensionOf, isTextType } from "./detect.js";
import { readGcodeInfo, readGcodeThumbnail } from "./gcode.js";
import { readPicture } from "./pictures.js";
import { cleanText, plainSize } from "./plain.js";
import { read3mf } from "./threemf.js";
import type { AnalysisInput, AnalysisResult } from "./types.js";

const MB = 1024 ** 2;
/** Past these sizes a preview takes too much time or memory for a small home server. */
const PREVIEW_LIMITS: Readonly<Record<string, number>> = { step: 40 * MB, stp: 40 * MB, stl: 100 * MB, obj: 100 * MB, glb: 100 * MB, kicad_pcb: 20 * MB };
const MAX_PICTURE = 100 * MB;
const MAX_TEXT = 64 * MB;
const HEAD = 4096;

const NONE: AnalysisResult = { status: "none", meta: {} };

/** Never throws. A file that cannot be read gives status "failed", and one too big to preview gives "none"; both say why in `meta.error`. */
export async function analyseFile(input: AnalysisInput): Promise<AnalysisResult> {
  try {
    if (input.size === 0) throw new BenchError("invalid", "This file is empty. Upload it again.");
    return await read(input);
  } catch (error) {
    if (!(error instanceof BenchError)) return { status: "failed", meta: { error: "This file could not be read. It may be damaged, so check that it opens elsewhere and upload it again." } };
    return { status: error.code === "too_large" ? "none" : "failed", meta: { error: error.message } };
  }
}

async function read(input: AnalysisInput): Promise<AnalysisResult> {
  const { path, name, size } = input;
  const type = detectFile(name, await readHead(path));
  const extension = extensionOf(name);
  if (type.kind === "image") return readImage(path, size);
  // The name promised a picture but the bytes are something else.
  if (detectFile(name).kind === "image") throw new BenchError("unsupported", "This is not a picture BenchLedger knows. Save it as a JPEG or PNG and upload that.");
  const limit = PREVIEW_LIMITS[extension];
  if (limit !== undefined && size > limit) {
    throw new BenchError("too_large", `This file is ${plainSize(size)}. Previews stop at ${plainSize(limit)}, but the file is stored and can be downloaded.`);
  }
  switch (extension) {
    case "stl":
    case "step":
    case "stp":
    case "glb":
    case "obj":
      return readModel(path, name, extension);
    case "3mf":
    case "gcode.3mf":
      return readSlicerProject(path);
    case "kicad_pcb":
      return readBoard(path);
    case "pdf":
    case "svg":
      return NONE;
  }
  if (type.kind === "gcode") return readToolpath(path);
  // Models and drawings can be written as text, but nobody wants to know how many lines they have.
  const isReadable = isTextType(type.mediaType) && !/^(?:model|image)\//u.test(type.mediaType);
  return isReadable && size <= MAX_TEXT ? readText(path) : NONE;
}

async function readHead(path: string): Promise<Uint8Array> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD), 0, HEAD, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

async function readImage(path: string, size: number): Promise<AnalysisResult> {
  if (size > MAX_PICTURE) throw new BenchError("too_large", `This picture is ${plainSize(size)}. Previews stop at ${plainSize(MAX_PICTURE)}, but the file is stored and can be downloaded.`);
  const { width, height, thumb, view } = await readPicture(path);
  return { status: "ready", meta: { image: { width, height } }, thumb, view };
}

async function readModel(path: string, name: string, extension: string): Promise<AnalysisResult> {
  // The geometry libraries are large, so they are only loaded for files that need them.
  const { loadModel } = await import("./geometry.js");
  const { parts, warnings } = await loadModel(await readFile(path), name);
  const format = extension === "stp" ? "STEP" : extension.toUpperCase();
  return { status: "ready", meta: { model: await modelFacts(format, parts, warnings) }, ...(await shapePreviews(parts, warnings)) };
}

async function readBoard(path: string): Promise<AnalysisResult> {
  const { loadBoard } = await import("./geometry.js");
  const { parts, warnings, board } = await loadBoard(await readFile(path));
  return { status: "ready", meta: { board: { ...board, ...(warnings.length > 0 ? { warnings } : {}) } }, ...(await shapePreviews(parts, warnings)) };
}

async function readSlicerProject(path: string): Promise<AnalysisResult> {
  const { slice, thumbnail, parts, warnings } = await read3mf(path);
  const meta: FileMeta = {};
  if (slice) meta.slice = slice;
  if (parts.length > 0) meta.model = await modelFacts("3MF", parts, warnings);
  const shape = parts.length > 0 ? await shapePreviews(parts, warnings) : {};
  const picture = thumbnail ? await smallPicture(thumbnail) : {};
  const result = { ...picture, ...shape, ...(picture.thumb ? { thumb: picture.thumb } : {}) };
  if (!slice && parts.length === 0 && !picture.thumb) {
    throw new BenchError("unsupported", warnings[0] ?? "There is nothing to show in this 3MF. Export it again from your slicer or CAD program.");
  }
  // Without a shape to hang them on, the reasons still need a place to be read.
  if (parts.length === 0 && warnings.length > 0) meta.error = warnings.join(" ");
  return { status: "ready", meta, ...result };
}

async function readToolpath(path: string): Promise<AnalysisResult> {
  const slice = await readGcodeInfo(path);
  const thumbnail = await readGcodeThumbnail(path);
  const picture = thumbnail ? await smallPicture(thumbnail) : {};
  return slice || picture.thumb ? { status: "ready", meta: slice ? { slice } : {}, ...picture } : NONE;
}

/** A picture found inside another file. A broken one is not worth failing the file for. */
async function smallPicture(bytes: Uint8Array): Promise<Pick<AnalysisResult, "thumb" | "view">> {
  try {
    const { thumb, view } = await readPicture(bytes);
    return { thumb, view };
  } catch {
    return {};
  }
}

async function readText(path: string): Promise<AnalysisResult> {
  let lines = 0;
  let last = 10;
  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) {
    if (chunk.includes(0)) return NONE;
    for (let at = chunk.indexOf(10); at >= 0; at = chunk.indexOf(10, at + 1)) lines += 1;
    last = chunk.at(-1) ?? last;
  }
  return { status: "ready", meta: { text: { lines: last === 10 ? lines : lines + 1 } } };
}

/**
 * Frees the file and the first copies of its shape before the pictures need
 * room. Only the process that reads files offers this; elsewhere it does nothing.
 */
const makeRoom = (): void => globalThis.gc?.();

async function modelFacts(format: string, parts: MeshPart[], warnings: string[]): Promise<NonNullable<FileMeta["model"]>> {
  makeRoom();
  const { meshVolumeCm3 } = await import("./render.js");
  const { min, max } = boundsOf(parts);
  const length = (axis: 0 | 1 | 2): number => Math.round((max[axis] - min[axis]) * 100) / 100;
  const partNames = parts.slice(0, 100).map((part) => cleanText(part.name) ?? "Part");
  return {
    format,
    parts: parts.length,
    triangles: parts.reduce((total, part) => total + part.indices.length / 3, 0),
    size: { x: length(0), y: length(1), z: length(2) },
    volumeCm3: meshVolumeCm3(parts),
    partNames,
    ...(warnings.length > 0 ? { warnings } : {})
  };
}

async function shapePreviews(parts: MeshPart[], warnings: string[]): Promise<Pick<AnalysisResult, "thumb" | "view" | "mesh">> {
  const document: MeshDocument = { parts, ...boundsOf(parts), warnings };
  const mesh = encodeMesh(document);
  makeRoom();
  try {
    const { renderMesh } = await import("./render.js");
    return { mesh, ...(await renderMesh(document)) };
  } catch {
    // The interactive view still works without a picture.
    return { mesh };
  }
}
