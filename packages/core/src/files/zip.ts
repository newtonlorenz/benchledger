/**
 * Reads chosen entries out of an untrusted ZIP archive.
 *
 * Only the index at the end is trusted to say what exists, nothing is ever
 * written to disk, and every size is checked before and while unpacking.
 */
import { open } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { crc32, createInflateRaw, inflateRaw } from "node:zlib";
import { BenchError } from "../contract/index.js";
import { plainSize } from "./plain.js";

const unpack = promisify(inflateRaw);

export interface ZipLimits {
  entries: number;
  indexBytes: number;
  /** Everything read from one archive, unpacked. */
  totalBytes: number;
  /** Unpacked size divided by packed size, for anything over a megabyte. */
  ratio: number;
}

/** How much of an entry is in memory at once when it is read piece by piece. */
const PIECE = 256 * 1024;
const LIMITS: ZipLimits = { entries: 10_000, indexBytes: 8 * 1024 ** 2, totalBytes: 384 * 1024 ** 2, ratio: 200 };

interface Entry {
  name: string;
  method: number;
  encrypted: boolean;
  crc: number;
  packed: number;
  size: number;
  offset: number;
}

const END = 0x06054b50;
const END_64 = 0x06064b50;
const LOCATOR_64 = 0x07064b50;
const INDEX_ENTRY = 0x02014b50;
const LOCAL_ENTRY = 0x04034b50;

const damaged = (): BenchError => new BenchError("invalid", "This file is incomplete or damaged. Export it again and upload the new copy.");

export class ZipReader {
  readonly #file: FileHandle;
  readonly #entries: ReadonlyMap<string, Entry>;
  readonly #indexStart: number;
  readonly #limits: ZipLimits;
  #read = 0;

  private constructor(file: FileHandle, entries: ReadonlyMap<string, Entry>, indexStart: number, limits: ZipLimits) {
    this.#file = file;
    this.#entries = entries;
    this.#indexStart = indexStart;
    this.#limits = limits;
  }

