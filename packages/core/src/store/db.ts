import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue, StatementSync } from "node:sqlite";
import { BenchError } from "../contract/errors.js";

export type SqlValue = string | number | bigint | Uint8Array | null;
export type SqlRow = Record<string, unknown>;

const STATEMENT_CACHE_LIMIT = 256;

/** A thin wrapper around Node's built-in synchronous SQLite: prepared-statement reuse and nested transactions. */
export class Db {
  readonly #connection: DatabaseSync;
  readonly #statements = new Map<string, StatementSync>();
  #depth = 0;
  #open = true;

  /** `lasting` means that what was saved is still there after a power cut. */
  constructor(path: string, { lasting = true }: { lasting?: boolean } = {}) {
    this.#connection = new DatabaseSync(path);
    // The wait comes first, because everything after it may meet another program that is just starting or stopping.
    this.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = ${lasting ? "FULL" : "OFF"};
      PRAGMA foreign_keys = ON;
    `);
  }

  exec(sql: string): void {
    explained(() => this.#connection.exec(sql));
  }

  run(sql: string, parameters: readonly SqlValue[] = []): { changes: number } {
    const result = explained(() => this.#statement(sql).run(...(parameters as SQLInputValue[])));
    return { changes: Number(result.changes) };
  }

  all<T = SqlRow>(sql: string, parameters: readonly SqlValue[] = []): T[] {
    return this.#statement(sql).all(...(parameters as SQLInputValue[])) as T[];
  }

  get<T = SqlRow>(sql: string, parameters: readonly SqlValue[] = []): T | undefined {
    return this.#statement(sql).get(...(parameters as SQLInputValue[])) as T | undefined;
  }

  /** Runs `work` atomically. Nested calls become savepoints. `work` must be synchronous. */
  transaction<T>(work: () => T): T {
    const outermost = this.#depth === 0;
    const savepoint = `sp_${this.#depth}`;
    this.exec(outermost ? "BEGIN IMMEDIATE" : `SAVEPOINT ${savepoint}`);
    this.#depth += 1;
    try {
      const result = work();
      if (result instanceof Promise) throw new Error("Database transactions must be synchronous");
      this.exec(outermost ? "COMMIT" : `RELEASE ${savepoint}`);
      return result;
    } catch (error) {
      // A full disk makes SQLite roll everything back by itself, and then there is nothing left to do.
      if (this.#connection.isTransaction) this.exec(outermost ? "ROLLBACK" : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
      throw error;
    } finally {
      this.#depth -= 1;
    }
  }

  get inTransaction(): boolean {
    return this.#depth > 0;
  }

  close(): void {
    if (!this.#open) return;
    this.#open = false;
    this.#statements.clear();
    this.#connection.close();
  }

  #statement(sql: string): StatementSync {
    const cached = this.#statements.get(sql);
    if (cached) {
      this.#statements.delete(sql);
      this.#statements.set(sql, cached);
      return cached;
    }
    const prepared = this.#connection.prepare(sql);
    this.#statements.set(sql, prepared);
    if (this.#statements.size > STATEMENT_CACHE_LIMIT) {
      const oldest = this.#statements.keys().next().value;
      if (oldest !== undefined) this.#statements.delete(oldest);
    }
    return prepared;
  }
}

const SQLITE_BUSY = 5;
const SQLITE_FULL = 13;

/** Says in words what a person can do something about. */
function explained<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    const code = error instanceof Error && "errcode" in error ? Number(error.errcode) & 0xff : 0;
    if (code === SQLITE_FULL) throw new BenchError("busy", "The disk is full, so nothing was saved. Free some space, then try again.");
    if (code === SQLITE_BUSY) throw new BenchError("busy", "Another program is using this workshop right now, so nothing was saved. Try again in a moment.");
    throw error;
  }
}
