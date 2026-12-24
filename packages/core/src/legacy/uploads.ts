/** The old app kept uploaded files as blobs with a small JSON record each, outside its database. */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, readFile, readdir } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { BenchError } from "../contract/index.js";
import type { FileStore } from "../files/store.js";
import { isFields, moment, text } from "./fields.js";
import type { Fields } from "./fields.js";
import { isMissing } from "./source.js";

const HASH = /^[0-9a-f]{64}$/u;
const HEAD_BYTES = 4096;
const READ_NO_LINKS = constants.O_RDONLY | constants.O_NOFOLLOW;

export interface OldUpload {
  id: string;
  /** Uploads that share this are editions of one file. */
  artifactId: string;
  projectId: string;
  workId: string | null;
  revisionId: string | null;
  name: string;
  role: string | null;
  mediaType: string | null;
  description: string | null;
  source: string | null;
  sha256: string;
  createdAt: string;
}

export interface Kept {
  sha256: string;
  size: number;
  /** The first few kilobytes, to tell what kind of file it is. */
  head: Uint8Array;
}

/** Oldest first. `onBroken` hears about records that cannot be understood. */
export async function readUploads(dir: string, now: string, onBroken: (file: string) => void): Promise<OldUpload[]> {
  const folder = join(dir, "artifacts", "records", "artifacts");
  const names = await readdir(folder).catch((error: unknown) => {
    if (isMissing(error)) return [];
    throw error;
  });
  const uploads: OldUpload[] = [];
  for (const name of names.filter((entry) => entry.endsWith(".json")).sort()) {
    const upload = parseUpload(await readFile(join(folder, name), "utf8").catch(() => ""), now);
    if (upload) uploads.push(upload);
    else onBroken(name);
  }
  return uploads.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : 1));
}

function parseUpload(json: string, now: string): OldUpload | null {
  let record: Fields;
  try {
    const value: unknown = JSON.parse(json);
    if (!isFields(value)) return null;
    record = value;
  } catch {
    return null;
  }
  const [id, artifactId, projectId, name, sha256] = ["artifactRevisionId", "artifactId", "projectId", "filename", "sha256"].map((key) => text(record, key));
  if (!id || !artifactId || !projectId || !name || !sha256 || !HASH.test(sha256)) return null;
  return {
    id, artifactId, projectId, name, sha256, workId: text(record, "workItemId"), revisionId: text(record, "revisionId"), role: text(record, "role"),
    mediaType: text(record, "mediaType"), description: text(record, "description"), source: text(record, "source"), createdAt: moment(record, "createdAt") ?? now
  };
}

/** The path is built from the checked hash, never from what the record says. */
export function blobPath(dir: string, sha256: string): string {
  return join(dir, "artifacts", "blobs", "sha256", sha256.slice(0, 2), sha256);
}

/** Checks one old blob and, given somewhere to put it, copies it. Throws a BenchError that says what is wrong with it. */
export async function keepBlob(path: string, sha256: string, files: FileStore | null): Promise<Kept> {
  try {
    const file = await open(path, READ_NO_LINKS);
    try {
      const head = await readHead(file);
      const stream = file.createReadStream({ start: 0 });
      const { size } = files ? await files.put(stream, { expectedSha256: sha256 }) : await verify(stream, sha256);
      return { sha256, size, head };
    } finally {
      await file.close();
    }
  } catch (error) {
    throw explained(error);
  }
}

/** The same for bytes that were stored inside the old database. */
export async function keepBytes(bytes: Uint8Array, sha256: string | null, files: FileStore | null): Promise<Kept> {
  const expected = sha256 !== null && HASH.test(sha256) ? sha256 : createHash("sha256").update(bytes).digest("hex");
  try {
    const { size } = files ? await files.put(bytes, { expectedSha256: expected }) : await verify([bytes], expected);
    return { sha256: expected, size, head: bytes.subarray(0, HEAD_BYTES) };
  } catch (error) {
    throw explained(error);
  }
}

async function readHead(file: FileHandle): Promise<Uint8Array> {
  const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
  return buffer.subarray(0, bytesRead);
}

async function verify(source: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, expected: string): Promise<{ size: number }> {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of source) {
    hash.update(chunk);
    size += chunk.length;
  }
  if (hash.digest("hex") !== expected) throw new BenchError("invalid", "damaged");
  return { size };
}

/** What is wrong with one file, or the error itself when it is not about the file. */
export function explained(error: unknown): unknown {
  if (isMissing(error)) return new BenchError("not_found", "it is missing from the old folder");
  if (error instanceof BenchError && error.code === "invalid") return new BenchError("invalid", "it is damaged: its content no longer matches its checksum");
  if (error instanceof BenchError) return error;
  // A folder, a link or a bad disk block in place of the file.
  if (error instanceof Error && "code" in error) return new BenchError("invalid", `it cannot be read (${String(error.code)})`);
  return error;
}
