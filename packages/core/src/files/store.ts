/**
 * The bytes of every file, kept once each under their own SHA-256.
 *
 *   blobs/<first two digits>/<sha256>            what somebody uploaded, never changed
 *   derived/<first two digits>/<sha256>.<name>   previews, safe to delete
 *   incoming/<random>.part                       uploads that have not finished
 */
import { createHash, randomUUID } from "node:crypto";
import { chmodSync, constants, createReadStream, linkSync, lstatSync, mkdirSync, openSync, realpathSync, renameSync, rmSync } from "node:fs";
import { lstat, open, readdir, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { BenchError } from "../contract/index.js";
import type { DerivedName, StoredBytes } from "./types.js";
import { plainSize } from "./plain.js";

export interface FileStoreOptions {
  dir: string;
  maxFileBytes?: number;
  maxTotalBytes?: number;
}

const SHA256 = /^[0-9a-f]{64}$/u;
const PREFIX = /^[0-9a-f]{2}$/u;
const DERIVED: ReadonlySet<DerivedName> = new Set<DerivedName>(["thumb.webp", "view.png", "mesh.bin"]);
/** Another process may be uploading into the same folder, so only old leftovers are swept. */
const STALE_TEMP_MS = 60 * 60 * 1000;
const READ_NO_LINKS = constants.O_RDONLY | constants.O_NOFOLLOW;
const CREATE_NO_LINKS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;

export class FileStore {
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
  #root: string;
  #bytes = 0;
  #files = 0;
  /** Bytes written by uploads that have not finished. */
  #incoming = 0;
  /** What only one upload has brought since the start, so it can be taken back. */
  readonly #fresh = new Set<string>();

  constructor({ dir, maxFileBytes = 256 * 1024 ** 2, maxTotalBytes = 20 * 1024 ** 3 }: FileStoreOptions) {
    this.#root = resolve(dir);
    this.maxFileBytes = maxFileBytes;
    this.maxTotalBytes = maxTotalBytes;
  }

  async init(): Promise<void> {
    mkdirSync(this.#root, { recursive: true, mode: 0o700 });
    // The folder itself may be a link to a bigger disk. Nothing inside it may be.
    this.#root = realpathSync(this.#root);
    for (const name of ["blobs", "derived", "incoming"]) ownFolder(join(this.#root, name));
    await this.sweepTemp();
    await this.#countStored();
  }

  /** Stores the bytes and returns their hash. Storing the same bytes twice keeps one copy. */
  async put(source: AsyncIterable<Uint8Array> | Uint8Array, options: { expectedSha256?: string } = {}): Promise<StoredBytes> {
    const { expectedSha256 } = options;
    if (expectedSha256 !== undefined) checkHash(expectedSha256);
    if (source instanceof Uint8Array) this.#checkRoom(source.length, source.length);
    const temp = join(this.#root, "incoming", `${randomUUID()}.part`);
    const hash = createHash("sha256");
    let size = 0;
    try {
      const file = await open(temp, CREATE_NO_LINKS, 0o600);
      try {
        for await (const chunk of source instanceof Uint8Array ? [source] : source) {
          size += chunk.length;
          this.#incoming += chunk.length;
          this.#checkRoom(size, 0);
          hash.update(chunk);
          await file.writeFile(chunk);
        }
        await file.sync();
      } finally {
        await file.close();
      }
      const sha256 = hash.digest("hex");
      if (expectedSha256 !== undefined && expectedSha256 !== sha256) {
        throw new BenchError("invalid", "The file changed on the way here. Send it again.", { expected: expectedSha256, received: sha256 });
      }
      this.#publish(temp, sha256, size);
      await syncFolder(dirname(this.path(sha256)));
      return { sha256, size };
    } catch (error) {
      throw isCode(error, "ENOSPC") ? new BenchError("busy", "The disk is full. Free some space, then send the file again.") : error;
    } finally {
      this.#incoming -= size;
      await rm(temp, { force: true });
    }
  }

  /** Takes back bytes that were stored just now and could not be used. They stay when somebody else has sent the same ones. */
  discard(sha256: string): void {
    if (this.#fresh.has(sha256)) this.#remove(sha256, lstatSync(this.path(sha256)).size);
  }

  /** Removes stored files that nothing uses, out of those stored in the given time. */
  async removeUnused(isUsed: (sha256: string) => boolean, { from, until }: { from: Date; until: Date }): Promise<void> {
    for (const { sha256, size, at } of await this.#stored()) {
      if (at >= from && at <= until && !isUsed(sha256)) this.#remove(sha256, size);
    }
  }

  /** Where the bytes with this hash are, or would be. */
  path(sha256: string): string {
    checkHash(sha256);
    return join(this.#root, "blobs", sha256.slice(0, 2), sha256);
  }

  async has(sha256: string): Promise<boolean> {
    return isStored(this.path(sha256));
  }

  /** A stream of the whole file. Throws straight away when it is not here. */
  open(sha256: string): Readable {
    const path = this.path(sha256);
    if (!isStored(path)) throw missing(sha256);
    return createReadStream(path, { fd: openSync(path, READ_NO_LINKS) });
  }

  /** The file's bytes, or only the first `maxBytes` of them. */
  async read(sha256: string, options: { maxBytes?: number } = {}): Promise<Buffer> {
    const path = this.path(sha256);
    if (!isStored(path)) throw missing(sha256);
    const file = await open(path, READ_NO_LINKS);
    try {
      const { size } = await file.stat();
      const wanted = Buffer.alloc(Math.min(size, options.maxBytes ?? size));
      let filled = 0;
      while (filled < wanted.length) {
        const { bytesRead } = await file.read(wanted, filled, wanted.length - filled, filled);
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      return wanted.subarray(0, filled);
    } finally {
      await file.close();
    }
  }

  /** What uploads take up. Previews are not counted because they can always be made again. */
  async usage(): Promise<{ bytes: number; files: number }> {
    return { bytes: this.#bytes, files: this.#files };
  }

  derivedPath(sha256: string, name: DerivedName): string {
    checkHash(sha256);
    if (!DERIVED.has(name)) throw new BenchError("invalid", "There is no preview of that kind.");
    return join(this.#root, "derived", sha256.slice(0, 2), `${sha256}.${name}`);
  }

  async writeDerived(sha256: string, name: DerivedName, bytes: Uint8Array): Promise<void> {
    const target = this.derivedPath(sha256, name);
    const temp = join(this.#root, "incoming", `${randomUUID()}.part`);
    ownFolder(dirname(target));
    try {
      const file = await open(temp, CREATE_NO_LINKS, 0o600);
      try {
        await file.writeFile(bytes);
      } finally {
        await file.close();
      }
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }

  async readDerived(sha256: string, name: DerivedName): Promise<Buffer | null> {
    const path = this.derivedPath(sha256, name);
    if (!isStored(path)) return null;
    const file = await open(path, READ_NO_LINKS);
    try {
      return await file.readFile();
    } finally {
      await file.close();
    }
  }

  /** Removes uploads that were cut off by a crash. */
  async sweepTemp(): Promise<void> {
    const folder = join(this.#root, "incoming");
    for (const name of await readdir(folder)) {
      const path = join(folder, name);
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (info && Date.now() - info.mtimeMs > STALE_TEMP_MS) await rm(path, { force: true, recursive: true });
    }
  }

  #checkRoom(size: number, extra: number): void {
    if (size > this.maxFileBytes) {
      throw new BenchError("too_large", `This file is larger than ${plainSize(this.maxFileBytes)}, the most BenchLedger takes. Send a smaller one, or raise the limit.`, { maxBytes: this.maxFileBytes });
    }
    if (this.#bytes + this.#incoming + extra > this.maxTotalBytes) {
      throw new BenchError("too_large", `There is no room left for this file. BenchLedger is set to keep up to ${plainSize(this.maxTotalBytes)}. Files that were removed count too, because they can be brought back. Raise that limit, then send it again.`, { maxBytes: this.maxTotalBytes });
    }
  }

  /** Moves a finished upload into place. Synchronous, so two uploads of the same bytes cannot interleave. */
  #publish(temp: string, sha256: string, size: number): void {
    const target = this.path(sha256);
    ownFolder(dirname(target));
    let existing = lstatSync(target, { throwIfNoEntry: false });
    if (!existing) {
      try {
        linkSync(temp, target);
      } catch {
        existing = lstatSync(target, { throwIfNoEntry: false });
        // Some disks have no hard links. The name is the content, so a rename is just as safe.
        if (!existing) renameSync(temp, target);
      }
      if (!existing) {
        this.#bytes += size;
        this.#files += 1;
        this.#fresh.add(sha256);
        return;
      }
    }
    this.#fresh.delete(sha256);
    if (!existing.isFile()) throw linkRefused();
    if (existing.size !== size) {
      // Cut short by a failing disk or a bad restore. These bytes match the name, so they repair it.
      renameSync(temp, target);
      this.#bytes += size - existing.size;
    }
  }

  /** Synchronous, so nobody can send the same bytes between the last look and the removal. */
  #remove(sha256: string, size: number): void {
    rmSync(this.path(sha256));
    this.#bytes -= size;
    this.#files -= 1;
    this.#fresh.delete(sha256);
    for (const name of DERIVED) rmSync(this.derivedPath(sha256, name), { force: true });
  }

  async #countStored(): Promise<void> {
    const stored = await this.#stored();
    this.#bytes = stored.reduce((sum, { size }) => sum + size, 0);
    this.#files = stored.length;
  }

  async #stored(): Promise<{ sha256: string; size: number; at: Date }[]> {
    const found: { sha256: string; size: number; at: Date }[] = [];
    const blobs = join(this.#root, "blobs");
    for (const folder of await readdir(blobs, { withFileTypes: true })) {
      if (!folder.isDirectory() || !PREFIX.test(folder.name)) continue;
      for (const entry of await readdir(join(blobs, folder.name), { withFileTypes: true })) {
        if (!entry.isFile() || !SHA256.test(entry.name)) continue;
        const { size, mtime } = await lstat(join(blobs, folder.name, entry.name));
        found.push({ sha256: entry.name, size, at: mtime });
      }
    }
    return found;
  }
}

function checkHash(sha256: string): void {
  if (typeof sha256 !== "string" || !SHA256.test(sha256)) throw new BenchError("invalid", "That is not a file hash. Use 64 lower-case hexadecimal digits.");
}

function missing(sha256: string): BenchError {
  return new BenchError("not_found", "The contents of this file are missing from the data folder. Restore them from a backup, or upload the file again.", { sha256 });
}

function linkRefused(): BenchError {
  return new BenchError("forbidden", "Part of the file store is a link to somewhere else. Replace it with a real folder, then try again.");
}

/** Makes a private folder, or accepts one that is really a folder. */
function ownFolder(path: string): void {
  let info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    info = lstatSync(path);
  }
  if (!info.isDirectory()) throw linkRefused();
  if ((info.mode & 0o077) !== 0) {
    try {
      chmodSync(path, 0o700);
    } catch {
      // Shared and removable disks may not support permissions. The data folder above is private.
    }
  }
}

/** True for a real file in a real folder, false when there is nothing, and refuses links. */
function isStored(path: string): boolean {
  const folder = lstatSync(dirname(path), { throwIfNoEntry: false });
  if (!folder) return false;
  if (!folder.isDirectory()) throw linkRefused();
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return false;
  if (!file.isFile()) throw linkRefused();
  return true;
}

/** Makes a new name survive a power cut. Not every system allows it. */
async function syncFolder(path: string): Promise<void> {
  try {
    const folder = await open(path, constants.O_RDONLY);
    try {
      await folder.sync();
    } finally {
      await folder.close();
    }
  } catch {
    // The bytes themselves are already on disk.
  }
}

const isCode = (error: unknown, code: string): boolean => error instanceof Error && "code" in error && error.code === code;
