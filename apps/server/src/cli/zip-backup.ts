/**
 * The backup somebody downloads in the app. One zip that can be read without
 * BenchLedger, and that BenchLedger can put back:
 *
 *   workshop.json         every record, for people and other programs
 *   benchledger.db        the database, without anything that lets somebody in
 *   files/F-1 lid.stl     every file under its own name
 *
 * Anybody may have changed the zip on its way here, so restoring believes nothing
 * in it. A name only tells which file something is, never where it is written.
 */
import { createReadStream, existsSync } from "node:fs";
import { readdir, rename, rm, rmdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BenchError, FileStore, Store, ZipReader } from "@benchledger/core";
import type { Bench } from "@benchledger/core";
import { checkDatabase, copyChecked, DATABASE, isInside, prepareEmptyFolder, snapshotDatabase } from "./backup.js";
import type { BackupResult } from "./backup.js";
import { CliError } from "./io.js";

export const RECORDS_FILE = "workshop.json";

/** Limits of the plain zip format, with room to spare. */
export const MAX_ZIP_BYTES = 4 * 1024 ** 3 - 64 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 65_000;
const ZIP_LIMITS = { entries: 65_535, indexBytes: 128 * 1024 ** 2, totalBytes: MAX_ZIP_BYTES };

type Table = Parameters<Bench["store"]["get"]>[0];

/** A record rather than a list, so that a new table cannot be forgotten. */
const RECORDS: Record<Table, true> = {
  items: true, stock_events: true, projects: true, versions: true, needs: true, steps: true, checks: true,
  tasks: true, runs: true, notes: true, orders: true, files: true
};
export const RECORD_TABLES = Object.keys(RECORDS) as Table[];
/** Only these leave the workshop, so a new table with secrets in it stays behind until somebody adds it here. */
const TABLES: ReadonlySet<string> = new Set([...RECORD_TABLES, "activity", "aliases", "counters", "settings", "search_rows", "search_index"]);

export const pathInZip = (file: { id: string; name: string }): string => `files/${file.id} ${file.name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, "_")}`;
const FILE_IN_ZIP = /^files\/(F-\d+) /u;

/** Copies the database without the password, sessions, keys, connected apps and upload links. */
export async function copyWithoutSecrets(source: string, target: string): Promise<void> {
  await snapshotDatabase(source, target);
  removeSecrets(target);
}

function removeSecrets(path: string): void {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: false });
  try {
    // What is dropped is overwritten, and the new file written afterwards has no room left over from it.
    db.exec("PRAGMA secure_delete = ON");
    const names = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => String(name));
    for (const name of names) {
      if (TABLES.has(name) || /^(?:sqlite|search_index)_/u.test(name)) continue;
      db.exec(`DROP TABLE IF EXISTS "${name.replaceAll('"', '""')}"`);
    }
    // Everything people set is under this one key. The others are the password and this server's own notes.
    db.exec("DELETE FROM settings WHERE key <> 'workshop'; VACUUM");
  } finally {
    db.close();
  }
}

// --------------------------------------------------------------- putting back

export interface ZipRestoreResult extends BackupResult {
  /** Files somebody had removed. Their contents are not in the zip, so Undo cannot bring them back. */
  removed: number;
}

/** True for a zip, and for the folder it was unpacked to, because some browsers do that by themselves. */
export async function isZipBackup(path: string): Promise<boolean> {
  const info = await stat(path).catch(() => null);
  if (info === null) throw new CliError(`There is nothing at ${resolve(path)}. Say where the backup is.`);
  return info.isFile() || existsSync(join(path, RECORDS_FILE));
}

/** Puts a downloaded backup into a new folder. Never touches an existing workshop. */
export async function restoreZip(options: { backup: string; destination: string }): Promise<ZipRestoreResult> {
  const backup = resolve(options.backup);
  const folder = resolve(options.destination);
  if (isInside(backup, folder)) throw new CliError("Choose a new folder outside the backup.");
  const contents = await openContents(backup);
  try {
    if (!contents.names.includes(DATABASE)) throw new CliError(`${backup} is not a BenchLedger backup. It has no ${DATABASE} in it.`);
    const isNew = !existsSync(folder);
    await prepareEmptyFolder(folder);
    // It gets its real name last, so a copy that was cut short is not mistaken for a workshop.
    const database = join(folder, `${DATABASE}.partial`);
    try {
      await copyChecked(contents.read(DATABASE), database);
      const rows = acceptDatabase(database);
      const { size } = await stat(database);
      const result = await restoreFiles(contents, rows, join(folder, "files"));
      await rename(database, join(folder, DATABASE));
      return { folder, ...result, bytes: result.bytes + size };
    } catch (error) {
      // The folder was empty, so all of this is ours, and the same command can be tried again.
      for (const name of ["files", ...["", "-journal", "-wal", "-shm"].map((ending) => `${DATABASE}.partial${ending}`)]) await rm(join(folder, name), { recursive: true, force: true });
      if (isNew) await rmdir(folder).catch(() => {});
      throw explain(error, backup);
    }
  } finally {
    await contents.close();
  }
}

