/**
 * Backups that can be trusted: a consistent copy of the database, every file it
 * mentions, and a list of checksums written last. A folder without that list is
 * an unfinished backup and is refused. The zip from the app is in zip-backup.ts.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { FileStore } from "@benchledger/core";
import { CliError } from "./io.js";

export const DATABASE = "benchledger.db";
const MANIFEST = "manifest.json";
const BLOB_PATH = /^files\/blobs\/[0-9a-f]{2}\/([0-9a-f]{64})$/u;

const ManifestShape = z.object({
  format: z.literal("benchledger-backup"),
  formatVersion: z.literal(1),
  benchledger: z.string(),
  createdAt: z.string(),
  entries: z.array(z.object({
    path: z.string().refine((path) => path === DATABASE || BLOB_PATH.test(path), "unexpected path"),
    size: z.number().int().min(0),
    sha256: z.string().regex(/^[0-9a-f]{64}$/u)
  }))
});
type Entry = z.infer<typeof ManifestShape>["entries"][number];
export type BackupManifest = z.infer<typeof ManifestShape>;

export interface BackupResult {
  folder: string;
  files: number;
  bytes: number;
  /** Files whose contents were already missing or damaged in the workshop. */
  damaged: string[];
}

/** Copies the database as it is at this moment, even while the server is writing to it. */
export async function snapshotDatabase(source: string, target: string): Promise<void> {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout = 10000");
    db.prepare("VACUUM INTO ?").run(target);
  } finally {
    db.close();
  }
  await chmod(target, 0o600);
}

