/**
 * Sending stored files so that none can ever run as part of the app.
 *
 * Only listed media types are named to the browser; everything else, including
 * web pages, SVG and scripts, goes out as plain bytes to be saved.
 */
import { open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import type { FastifyReply, FastifyRequest } from "fastify";
import { BenchError } from "@benchledger/core";
import { INERT_CSP } from "./protect.js";

const PICTURES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
const DOWNLOADS = new Set([
  ...PICTURES, "application/pdf", "application/zip", "application/json", "text/plain", "text/markdown", "text/csv",
  "model/stl", "model/step", "model/3mf", "model/obj", "model/gltf-binary", "application/vnd.ms-package.3dmanufacturing-3mf"
]);

export const isPicture = (mediaType: string): boolean => PICTURES.has(mediaType.toLowerCase());

export function safeMediaType(mediaType: string): string {
  const plain = mediaType.split(";", 1)[0]!.trim().toLowerCase();
  if (!DOWNLOADS.has(plain)) return "application/octet-stream";
  return plain.startsWith("text/") ? `${plain}; charset=utf-8` : plain;
}

/** Offers the original name in full, with a plain version for older programs. */
export function contentDisposition(how: "attachment" | "inline", name: string): string {
  const plain = name.replace(/[^A-Za-z0-9 ._()-]+/gu, "_").trim() || "file";
  const full = encodeURIComponent(name.toWellFormed()).replace(/['()*]/gu, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${how}; filename="${plain}"; filename*=UTF-8''${full}`;
}

export interface Sent {
  path: string;
  /** Chooses the type, given the first bytes. */
  mediaType: string | ((head: Uint8Array) => string);
  disposition: string;
  /** Identifies this exact content. */
  tag: string;
  cacheControl: string;
}

export async function sendFile(request: FastifyRequest, reply: FastifyReply, file: Sent): Promise<FastifyReply> {
  const handle = await openStored(file.path);
  let handedOver = false;
  try {
    const { size } = await handle.stat();
    const etag = `"${file.tag}"`;
    reply.headers({
      etag,
      "cache-control": file.cacheControl,
      "accept-ranges": "bytes",
      "content-security-policy": INERT_CSP,
      "content-disposition": file.disposition,
      "content-type": typeof file.mediaType === "string" ? file.mediaType : file.mediaType(await readHead(handle))
    });
    if (matches(request.headers["if-none-match"], etag)) return reply.code(304).send();

    const range = request.headers["if-range"] === undefined || request.headers["if-range"] === etag ? readRange(request.headers.range, size) : null;
    if (range === "outside") return reply.code(416).header("content-range", `bytes */${size}`).removeHeader("content-disposition").type("text/plain; charset=utf-8").send("");
    const { start, end } = range ?? { start: 0, end: size - 1 };
    reply.header("content-length", String(end - start + 1));
    if (range) reply.code(206).header("content-range", `bytes ${start}-${end}/${size}`);
    if (request.method === "HEAD" || size === 0) return reply.send();
    handedOver = true;
    return reply.send(handle.createReadStream({ start, end }));
  } finally {
    if (!handedOver) await handle.close();
  }
}

async function openStored(path: string): Promise<FileHandle> {
  try {
    return await open(path, "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new BenchError("not_found", "There is nothing to show for this file.");
    throw error;
  }
}

async function readHead(handle: FileHandle): Promise<Uint8Array> {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
  return buffer.subarray(0, bytesRead);
}

function matches(header: string | undefined, etag: string): boolean {
  return (header ?? "").split(",").some((tag) => ["*", etag].includes(tag.trim().replace(/^W\//u, "")));
}

/** One byte range, or null to send everything. Lists of ranges are legal to ignore, so they are. */
function readRange(header: string | undefined, size: number): { start: number; end: number } | "outside" | null {
  const match = /^bytes=(\d{0,15})-(\d{0,15})$/u.exec(header?.trim() ?? "");
  if (!match || (match[1] === "" && match[2] === "")) return null;
  if (match[1] === "") {
    const length = Math.min(Number(match[2]), size);
    return length === 0 ? "outside" : { start: size - length, end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (match[2] !== "" && Number(match[2]) < start) return null;
  return start >= size ? "outside" : { start, end };
}