interface Contents {
  /** As they are in the zip: "files/F-1 lid.stl". */
  names: string[];
  read(name: string): AsyncIterable<Uint8Array>;
  close(): Promise<void>;
}

async function openContents(path: string): Promise<Contents> {
  if ((await stat(path)).isDirectory()) {
    const inside = async (folder: string): Promise<string[]> => (existsSync(join(path, folder)) ? await readdir(join(path, folder)) : []);
    return {
      names: [...(await inside(".")), ...(await inside("files")).map((name) => `files/${name}`)],
      read: (name) => createReadStream(join(path, name)),
      close: async () => {}
    };
  }
  try {
    const zip = await ZipReader.open(path, ZIP_LIMITS);
    return { names: zip.names(), read: (name) => zip.stream(name, MAX_ZIP_BYTES)!, close: () => zip.close() };
  } catch (error) {
    throw explain(error, path);
  }
}

/** Tables every version has had. A newer one adds what is missing. */
const ALWAYS_THERE = ["activity", "counters", "files", "settings"];

interface FileRow {
  id: string;
  name: string;
  sha256: string;
  deletedAt: string | null;
}

/**
 * Lets nothing through but a sound BenchLedger database that this version can
 * open, and takes out what could let somebody in. Returns the files it lists.
 */
function acceptDatabase(path: string): FileRow[] {
  checkDatabase(path);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    const parts = db.prepare("SELECT type, name FROM sqlite_schema").all() as { type: string; name: string }[];
    // BenchLedger has no triggers and views. Somebody else's would run as soon as the workshop is used.
    const strange = parts.some(({ type }) => type !== "table" && type !== "index");
    if (version < 1 || strange || !ALWAYS_THERE.every((wanted) => parts.some(({ type, name }) => type === "table" && name === wanted))) throw notOurs();
  } finally {
    db.close();
  }
  removeSecrets(path);
  let store: Store;
  try {
    // The way the server opens it, which brings an older one up to date and refuses a newer one.
    store = new Store(path);
  } catch (error) {
    throw error instanceof BenchError ? new CliError("This backup was made by a newer BenchLedger. Update BenchLedger, then restore it again.") : error;
  }
  try {
    return store.list("files", { includeDeleted: true });
  } finally {
    store.close();
  }
}

/** Stores what the zip has for each file, but only when it is what the database says it should be. */
async function restoreFiles(contents: Contents, rows: readonly FileRow[], folder: string): Promise<Omit<ZipRestoreResult, "folder">> {
  const names = new Map(contents.names.map((name) => [FILE_IN_ZIP.exec(name)?.[1], name]));
  const store = new FileStore({ dir: folder, maxFileBytes: Infinity, maxTotalBytes: Infinity });
  await store.init();
  const kept = rows.filter((row) => row.deletedAt === null);
  const here = new Set<string>();
  for (const { id, sha256 } of kept) {
    const name = names.get(id);
    if (name !== undefined && !here.has(sha256) && (await putChecked(store, contents.read(name), sha256))) here.add(sha256);
  }
  const missing = kept.filter(({ sha256 }) => !here.has(sha256));
  return {
    files: kept.length - missing.length,
    bytes: (await store.usage()).bytes,
    damaged: missing.map(({ id, name }) => `${id} ${String(name).replace(/\p{Cc}+/gu, " ")}`),
    removed: rows.filter(({ deletedAt, sha256 }) => deletedAt !== null && !here.has(sha256)).length
  };
}

/** False when the bytes are damaged or are not the ones that belong here. */
async function putChecked(store: FileStore, bytes: AsyncIterable<Uint8Array>, expectedSha256: string): Promise<boolean> {
  try {
    await store.put(bytes, { expectedSha256 });
    return true;
  } catch (error) {
    // "busy" is a full disk, which no other file would survive either.
    if (error instanceof BenchError && error.code !== "busy") return false;
    throw error;
  }
}

const notOurs = (): CliError => new CliError("The database in this backup is not a BenchLedger workshop, or it is damaged.");
const SQLITE_FULL = 13;

function explain(error: unknown, backup: string): unknown {
  const { code, errcode } = error as NodeJS.ErrnoException & { errcode?: number };
  if (code === "ENOSPC" || code === "busy" || errcode === SQLITE_FULL) return new CliError("The disk is full. Free some space, then try again.");
  if (error instanceof BenchError) return new CliError(`${backup} is damaged or not complete. Download the backup again.`);
  // Not a database at all, or one with other things in it than its name says.
  if (code === "ERR_SQLITE_ERROR" || error instanceof SyntaxError) return notOurs();
  return error;
}