  static async open(path: string, limits: Partial<ZipLimits> = {}): Promise<ZipReader> {
    const all = { ...LIMITS, ...limits };
    const file = await open(path, "r");
    try {
      const { entries, start } = await readIndex(file, all);
      return new ZipReader(file, entries, start, all);
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  async close(): Promise<void> {
    await this.#file.close();
  }

  /** Entry names as written in the archive, without a leading slash. */
  names(): string[] {
    return [...this.#entries.values()].map((entry) => entry.name);
  }

  has(name: string): boolean {
    return this.#entries.has(keyOf(name));
  }

  /** The unpacked bytes, or null when there is no such entry. */
  async read(name: string, maxBytes: number): Promise<Buffer | null> {
    const entry = this.#entries.get(keyOf(name));
    if (!entry) return null;
    const packed = await readAt(this.#file, await this.#startOf(entry, maxBytes), entry.packed);
    let bytes: Buffer;
    try {
      // Unpacked in one piece of the right size, because putting many together takes the room twice.
      bytes = entry.method === 0 ? packed : await unpack(packed, { maxOutputLength: Math.max(1, entry.size), chunkSize: Math.max(64, entry.size + 1) });
    } catch {
      throw damaged();
    }
    if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) throw damaged();
    return bytes;
  }

  /** The same, piece by piece, for what may be too big for memory. Only when it ends without an error was the entry whole. */
  stream(name: string, maxBytes: number): AsyncGenerator<Buffer> | null {
    const entry = this.#entries.get(keyOf(name));
    return entry ? this.#pieces(entry, maxBytes) : null;
  }

  async *#pieces(entry: Entry, maxBytes: number): AsyncGenerator<Buffer> {
    const start = await this.#startOf(entry, maxBytes);
    let size = 0;
    let crc = 0;
    for await (const piece of entry.method === 0 ? this.#packed(start, entry.packed) : inflated(this.#packed(start, entry.packed))) {
      size += piece.length;
      if (size > entry.size) throw damaged();
      crc = crc32(piece, crc);
      yield piece;
    }
    if (size !== entry.size || crc !== entry.crc) throw damaged();
  }

  async *#packed(start: number, length: number): AsyncGenerator<Buffer> {
    for (let at = 0; at < length; at += PIECE) yield await readAt(this.#file, start + at, Math.min(PIECE, length - at));
  }

  /** Where the packed bytes of an entry begin, once it is clear that it may be read. */
  async #startOf(entry: Entry, maxBytes: number): Promise<number> {
    if (entry.encrypted) throw new BenchError("unsupported", "This file is protected with a password, so it cannot be read.");
    if (entry.method !== 0 && entry.method !== 8) throw new BenchError("unsupported", "This file is packed in a way BenchLedger cannot read. Export it again.");
    if (entry.size > maxBytes) throw new BenchError("too_large", `Part of this file unpacks to ${plainSize(entry.size)}, which is too big to read here. Save a simpler version to see it.`);
    if (entry.size > 1024 ** 2 && entry.size > entry.packed * this.#limits.ratio) throw new BenchError("too_large", "Part of this file unpacks to far more than it should, so it was left alone.");
    this.#read += entry.size;
    if (this.#read > this.#limits.totalBytes) throw new BenchError("too_large", `This file unpacks to more than ${plainSize(this.#limits.totalBytes)}, which is too big to read here. Save a simpler version to see it.`);

    const header = await readAt(this.#file, entry.offset, 30);
    if (header.readUInt32LE(0) !== LOCAL_ENTRY) throw damaged();
    const start = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (start + entry.packed > this.#indexStart) throw damaged();
    return start;
  }
}

async function* inflated(packed: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
  const inflate = createInflateRaw();
  // Whatever goes wrong here also ends the loop below, which reports it.
  pipeline(packed, inflate).catch(() => {});
  try {
    for await (const piece of inflate) yield piece as Buffer;
  } catch {
    throw damaged();
  }
}

/** Package names are compared without case, and with or without a leading slash. */
const keyOf = (name: string): string => name.replace(/^\/+/u, "").toLowerCase();

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const bytes = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await file.read(bytes, filled, length - filled, position + filled);
    if (bytesRead === 0) throw damaged();
    filled += bytesRead;
  }
  return bytes;
}

async function readIndex(file: FileHandle, limits: ZipLimits): Promise<{ entries: Map<string, Entry>; start: number }> {
  const { size: fileSize } = await file.stat();
  // The end record is 22 bytes plus a comment of up to 65,535, behind a 20-byte locator in large archives.
  const tailStart = Math.max(0, fileSize - (22 + 65_535 + 20));
  const tail = await readAt(file, tailStart, fileSize - tailStart);
  let at = tail.length - 22;
  while (at >= 0 && !(tail.readUInt32LE(at) === END && at + 22 + tail.readUInt16LE(at + 20) <= tail.length)) at -= 1;
  if (at < 0) throw damaged();

  let count = tail.readUInt16LE(at + 10);
  let length = tail.readUInt32LE(at + 12);
  let start = tail.readUInt32LE(at + 16);
  let indexEnd = tailStart + at;
  if (at >= 20 && tail.readUInt32LE(at - 20) === LOCATOR_64) {
    const recordAt = safeNumber(tail.readBigUInt64LE(at - 20 + 8));
    if (recordAt + 56 > tailStart + at - 20) throw damaged();
    const record = await readAt(file, recordAt, 56);
    if (record.readUInt32LE(0) !== END_64) throw damaged();
    count = safeNumber(record.readBigUInt64LE(32));
    length = safeNumber(record.readBigUInt64LE(40));
    start = safeNumber(record.readBigUInt64LE(48));
    indexEnd = recordAt;
  }
  if (count > limits.entries || length > limits.indexBytes) throw new BenchError("too_large", "This file holds more separate pieces than BenchLedger can read safely.");
  if (start + length > indexEnd) throw damaged();
  return { entries: parseIndex(await readAt(file, start, length), count), start };
}

function parseIndex(index: Buffer, count: number): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  let at = 0;
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > index.length || index.readUInt32LE(at) !== INDEX_ENTRY) throw damaged();
    const nameEnd = at + 46 + index.readUInt16LE(at + 28);
    const extraEnd = nameEnd + index.readUInt16LE(at + 30);
    const next = extraEnd + index.readUInt16LE(at + 32);
    if (next > index.length) throw damaged();
    const name = index.toString("utf8", at + 46, nameEnd).replace(/^\/+/u, "");
    const entry: Entry = {
      name,
      method: index.readUInt16LE(at + 10),
      encrypted: (index.readUInt16LE(at + 8) & 1) === 1,
      crc: index.readUInt32LE(at + 16),
      packed: index.readUInt32LE(at + 20),
      size: index.readUInt32LE(at + 24),
      offset: index.readUInt32LE(at + 42)
    };
    widen(entry, index.subarray(nameEnd, extraEnd));
    // Two entries with one name are a way to show different readers different things: the first one counts.
    if (isPlainName(name) && !entries.has(keyOf(name))) entries.set(keyOf(name), entry);
    at = next;
  }
  return entries;
}

/** Takes the 64-bit sizes from the extra field when the 32-bit ones are marked as too small. */
function widen(entry: Entry, extra: Buffer): void {
  const missing = (["size", "packed", "offset"] as const).filter((field) => entry[field] === 0xffffffff);
  if (missing.length === 0) return;
  for (let at = 0; at + 4 <= extra.length; ) {
    const end = at + 4 + extra.readUInt16LE(at + 2);
    if (end > extra.length) break;
    if (extra.readUInt16LE(at) === 1) {
      let value = at + 4;
      for (const field of missing) {
        if (value + 8 > end) throw damaged();
        entry[field] = safeNumber(extra.readBigUInt64LE(value));
        value += 8;
      }
      return;
    }
    at = end;
  }
  throw damaged();
}

function safeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged();
  return Number(value);
}

/** Folders and names that try to climb out of the archive are never offered to a caller. */
function isPlainName(name: string): boolean {
  return name !== "" && !name.endsWith("/") && !/[\\\0:]/u.test(name) && !name.split("/").some((part) => part === ".." || part === "." || part === "");
}
