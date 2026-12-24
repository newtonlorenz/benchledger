/**
 * The storage kernel.
 *
 * Every change goes through `write`, which runs in one transaction and leaves an
 * activity entry: who, what, a readable sentence, and the before-state of every
 * row touched. That entry is what the activity feed shows and what undo uses.
 */
import { BenchError } from "../contract/index.js";
import type { Activity, Actor } from "../contract/index.js";
import { convert } from "../rules/units.js";
import { indexText, matchQuery } from "../rules/words.js";
import { Db } from "./db.js";
import type { SqlRow, SqlValue } from "./db.js";
import { homesOf, pointingAt, pointingNowhere } from "./links.js";
import { TABLES, TABLE_NAMES } from "./tables.js";
import type { BaseRow, Rows, TableName, TableSpec } from "./tables.js";

const SCHEMA_VERSION = 1;

export type NewRow<K extends TableName> = Omit<Rows[K], keyof BaseRow> & Partial<Pick<BaseRow, "id" | "createdAt" | "updatedAt">>;
export type Patch<K extends TableName> = Partial<Omit<Rows[K], keyof BaseRow>>;

/** One row's part in an activity. `fields` holds [before, after] pairs. A setting has its key for an id. */
export interface Change {
  table: TableName | "settings";
  id: string;
  kind: "insert" | "update" | "remove" | "restore";
  /** The row's rev once this change was made. */
  rev: number;
  fields?: Record<string, [unknown, unknown]>;
  /** Made by the stock ledger, so undo reverses the event that goes with it. */
  ledger?: true;
  /** Only tidies up after another change in the same activity. Undo puts it back where nobody has decided otherwise since. */
  follows?: true;
  /** An amount given up for a rough level leaves no stock event. This is the number of the first event after it. */
  place?: number;
}

export interface ActivityRow {
  id: string;
  at: string;
  actor: Actor;
  op: string;
  summary: string;
  projectId: string | null;
  refs: string[];
  changes: Change[];
  undoneAt: string | null;
  /** The change this one took back. Null for a change that was done again. */
  undoes: string | null;
}

export interface ListOptions {
  /** SQL condition on quoted column names. */
  where?: string;
  params?: readonly SqlValue[];
  orderBy?: string;
  limit?: number;
  offset?: number;
  includeDeleted?: boolean;
}

/** Sent to listeners after a change is committed. */
export interface ChangeEvent {
  activityId: string | null;
  op: string;
  projectId: string | null;
  refs: string[];
  tables: string[];
  actor: Actor;
}

export interface SearchMatch {
  id: string;
  type: string;
  title: string;
  snippet: string;
  projectId: string | null;
  score: number;
}

/** Sort orders with the code as tie-break, because one write gives everything the same time. */
export const OLDEST_FIRST = `"createdAt", CAST(substr(id, 3) AS INTEGER)`;
export const NEWEST_FIRST = `"createdAt" DESC, CAST(substr(id, 3) AS INTEGER) DESC`;

const BASE_COLUMNS = ["id", "rev", "createdAt", "updatedAt", "deletedAt"] as const;
const quoted = (column: string): string => `"${column}"`;