export async function createBackup(options: { dataDir: string; destination: string; version: string; now?: () => Date }): Promise<BackupResult> {
  const dataDir = resolve(options.dataDir);
  const folder = resolve(options.destination);
  if (!existsSync(join(dataDir, DATABASE))) throw new CliError(`There is no workshop in ${dataDir}. Say where it is with --data <folder>.`);
  if (isInside(dataDir, folder)) throw new CliError("Choose a folder outside the workshop's own folder, ideally on another disk.");
  await prepareEmptyFolder(folder);

  await snapshotDatabase(join(dataDir, DATABASE), join(folder, DATABASE));
  const entries: Entry[] = [{ path: DATABASE, ...(await fingerprint(join(folder, DATABASE))) }];
  const from = new FileStore({ dir: join(dataDir, "files") });
  const damaged: string[] = [];
  for (const { sha256, label } of filesIn(join(folder, DATABASE))) {
    const path = `files/blobs/${sha256.slice(0, 2)}/${sha256}`;
    const target = join(folder, path);
    const copied = existsSync(from.path(sha256)) ? await copyChecked(from.path(sha256), target) : null;
    if (copied?.sha256 === sha256) {
      entries.push({ path, ...copied });
    } else {
      damaged.push(label);
      await rm(target, { force: true });
    }
  }

  const manifest: BackupManifest = {
    format: "benchledger-backup",
    formatVersion: 1,
    benchledger: options.version,
    createdAt: (options.now?.() ?? new Date()).toISOString(),
    entries
  };
  await writeFile(join(folder, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  await verifyBackup(folder);
  return { folder, files: entries.length - 1, bytes: entries.reduce((total, entry) => total + entry.size, 0), damaged };
}

/** Reads the whole backup again and compares it with its list. */
export async function verifyBackup(folder: string): Promise<BackupManifest> {
  let raw: string;
  try {
    raw = await readFile(join(folder, MANIFEST), "utf8");
  } catch {
    throw new CliError(`${folder} is not a finished BenchLedger backup. It has no ${MANIFEST}.`);
  }
  const parsed = ManifestShape.safeParse(parseJson(raw));
  if (!parsed.success || parsed.data.entries.filter((entry) => entry.path === DATABASE).length !== 1) throw new CliError(`${join(folder, MANIFEST)} is damaged or from a newer BenchLedger.`);
  for (const entry of parsed.data.entries) {
    const path = join(folder, entry.path);
    const actual = existsSync(path) ? await fingerprint(path) : null;
    if (actual?.sha256 !== entry.sha256 || actual.size !== entry.size) throw new CliError(`The backup is damaged: ${entry.path} is missing or has changed. Use another backup.`);
  }
  checkDatabase(join(folder, DATABASE));
  return parsed.data;
}

/** Puts a backup into a new folder. Never touches an existing workshop. */
export async function restoreBackup(options: { backup: string; destination: string }): Promise<BackupResult> {
  const backup = resolve(options.backup);
  const folder = resolve(options.destination);
  if (isInside(backup, folder)) throw new CliError("Choose a new folder outside the backup.");
  const manifest = await verifyBackup(backup);
  await prepareEmptyFolder(folder);
  // The database goes last, so a copy that was cut short is not mistaken for a workshop.
  const ordered = [...manifest.entries].sort((a, b) => Number(a.path === DATABASE) - Number(b.path === DATABASE));
  for (const entry of ordered) {
    const copied = await copyChecked(join(backup, entry.path), join(folder, entry.path));
    if (copied.sha256 !== entry.sha256) throw new CliError(`${entry.path} did not copy correctly. Check the disk, then try again in a new folder.`);
  }
  forgetPreviews(join(folder, DATABASE));
  return { folder, files: manifest.entries.length - 1, bytes: manifest.entries.reduce((total, entry) => total + entry.size, 0), damaged: [] };
}

// --------------------------------------------------------------- every day

const DAILY_NAME = /^benchledger-\d{4}-\d{2}-\d{2}\.db$/u;
const DAYS_KEPT = 7;
const CHECK_EVERY_MS = 60 * 60 * 1000;

/** Makes today's database copy if there is none yet, and drops all but the newest seven. */
export async function dailyBackup(dataDir: string, today: Date = new Date()): Promise<string | null> {
  const folder = join(dataDir, "backups");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const target = join(folder, `benchledger-${today.toISOString().slice(0, 10)}.db`);
  if (existsSync(target)) return null;
  const partial = `${target}.partial`;
  await rm(partial, { force: true });
  await snapshotDatabase(join(dataDir, DATABASE), partial);
  await rename(partial, target);
  const kept = (await readdir(folder)).filter((name) => DAILY_NAME.test(name)).sort();
  for (const old of kept.slice(0, -DAYS_KEPT)) await rm(join(folder, old), { force: true });
  return target;
}

/** Runs the daily backup now and whenever a new day starts. Returns a function that stops it. */
export function keepDailyBackups(dataDir: string, onProblem: (error: unknown) => void): () => Promise<void> {
  let running: Promise<unknown> = Promise.resolve();
  const check = (): void => {
    running = running.then(() => dailyBackup(dataDir)).catch(onProblem);
  };
  check();
  const timer = setInterval(check, CHECK_EVERY_MS);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
}

// ------------------------------------------------------------------ pieces

export function isInside(outer: string, inner: string): boolean {
  const path = relative(outer, inner);
  return path === "" || (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

export async function prepareEmptyFolder(folder: string): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  if ((await readdir(folder)).length > 0) throw new CliError(`${folder} is not empty. Choose a new folder.`);
}

/** Every stored content the database mentions. Removed files count too, because removal can be undone. */
function filesIn(database: string): { sha256: string; label: string }[] {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return db
      .prepare(`SELECT sha256, MIN(id || ' ' || name) AS label FROM files GROUP BY sha256 ORDER BY sha256`)
      .all() as { sha256: string; label: string }[];
  } finally {
    db.close();
  }
}

export function checkDatabase(path: string): void {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const result = db.prepare("PRAGMA quick_check(1)").get() as { quick_check: string };
    if (result.quick_check !== "ok") throw new CliError("The database in this backup is damaged. Use another backup.");
  } finally {
    db.close();
  }
}

/** Previews are not part of a backup. Without these notes they are made again at the next start. */
function forgetPreviews(database: string): void {
  const db = new DatabaseSync(database);
  try {
    db.exec("DELETE FROM file_analysis");
  } finally {
    db.close();
  }
}

export async function copyChecked(from: string | AsyncIterable<Uint8Array>, to: string): Promise<{ size: number; sha256: string }> {
  await mkdir(dirname(to), { recursive: true, mode: 0o700 });
  const hash = createHash("sha256");
  let size = 0;
  const measure = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      size += chunk.length;
      done(null, chunk);
    }
  });
  await pipeline(typeof from === "string" ? createReadStream(from) : from, measure, createWriteStream(to, { flags: "wx", mode: 0o600, flush: true }));
  return { size, sha256: hash.digest("hex") };
}

async function fingerprint(path: string): Promise<{ size: number; sha256: string }> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return { size: (await stat(path)).size, sha256: hash.digest("hex") };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
