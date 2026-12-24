/** Opens an old data folder or backup without changing a byte of it. */
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { BenchError } from "../contract/index.js";

const DATABASE = "benchledger.sqlite";
const NEW_DATABASE = "benchledger.db";
/** Files SQLite leaves beside a database that was not closed cleanly. */
const LEFTOVERS = ["-wal", "-journal"] as const;

export type OldRow = Readonly<Record<string, unknown>>;

export interface OldSource {
  dir: string;
  db: OldDb;
  /** True when the old server may still have been running, or was stopped abruptly. */
  unclean: boolean;
  close(): Promise<void>;
}

/** Reads whatever tables this particular old version happened to have. */
export class OldDb {
  readonly #connection: DatabaseSync;
  readonly #tables: ReadonlySet<string>;

  constructor(location: string | URL, { readOnly }: { readOnly: boolean }) {
    this.#connection = new DatabaseSync(location, { readOnly });
    try {
      const tables = this.#connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
      this.#tables = new Set(tables.map((row) => String(row.name)));
    } catch (error) {
      this.#connection.close();
      throw error;
    }
  }

  has(table: string): boolean {
    return this.#tables.has(table);
  }

  /** Every row in the order it was added, or nothing when this version had no such table. */
  rows(table: string, leaveOut: readonly string[] = []): OldRow[] {
    if (!this.has(table)) return [];
    const columns = this.columns(table).filter((column) => !leaveOut.includes(column));
    return this.#connection.prepare(`SELECT ${columns.map((column) => `"${column}"`).join(", ")} FROM "${table}" ORDER BY rowid`).all();
  }

  columns(table: string): string[] {
    return this.#connection.prepare(`PRAGMA table_info("${table}")`).all().map((row) => String(row.name));
  }

  bytes(table: string, column: string, id: string): Uint8Array | null {
    const value = this.#connection.prepare(`SELECT "${column}" AS value FROM "${table}" WHERE id = ?`).get(id)?.value;
    return value instanceof Uint8Array ? value : null;
  }

  close(): void {
    this.#connection.close();
  }
}

export async function openSource(path: string): Promise<OldSource> {
  const dir = await findFolder(resolve(path));
  const database = join(dir, DATABASE);
  const leftovers: string[] = [];
  for (const suffix of LEFTOVERS) if (await isFile(`${database}${suffix}`)) leftovers.push(suffix);

  if (leftovers.length === 0) {
    const url = pathToFileURL(database);
    // Tells SQLite not to create lock or log files beside the original.
    url.searchParams.set("immutable", "1");
    const db = checked(() => new OldDb(url, { readOnly: true }));
    return { dir, db, unclean: false, close: async () => db.close() };
  }

  const scratch = await mkdtemp(join(tmpdir(), "benchledger-migrate-"));
  const cleanUp = (): Promise<void> => rm(scratch, { recursive: true, force: true });
  try {
    const copy = join(scratch, DATABASE);
    await copyFile(database, copy);
    for (const suffix of leftovers) {
      // A server that is still running may tidy its log away between the two copies.
      await copyFile(`${database}${suffix}`, `${copy}${suffix}`).catch((error: unknown) => {
        if (!isMissing(error)) throw error;
      });
    }
    // Finishing an interrupted change means writing, which only ever happens to the copy.
    const db = checked(() => new OldDb(copy, { readOnly: false }));
    return {
      dir, db, unclean: true,
      close: async () => {
        db.close();
        await cleanUp();
      }
    };
  } catch (error) {
    await cleanUp();
    throw error;
  }
}

async function findFolder(path: string): Promise<string> {
  const details = await stat(path).catch((error: unknown) => {
    if (isMissing(error)) throw new BenchError("not_found", `There is nothing at ${path}. Check the folder and try again.`);
    throw error;
  });
  const dir = details.isDirectory() ? path : dirname(path);
  if (!details.isDirectory() && basename(path) !== DATABASE) {
    throw new BenchError("invalid", `${path} is a file. Give the old data folder, the one with ${DATABASE} in it.`);
  }
  if (await isFile(join(dir, DATABASE))) return dir;
  if (await isFile(join(dir, NEW_DATABASE))) {
    throw new BenchError("invalid", `${dir} already belongs to the new BenchLedger. Give the folder the old one used, the one with ${DATABASE} in it.`);
  }
  throw new BenchError("invalid", `${dir} is not an old BenchLedger data folder or backup: there is no ${DATABASE} in it. Give the folder the old server used, or one of its backups.`);
}

export function damagedDatabase(error: unknown): BenchError {
  return new BenchError("invalid", `The old database cannot be read, so it may be damaged. Try one of its backups instead. (${error instanceof Error ? error.message : String(error)})`);
}

function checked(open: () => OldDb): OldDb {
  let db: OldDb;
  try {
    db = open();
  } catch (error) {
    throw damagedDatabase(error);
  }
  if (db.has("inventory_items") && db.has("projects")) return db;
  db.close();
  throw new BenchError("invalid", `That ${DATABASE} was not made by BenchLedger. Give the folder the old BenchLedger server used, or one of its backups.`);
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

export function isMissing(error: unknown): boolean {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return code === "ENOENT" || code === "ENOTDIR";
}