function same(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export class Store {
  readonly db: Db;
  readonly #now: () => Date;
  readonly #listeners = new Set<(event: ChangeEvent) => void>();
  #writing = false;

  constructor(path = ":memory:", options: { now?: () => Date; lasting?: boolean } = {}) {
    this.db = new Db(path, options);
    this.#now = options.now ?? (() => new Date());
    try {
      this.#prepareSchema();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  now(): string {
    return this.#now().toISOString();
  }

  close(): void {
    this.#listeners.clear();
    this.db.close();
  }

  onChange(listener: (event: ChangeEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Tells listeners about something that is not an activity, such as a finished file analysis. */
  announce(event: ChangeEvent): void {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // A broken listener must never undo or block a committed change.
      }
    }
  }

  // -------------------------------------------------------------- reading

  get<K extends TableName>(table: K, id: string | null | undefined, options: { includeDeleted?: boolean } = {}): Rows[K] | undefined {
    if (!id) return undefined;
    const row = this.db.get(`SELECT * FROM ${quoted(table)} WHERE id = ?`, [id]);
    if (!row || (row.deletedAt !== null && !options.includeDeleted)) return undefined;
    return this.#decode(table, row);
  }

  list<K extends TableName>(table: K, options: ListOptions = {}): Rows[K][] {
    const conditions = [options.includeDeleted ? null : `"deletedAt" IS NULL`, options.where ? `(${options.where})` : null].filter(Boolean);
    const sql = [
      `SELECT * FROM ${quoted(table)}`,
      conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
      `ORDER BY ${options.orderBy ?? OLDEST_FIRST}`,
      options.limit === undefined ? "" : `LIMIT ${Math.trunc(options.limit)} OFFSET ${Math.trunc(options.offset ?? 0)}`
    ].join(" ");
    return this.db.all(sql, options.params ?? []).map((row) => this.#decode(table, row));
  }

  count(table: TableName, where?: string, params: readonly SqlValue[] = []): number {
    const row = this.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quoted(table)} WHERE "deletedAt" IS NULL${where ? ` AND (${where})` : ""}`, params);
    return row?.n ?? 0;
  }

  /** The current code for something known by another name, such as an ID from before a migration. */
  aliasOf(alias: string): string | undefined {
    return this.db.get<{ id: string }>("SELECT id FROM aliases WHERE alias = ?", [alias.trim()])?.id;
  }

  search(query: string, options: { types?: readonly string[]; limit?: number; mode?: Parameters<typeof matchQuery>[1] } = {}): SearchMatch[] {
    const match = matchQuery(query, options.mode ?? "all");
    if (!match) return [];
    const types = options.types ?? [];
    return this.db.all<SearchMatch>(
      `SELECT m.id AS id, m.type AS type, m.title AS title, m.body AS snippet, m.projectId AS projectId, bm25(search_index, 8.0, 1.0) AS score
       FROM search_index JOIN search_rows m ON m.rowid = search_index.rowid
       WHERE search_index MATCH ? ${types.length ? `AND m.type IN (${types.map(() => "?").join(",")})` : ""}
       ORDER BY score LIMIT ?`,
      [match, ...types, options.limit ?? 20]
    );
  }

  activity(id: string): ActivityRow | undefined {
    const row = this.db.get("SELECT * FROM activity WHERE id = ?", [id]);
    return row ? decodeActivity(row) : undefined;
  }

  /** The newest first. An undo that was taken back itself says nothing any more. With `standing`, what was undone is left out too. */
  listActivity(options: { projectId?: string; before?: string; limit?: number; by?: Actor["kind"]; actor?: Actor; standing?: boolean; everything?: boolean } = {}): ActivityRow[] {
    const conditions: string[] = options.everything ? [] : [options.standing ? "undoneAt IS NULL" : "(undoneAt IS NULL OR undoes IS NULL)"];
    const params: SqlValue[] = [];
    if (options.projectId) {
      conditions.push("projectId = ?");
      params.push(options.projectId);
    }
    if (options.before) {
      conditions.push("n < ?");
      params.push(Number(options.before.replace(/^A-/u, "")));
    }
    if (options.by) {
      conditions.push("json_extract(actor, '$.kind') = ?");
      params.push(options.by);
    }
    // A person may have the same name as an assistant.
    if (options.actor) {
      conditions.push("json_extract(actor, '$.kind') = ?", "json_extract(actor, '$.name') = ?");
      params.push(options.actor.kind, options.actor.name);
    }
    return this.db
      .all(`SELECT * FROM activity ${conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""} ORDER BY n DESC LIMIT ?`, [...params, options.limit ?? 50])
      .map(decodeActivity);
  }

  /** What was written to the fields of some rows after an activity, by code. What was undone again, or done again after it was undone, is as if it never was. */
  touchesSince(activityId: string, ids: readonly string[]): Map<string, Touch[]> {
    const n = Number(activityId.slice(2));
    const { cancelled, older } = this.#undoneSince(n);
    const touches = new Map<string, Touch[]>(ids.map((id) => [id, []]));
    const rows = this.db.all<{ n: number; id: string; field: string; follows: number | null }>(
      `SELECT a.n AS n, json_extract(c.value, '$.id') AS id, f.key AS field, json_extract(c.value, '$.follows') AS follows
       FROM activity a, json_each(a.changes) c, json_each(c.value, '$.fields') f
       WHERE a.n > ? AND json_extract(c.value, '$.id') IN (SELECT value FROM json_each(?))`,
      [n, JSON.stringify(ids)]
    );
    for (const row of rows) if (!cancelled.has(row.n)) touches.get(row.id)!.push({ field: row.field, by: row.follows ? "tidying" : older.has(row.n) ? "older" : "somebody" });
    return touches;
  }

  /** The newest change since an activity that touched one of these rows, and still counts. With `fields`, only what changed one of those. */
  newestSince(activityId: string, ids: readonly string[], fields?: readonly string[]): ActivityRow | undefined {
    const n = Number(activityId.slice(2));
    const { cancelled } = this.#undoneSince(n);
    const rows = this.db.all<{ n: number; id: string }>(
      `SELECT DISTINCT a.n AS n, a.id AS id FROM activity a, json_each(a.changes) c
       WHERE a.n > ? AND json_extract(c.value, '$.id') IN (SELECT value FROM json_each(?)) AND json_extract(c.value, '$.follows') IS NULL
         ${fields ? "AND EXISTS (SELECT 1 FROM json_each(c.value, '$.fields') f WHERE f.key IN (SELECT value FROM json_each(?)))" : ""}
       ORDER BY a.n DESC`,
      [n, JSON.stringify(ids), ...(fields ? [JSON.stringify(fields)] : [])]
    );
    return this.activity(rows.find((row) => !cancelled.has(row.n))?.id ?? "");
  }

  /**
   * Which activities after this one cancel each other out: a change with its undo, and an undo with
   * the doing again. And which take back, or do again, only what is older than this one.
   */
  #undoneSince(n: number): { cancelled: Set<number>; older: Set<number> } {
    const rows = this.db.all<{ n: number; id: string; at: string; undoneAt: string | null; undoes: string | null; op: string }>(
      "SELECT n, id, at, undoneAt, undoes, op FROM activity WHERE n > ? AND (undoneAt IS NOT NULL OR undoes IS NOT NULL OR op = 'undo') ORDER BY n", [n]
    );
    const byUndone = new Map(rows.flatMap((row) => (row.undoes === null ? [] : [[row.undoes, row.n]])));
    // Doing something again does not say what it undid, but it was recorded at that very time.
    const again = new Map(rows.flatMap((row) => (row.undoes === null && row.op === "undo" ? [[row.at, row.n]] : [])));
    const cancelled = new Set<number>();
    for (const row of rows) {
      const by = row.undoneAt === null || cancelled.has(row.n) ? undefined : row.undoes === null ? byUndone.get(row.id) : again.get(row.undoneAt);
      if (by !== undefined) cancelled.add(row.n).add(by);
    }
    const undone = new Set(rows.map((row) => row.undoneAt));
    const older = rows.filter((row) => (row.undoes === null ? row.op === "undo" && !undone.has(row.at) : Number(row.undoes.slice(2)) <= n));
    return { cancelled, older: new Set(older.map((row) => row.n)) };
  }

  /** Where the amount of each item was given up for a rough level, by item. Only changes that still stand. */
  amountsGivenUp(): Map<string, number[]> {
    const places = new Map<string, number[]>();
    // Changes from before the place was kept are placed by their time.
    const rows = this.db.all<{ id: string; place: number }>(
      `SELECT g.id AS id, COALESCE(g.place, (SELECT MIN(CAST(substr(e.id, 3) AS INTEGER)) FROM stock_events e WHERE e.itemId = g.id AND e.createdAt >= g.at), 1e15) AS place
       FROM (
         SELECT a.n AS n, a.at AS at, c.key AS key, json_extract(c.value, '$.id') AS id, json_extract(c.value, '$.place') AS place
         FROM activity a, json_each(a.changes) c
         WHERE a.undoneAt IS NULL AND a.undoes IS NULL AND instr(a.changes, '"quantity":[') > 0 AND json_extract(c.value, '$.table') = 'items' AND json_extract(c.value, '$.ledger') IS NULL
           AND json_extract(c.value, '$.fields.quantity[0]') IS NOT NULL AND json_extract(c.value, '$.fields.quantity[1]') IS NULL
       ) g ORDER BY g.n, g.key`
    );
    for (const { id, place } of rows) places.set(id, [...(places.get(id) ?? []), place]);
    return places;
  }

  /** Every time a row got another unit, oldest first, by code. Amounts written down before that are in the unit it had. */
  unitChanges(): Map<string, { n: number; from: string }[]> {
    const changes = new Map<string, { n: number; from: string }[]>();
    const rows = this.db.all<{ n: number; id: string; from: string }>(
      `SELECT a.n AS n, json_extract(c.value, '$.id') AS id, json_extract(c.value, '$.fields.unit[0]') AS "from" FROM activity a, json_each(a.changes) c
       WHERE instr(a.changes, '"unit":[') > 0 AND json_extract(c.value, '$.fields.unit[0]') IS NOT NULL ORDER BY a.n, c.key`
    );
    for (const { id, ...change } of rows) changes.set(id, [...(changes.get(id) ?? []), change]);
    return changes;
  }

  getSetting<T>(key: string): T | undefined {
    const row = this.db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
    return row ? (JSON.parse(row.value) as T) : undefined;
  }

  /** `undefined` forgets it, as if nobody had ever chosen. */
  setSetting(key: string, value: unknown): void {
    if (value === undefined) this.db.run("DELETE FROM settings WHERE key = ?", [key]);
    else this.db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, JSON.stringify(value)]);
  }

  // -------------------------------------------------------------- writing

  /** Runs `work` in one transaction and records what it changed as one activity, whose code goes to `recorded`. */
  write<T>(actor: Actor, op: string, work: (tx: Tx) => T, recorded?: (activityId: string) => void): T {
    if (this.#writing) throw new Error("store.write cannot be nested; pass the transaction along");
    this.#writing = true;
    let event: ChangeEvent | undefined;
    try {
      const result = this.db.transaction(() => {
        const tx = new Tx(this, actor);
        const value = work(tx);
        event = tx.finish(op);
        return value;
      });
      this.#writing = false;
      if (event?.activityId) recorded?.(event.activityId);
      if (event) this.announce(event);
      return result;
    } finally {
      this.#writing = false;
    }
  }

  /** Reserves the next code for a prefix. Only call inside a write. */
  nextNumber(prefix: string): number {
    const row = this.db.get<{ next: number }>(
      "INSERT INTO counters (prefix, next) VALUES (?, 2) ON CONFLICT(prefix) DO UPDATE SET next = next + 1 RETURNING next",
      [prefix]
    );
    return row!.next - 1;
  }

  /** Internal to Tx. Writes a row as given and keeps the search index in step. */
  putRow<K extends TableName>(table: K, row: Rows[K], isNew: boolean): void {
    const spec = TABLES[table] as TableSpec<K>;
    const columns = [...BASE_COLUMNS, ...(Object.keys(spec.columns) as string[])];
    const encoded = columns.map((column) => encode((row as unknown as SqlRow)[column], (spec.columns as Record<string, string>)[column]));
    if (isNew) {
      this.db.run(`INSERT INTO ${quoted(table)} (${columns.map(quoted).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, encoded);
    } else {
      this.db.run(`UPDATE ${quoted(table)} SET ${columns.slice(1).map((column) => `${quoted(column)} = ?`).join(", ")} WHERE id = ?`, [...encoded.slice(1), row.id]);
    }
    this.#reindex(table, row);
  }

  /** Rebuilds the whole search index from the stored rows. */
  rebuildSearch(): void {
    this.db.transaction(() => {
      this.db.exec("DELETE FROM search_index; DELETE FROM search_rows;");
      for (const table of TABLE_NAMES) for (const row of this.list(table)) this.#reindex(table, row);
    });
  }

  #reindex<K extends TableName>(table: K, row: Rows[K]): void {
    const spec = TABLES[table] as TableSpec<K>;
    if (!spec.index) return;
    const existing = this.db.get<{ rowid: number }>("SELECT rowid FROM search_rows WHERE id = ?", [row.id]);
    const entry = row.deletedAt === null ? spec.index(row) : null;
    if (existing) {
      this.db.run("DELETE FROM search_index WHERE rowid = ?", [existing.rowid]);
      if (!entry) this.db.run("DELETE FROM search_rows WHERE rowid = ?", [existing.rowid]);
    }
    if (!entry) return;
    const body = entry.body.filter((part) => part !== null && part !== undefined && part !== "").join(" \u00b7 ");
    // Every word can be found. Only the start is kept to show.
    const shown = body.slice(0, 4000);
    const saved = existing
      ? (this.db.run("UPDATE search_rows SET type = ?, title = ?, body = ?, projectId = ? WHERE rowid = ?", [entry.type, entry.title, shown, entry.projectId, existing.rowid]), existing)
      : this.db.get<{ rowid: number }>("INSERT INTO search_rows (id, type, title, body, projectId) VALUES (?, ?, ?, ?, ?) RETURNING rowid", [row.id, entry.type, entry.title, shown, entry.projectId])!;
    this.db.run("INSERT INTO search_index (rowid, title, body) VALUES (?, ?, ?)", [saved.rowid, indexText(entry.title), indexText(`${row.id.replace("-", "")} ${body}`)]);
  }

  #decode<K extends TableName>(table: K, row: SqlRow): Rows[K] {
    const spec = TABLES[table] as TableSpec<K>;
    const result: SqlRow = {};
    for (const column of BASE_COLUMNS) result[column] = row[column];
    for (const [column, type] of Object.entries(spec.columns) as [string, string][]) {
      const value = row[column];
      result[column] = type === "json" ? (value === null ? null : JSON.parse(value as string)) : type === "bool" ? value === 1 : value;
    }
    return result as unknown as Rows[K];
  }

  #prepareSchema(): void {
    const version = this.db.get<{ user_version: number }>("PRAGMA user_version")!.user_version;
    if (version > SCHEMA_VERSION) {
      throw new BenchError("unsupported", "This data folder was last opened by a newer BenchLedger. Update BenchLedger to open it.");
    }
    this.db.transaction(() => {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS counters (prefix TEXT PRIMARY KEY, next INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS aliases (alias TEXT PRIMARY KEY, id TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS requests (key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, response TEXT NOT NULL, at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS activity (
          n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, at TEXT NOT NULL, actor TEXT NOT NULL, op TEXT NOT NULL,
          summary TEXT NOT NULL, projectId TEXT, refs TEXT NOT NULL, changes TEXT NOT NULL, undoneAt TEXT, undoes TEXT
        );
        CREATE INDEX IF NOT EXISTS activity_project ON activity (projectId, n);
        CREATE TABLE IF NOT EXISTS file_analysis (
          sha256 TEXT PRIMARY KEY, status TEXT NOT NULL, meta TEXT NOT NULL, hasThumb INTEGER NOT NULL,
          viewable INTEGER NOT NULL, analyser INTEGER NOT NULL, readAs TEXT, at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS uploads (ticket TEXT PRIMARY KEY, place TEXT NOT NULL, actor TEXT NOT NULL, expiresAt TEXT NOT NULL, usedAt TEXT);
        CREATE TABLE IF NOT EXISTS search_rows (rowid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, projectId TEXT);
        CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(title, body, tokenize = "unicode61 remove_diacritics 2 tokenchars '_'", prefix = '2 3');
      `);
      for (const table of TABLE_NAMES) this.#prepareTable(table);
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    });
  }

  /** Creates a table, or adds columns that a newer release introduced. */
  #prepareTable(table: TableName): void {
    const spec = TABLES[table];
    const sqlType: Record<string, string> = { text: "TEXT", int: "INTEGER", real: "REAL", bool: "INTEGER", json: "TEXT" };
    const own = Object.entries(spec.columns) as [string, string][];
    this.db.exec(`CREATE TABLE IF NOT EXISTS ${quoted(table)} (
      id TEXT PRIMARY KEY, rev INTEGER NOT NULL, "createdAt" TEXT NOT NULL, "updatedAt" TEXT NOT NULL, "deletedAt" TEXT,
      ${own.map(([column, type]) => `${quoted(column)} ${sqlType[type]}`).join(", ")}
    )`);
    const present = new Set(this.db.all<{ name: string }>(`PRAGMA table_info(${quoted(table)})`).map((column) => column.name));
    for (const [column, type] of own) if (!present.has(column)) this.db.exec(`ALTER TABLE ${quoted(table)} ADD COLUMN ${quoted(column)} ${sqlType[type]}`);
    for (const column of spec.indexes ?? []) this.db.exec(`CREATE INDEX IF NOT EXISTS ${quoted(`${table}_${String(column)}`)} ON ${quoted(table)} (${quoted(String(column))})`);
  }
}

function encode(value: unknown, type: string | undefined): SqlValue {
  if (value === undefined || value === null) return null;
  if (type === "json") return JSON.stringify(value);
  if (type === "bool") return value ? 1 : 0;
  return value as SqlValue;
}

function decodeActivity(row: SqlRow): ActivityRow {
  return {
    id: row.id as string,
    at: row.at as string,
    actor: JSON.parse(row.actor as string) as Actor,
    op: row.op as string,
    summary: row.summary as string,
    projectId: row.projectId as string | null,
    refs: JSON.parse(row.refs as string) as string[],
    changes: JSON.parse(row.changes as string) as Change[],
    undoneAt: row.undoneAt as string | null,
    undoes: row.undoes as string | null
  };
}

/** Names what is in the way, because that is where to go on. */
function builtOn(newer: ActivityRow | undefined, id: string, what: string): BenchError {
  if (!newer) return new BenchError("conflict", `${what} after this change, so this can no longer be undone.`, { id });
  const said = newer.undoes ? `Redo this first: ${newer.summary.replace(/^Undone: /u, "")}` : `Undo this first: ${newer.summary}`;
  return new BenchError("conflict", `${said.replace(/[.!?]$/u, "")}. It builds on this change.`, { id, activity: newer.id });
}

function goneSince(table: TableName, row: BaseRow): BenchError {
  return new BenchError("conflict", `${named(table, row)} was removed after this change. Bring it back first, then undo this.`, { id: row.id });
}

/** "Lamp (P-1)". */
function named(table: TableName, row: BaseRow): string {
  const title = (TABLES[table] as TableSpec<TableName>).index?.(row as Rows[TableName])?.title;
  return title ? `${title} (${row.id})` : row.id;
}

/** The column by which other rows belong to one of these. */
const OWNED_BY: Partial<Record<Change["table"], string>> = { projects: "projectId", versions: "versionId", needs: "needId" };

/** A write to a field: by somebody, by taking back or doing again something older, or only to tidy up after another change. */
interface Touch {
  field: string;
  by: "somebody" | "older" | "tidying";
}

/** Fields that only mean something together with another one: an amount with its unit, and a run's materials with whether they were taken. */
const MEANT_WITH: Partial<Record<Change["table"], readonly [string, readonly string[]]>> = {
  items: ["unit", ["quantity", "lowAt", "want", "unitCost"]], needs: ["unit", ["quantity", "setAside"]], notes: ["unit", ["value"]], runs: ["stockTaken", ["materials"]]
};

/** Whether nobody has decided anything else about a field since. */
const isAsLeft = (touches: readonly Touch[], field: string): boolean => !touches.some((touch) => touch.field === field && touch.by !== "tidying");

/** The ledger works out what an item's amount comes to, also when something older was taken back or done again since. */
const SETTLED: ReadonlySet<string> = new Set(["quantity", "confidence", "countedAt"]);

/** Whether a field still says what it was changed to, and still means the same. */
function stands(table: Change["table"], field: string, touches: readonly Touch[]): boolean {
  const counting = table === "items" ? touches.filter((touch) => !(SETTLED.has(touch.field) && touch.by === "older")) : touches;
  return meantWith(table, field).every((name) => isAsLeft(counting, name));
}

/** A field and those that only mean something together with it. */
function meantWith(table: Change["table"], field: string): string[] {
  const [key, others] = MEANT_WITH[table] ?? ["", []];
  return [field, ...(field === key ? others : others.includes(field) ? [key] : [])];
}

/** One write in progress. Handlers read and change rows through it and say what they did. */
export class Tx {
  readonly store: Store;
  readonly actor: Actor;
  /** One timestamp for everything in this write. */
  readonly at: string;
  readonly #changes: Change[] = [];
  readonly #refs = new Set<string>();
  readonly #new = new Set<string>();
  readonly #live = new Map<TableName, Map<string, Rows[TableName]>>();
  #summary: string | undefined;
  #projectId: string | null = null;
  #undoes: string | null = null;
  #undoing = false;
  #givenUp: Map<string, number[]> | undefined;

  constructor(store: Store, actor: Actor) {
    this.store = store;
    this.actor = actor;
    this.at = store.now();
  }

  get<K extends TableName>(table: K, id: string | null | undefined, options?: { includeDeleted?: boolean }): Rows[K] | undefined {
    return this.store.get(table, id, options);
  }

  list<K extends TableName>(table: K, options?: ListOptions): Rows[K][] {
    return this.store.list(table, options);
  }

  /**
   * Every live row of a table by code, read once and kept up to date for the rest
   * of this write. For work that looks through a whole table again for each line.
   */
  rows<K extends TableName>(table: K): ReadonlyMap<string, Rows[K]> {
    let rows = this.#live.get(table);
    if (!rows) this.#live.set(table, (rows = new Map(this.store.list(table).map((row) => [row.id, row]))));
    return rows as unknown as ReadonlyMap<string, Rows[K]>;
  }

  /** True for a row made in this same write. */
  isNew(id: string): boolean {
    return this.#new.has(id);
  }

  /**
   * Says what happened, in the words the activity feed will show. The last call
   * wins, so an outer operation can describe work done by helpers.
   */
  say(summary: string, about: { projectId?: string | null; refs?: readonly (string | null | undefined)[] } = {}): void {
    this.#summary = summary;
    if (about.projectId !== undefined) this.#projectId = about.projectId;
    if (about.refs) {
      const first = about.refs.filter((id): id is string => Boolean(id));
      const rest = [...this.#refs].filter((id) => !first.includes(id));
      this.#refs.clear();
      for (const id of [...first, ...rest]) this.#refs.add(id);
    }
  }

  /** Whether this goes on record. Taking something back always does, also when everything was that way already. */
  get changed(): boolean {
    return this.#changes.length > 0 || this.#undoing;
  }

  insert<K extends TableName>(table: K, data: NewRow<K>): Rows[K] {
    const prefix = TABLES[table].prefix;
    const row = {
      ...data,
      id: data.id ?? `${prefix}-${this.store.nextNumber(prefix)}`,
      rev: 1,
      createdAt: data.createdAt ?? this.at,
      updatedAt: data.updatedAt ?? this.at,
      deletedAt: null
    } as unknown as Rows[K];
    this.#put(table, row, true);
    this.#new.add(row.id);
    this.#record({ table, id: row.id, kind: "insert", rev: 1 });
    return row;
  }

  /** Changes only the fields that differ. Undefined fields are left alone. */
  update<K extends TableName>(table: K, id: string, patch: Patch<K>, options: { ifRev?: number | undefined; ledger?: true; follows?: true; place?: number | undefined } = {}): Rows[K] {
    // The amount of a removed item goes on being right, because the item may come back.
    const row = this.#mustGet(table, id, { includeDeleted: options.ledger === true });
    if (options.ifRev !== undefined && options.ifRev !== row.rev) {
      throw new BenchError("conflict", `${id} was changed since you read it. Read it again, then save your change.`, { id, yourRev: options.ifRev, currentRev: row.rev, updatedAt: row.updatedAt });
    }
    const fields: Record<string, [unknown, unknown]> = {};
    for (const [key, value] of Object.entries(patch)) {
      const before = (row as unknown as SqlRow)[key];
      if (value !== undefined && !same(before, value)) fields[key] = [before ?? null, value];
    }
    if (Object.keys(fields).length === 0) return row;
    // Nobody worked on something that only follows, so it does not count as touched.
    const next = { ...row, ...Object.fromEntries(Object.entries(fields).map(([key, pair]) => [key, pair[1]])), rev: row.rev + 1, updatedAt: options.follows ? row.updatedAt : this.at };
    this.#put(table, next);
    const place = table === "items" && !options.ledger && (fields.quantity || fields.unit) ? this.#keepPlace(id, fields.quantity, options.place) : options.place;
    this.#record({ table, id, kind: "update", rev: next.rev, fields, ...(options.ledger ? { ledger: true } : {}), ...(options.follows ? { follows: true } : {}), ...(place === undefined ? {} : { place }) });
    return next;
  }

  /** Where an item's amount was given up for a rough level: each time, the number of the first stock event after it. */
  givenUp(itemId: string): readonly number[] {
    this.#givenUp ??= this.store.amountsGivenUp();
    return this.#givenUp.get(itemId) ?? [];
  }

  /** Done again, a rough level or a new unit belongs where it was first, so its place goes along through every undo. */
  #keepPlace(itemId: string, [before, after]: [unknown, unknown] = [null, null], known?: number): number | undefined {
    const place = known ?? this.store.db.get<{ next: number }>("SELECT next FROM counters WHERE prefix = 'S'")?.next ?? 1;
    const places = [...this.givenUp(itemId)];
    if (before !== null && after === null) places.push(place);
    // Without a known place it can only be the last one.
    if (before === null && after !== null && places.length) places.splice(places.lastIndexOf(known ?? places.at(-1)!), 1);
    this.#givenUp!.set(itemId, places.sort((a, b) => a - b));
    return place;
  }

  remove<K extends TableName>(table: K, id: string): Rows[K] {
    const row = this.#mustGet(table, id);
    const next = { ...row, rev: row.rev + 1, updatedAt: this.at, deletedAt: this.at };
    this.#put(table, next);
    this.#record({ table, id, kind: "remove", rev: next.rev });
    return next;
  }

  restore<K extends TableName>(table: K, id: string): Rows[K] {
    const row = this.store.get(table, id, { includeDeleted: true });
    if (!row) throw new BenchError("not_found", `Nothing has the code ${id}.`);
    if (row.deletedAt === null) return row;
    const next = { ...row, rev: row.rev + 1, updatedAt: this.at, deletedAt: null };
    this.#put(table, next);
    this.#record({ table, id, kind: "restore", rev: next.rev });
    return next;
  }

  /** Settings are not rows with codes, so they are kept whole. `before` is what applied until now, defaults included. */
  setSetting(key: string, before: unknown, after: unknown): void {
    if (same(before, after)) return;
    this.store.setSetting(key, after);
    this.#record({ table: "settings", id: key, kind: "update", rev: 0, fields: { value: [before, after] } });
  }

  addAlias(alias: string, id: string): void {
    this.store.db.run("INSERT INTO aliases (alias, id) VALUES (?, ?) ON CONFLICT(alias) DO UPDATE SET id = excluded.id", [alias, id]);
  }

  /** Reverses an earlier activity, refusing if someone has built on it since. Undoing an undo does the first thing again. */
  undo(id: string, reverseStock: (tx: Tx, eventId: string) => void): ActivityRow {
    const activity = this.store.activity(id);
    if (!activity) throw new BenchError("not_found", `There is no activity ${id}.`);
    if (activity.undoneAt) throw new BenchError("conflict", `${id} has already been undone.`);
    if (activity.changes.length === 0 && activity.op !== "undo") throw new BenchError("unsupported", `${id} has nothing to undo.`);
    this.#undoing = true;
    const own = new Set(activity.changes.map((change) => change.id));
    const touches = this.store.touchesSince(id, [...own]);
    // Something put in place here may only be taken back if nobody has built on it since.
    for (const { table, id: rowId, kind } of activity.changes.filter((change) => change.kind === "insert" || change.kind === "restore")) {
      if (table === "settings" || table === "stock_events") continue;
      const last = activity.changes.findLast((change) => change.id === rowId)!;
      const row = this.store.get(table, rowId, { includeDeleted: true })!;
      if (last.kind === "remove") continue;
      if (row.deletedAt !== null) throw goneSince(table, row);
      if (touches.get(rowId)!.some(({ by }) => by !== "tidying")) throw builtOn(this.store.newestSince(id, [rowId, ...this.#addedTo(activity, table, rowId, kind, own)]), rowId, `${named(table, row)} was changed`);
      const added = this.#addedTo(activity, table, rowId, kind, own);
      if (added.length) throw builtOn(this.store.newestSince(id, added), rowId, `Something was added to ${named(table, row)}`);
    }
    for (const change of [...activity.changes].reverse()) this.#reverse(id, change, touches.get(change.id)!, reverseStock);
    this.#checkHomes();
    this.store.db.run("UPDATE activity SET undoneAt = ? WHERE id = ?", [this.at, id]);
    // Done again, it stands as a change of its own.
    this.#undoes = activity.undoes ? null : id;
    return { ...activity, undoneAt: this.at };
  }

  /** What belongs to a row by now and did not come with it. */
  #addedTo(activity: ActivityRow, table: Change["table"], rowId: string, kind: Change["kind"], own: ReadonlySet<string>): string[] {
    return this.#belongingTo(table, rowId).filter((other) => !own.has(other.id) && (kind === "insert" || table !== "versions" || this.#cameSince(activity, other))).map((other) => other.id);
  }

  #reverse(activityId: string, change: Change, touches: readonly Touch[], reverseStock: (tx: Tx, eventId: string) => void): void {
    const { table, id } = change;
    if (table === "settings") {
      const [before, after] = change.fields!.value!;
      if (!same(this.store.getSetting(id), after)) throw builtOn(this.store.newestSince(activityId, [id]), id, "The settings were changed again");
      this.setSetting(id, after, before);
      return;
    }
    if (table === "stock_events") {
      if (change.kind === "insert") reverseStock(this, id);
      return;
    }
    const row = this.store.get(table, id, { includeDeleted: true });
    if (!row || change.ledger) return;
    switch (change.kind) {
      case "insert":
        if (row.deletedAt === null) this.remove(table, id);
        return;
      case "remove":
        this.restore(table, id);
        return;
      case "restore":
        if (row.deletedAt === null) this.remove(table, id);
        return;
      case "update": {
        const fields = Object.entries(change.fields ?? {});
        if (change.follows) {
          const kept = row.deletedAt === null ? fields.filter(([field, [, after]]) => isAsLeft(touches, field) && same((row as unknown as SqlRow)[field], after)) : [];
          // What was reserved was reserved of that item.
          if (table === "needs" && !kept.some(([field]) => field === "itemId")) return;
          if (kept.length) this.update(table, id, Object.fromEntries(kept.map(([field, [before]]) => [field, before])) as Patch<typeof table>, { follows: true });
          return;
        }
        if (row.deletedAt !== null) throw goneSince(table, row);
        if (!fields.every(([field]) => stands(table, field, touches))) throw builtOn(this.store.newestSince(activityId, [id], fields.flatMap(([field]) => meantWith(table, field))), id, `${named(table, row)} was changed`);
        const patch = Object.fromEntries(fields.map(([field, [before]]) => [field, before]));
        const { quantity, unit } = row as Partial<Rows["items"]>;
        // An amount that something older has brought back since is still in the unit from before.
        if (table === "items" && quantity != null && "unit" in patch && !("quantity" in patch)) patch.quantity = convert(quantity, unit!, patch.unit as string);
        this.update(table, id, patch as Patch<typeof table>, { place: change.place });
      }
    }
  }

  /** An undo may not put a thing back into a project or a version that was removed since. */
  #checkHomes(): void {
    for (const { table, id, kind, fields } of [...this.#changes]) {
      if (table === "settings" || table === "stock_events") continue;
      const row = this.store.get(table, id);
      if (!row) continue;
      for (const [field, [place, home]] of Object.entries(homesOf(table, row))) {
        if ((kind === "restore" || (fields && field in fields)) && !this.store.get(place, home)) throw goneSince(place, this.store.get(place, home, { includeDeleted: true })!);
      }
    }
  }

  /** Nothing goes on pointing at what this write removed, or, after an undo, at what was removed in the meantime. */
  #letGo(): void {
    const changes = this.#changes.filter((change): change is Change & { table: TableName } => change.table !== "settings" && change.table !== "stock_events");
    const gone = new Set(changes.filter(({ table, id, kind }) => kind === "remove" && !this.store.get(table, id)).map(({ id }) => id));
    const loose = gone.size ? pointingAt(this.store, gone) : [];
    for (const { table, id, patch } of loose) this.update(table, id, patch, { follows: true });
    if (!this.#undoing) return;
    for (const { table, id } of changes) {
      const row = this.store.get(table, id);
      const left = row && pointingNowhere(this.store, table, row);
      if (left) this.update(table, id, left.patch, { follows: true });
    }
  }

  /** Runs, files and notes keep the version they were for when it is removed, so only what was put into it since is in the way. */
  #cameSince(activity: ActivityRow, row: BaseRow): boolean {
    return row.createdAt > activity.at || !isAsLeft(this.store.touchesSince(activity.id, [row.id]).get(row.id)!, "versionId");
  }

  /** Live rows that belong to a project, a version or a part. Stock history stays whatever happens, so it does not count. */
  #belongingTo(table: Change["table"], id: string): BaseRow[] {
    const column = OWNED_BY[table];
    if (!column) return [];
    const tables = TABLE_NAMES.filter((name) => name !== "stock_events" && column in TABLES[name].columns);
    const rows = tables.flatMap((name): BaseRow[] => this.list(name, { where: `"${column}" = ?`, params: [id] }));
    return table === "needs" ? [...rows, ...this.list("orders").filter((order) => order.lines.some((line) => line.needId === id))] : rows;
  }

  #put<K extends TableName>(table: K, row: Rows[K], isNew = false): void {
    this.store.putRow(table, row, isNew);
    const live = this.#live.get(table);
    if (row.deletedAt === null) live?.set(row.id, row);
    else live?.delete(row.id);
  }

  /** Writes the activity entry. Returns nothing when nothing changed. */
  finish(op: string): ChangeEvent | undefined {
    if (!this.changed) return undefined;
    this.#letGo();
    const n = this.store.nextNumber("A");
    const id = `A-${n}`;
    const refs = [...this.#refs].slice(0, 60);
    const summary = this.#summary ?? `Changed ${refs.slice(0, 3).join(", ")}`;
    this.store.db.run(
      "INSERT INTO activity (n, id, at, actor, op, summary, projectId, refs, changes, undoneAt, undoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)",
      [n, id, this.at, JSON.stringify(this.actor), op, summary, this.#projectId, JSON.stringify(refs), JSON.stringify(this.#changes), this.#undoes]
    );
    return { activityId: id, op, projectId: this.#projectId, refs, tables: [...new Set(this.#changes.map((change) => change.table))], actor: this.actor };
  }

  #record(change: Change): void {
    this.#changes.push(change);
    if (change.table !== "stock_events" && change.table !== "settings" && !change.follows) this.#refs.add(change.id);
  }

  #mustGet<K extends TableName>(table: K, id: string, options?: { includeDeleted?: boolean }): Rows[K] {
    const row = this.store.get(table, id, options);
    if (!row) throw new BenchError("not_found", `Nothing has the code ${id}.`);
    return row;
  }
}

export function activityView(row: ActivityRow, projectName: (id: string) => string | null): Activity {
  return {
    id: row.id,
    at: row.at,
    actor: row.actor,
    op: row.op,
    summary: row.summary,
    projectId: row.projectId,
    projectName: row.projectId ? projectName(row.projectId) : null,
    refs: row.refs,
    undoable: row.undoneAt === null && row.undoes === null && row.changes.length > 0,
    undoneAt: row.undoneAt
  };
}
