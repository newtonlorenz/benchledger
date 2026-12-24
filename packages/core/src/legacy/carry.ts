/** What is shared while a workshop is brought over: new codes for old IDs, and what to tell the person afterwards. */
import type { NewRow, Store } from "../store/store.js";
import { TABLES, asCode } from "../store/tables.js";
import type { TableName } from "../store/tables.js";
import { count } from "./wording.js";

/** A finished row, waiting to be written with the code and dates it already has. */
export type Ready<K extends TableName> = NewRow<K> & { id: string; createdAt: string; updatedAt: string };

/** Old IDs were only unique within their own kind of thing. */
type OldThing = "item" | "image" | "event" | "project" | "revision" | "work" | "workRevision" | "line" | "file" | "upload" | "setup";

export class Codes {
  readonly #store: Store;
  readonly #known = new Map<string, string>();
  readonly #aliases = new Map<string, string>();
  /** Old IDs that look like a new code, so typing one now finds something else. */
  readonly misleading: string[] = [];

  constructor(store: Store) {
    this.#store = store;
  }

  /** Takes the next free code. The whole migration is one database transaction, so an abandoned run gives them back. */
  next(table: TableName): string {
    const { prefix } = TABLES[table];
    return `${prefix}-${this.#store.nextNumber(prefix)}`;
  }

  /** Remembers which new thing an old ID stands for. */
  link(thing: OldThing, oldId: string, id: string): string {
    this.#known.set(`${thing}:${oldId}`, id);
    return this.alias(oldId, id);
  }

  assign(thing: OldThing, oldId: string, table: TableName): string {
    return this.link(thing, oldId, this.next(table));
  }

  /** Makes an old ID findable. The first thing to claim one keeps it. */
  alias(oldId: string, id: string): string {
    const name = oldId.trim();
    if (asCode(name) !== null) {
      if (asCode(name) !== id) this.misleading.push(`${name} is now ${id}`);
    } else if (name !== "" && !this.#aliases.has(name)) {
      this.#aliases.set(name, id);
    }
    return id;
  }

  find(thing: OldThing, oldId: string | null | undefined): string | null {
    return oldId ? this.#known.get(`${thing}:${oldId}`) ?? null : null;
  }

  get aliases(): ReadonlyMap<string, string> {
    return this.#aliases;
  }
}

/** What the person should hear about when it is done. */
export class Tally {
  /** Things worth checking by hand. */
  readonly warnings: string[] = [];
  /** Things left behind on purpose. */
  readonly skipped: string[] = [];

  warn(message: string): void {
    this.warnings.push(message);
  }

  /** Something left behind, when there was any of it. */
  leftOut(amount: number, one: string, many: string, why: string): void {
    if (amount > 0) this.skipped.push(`${count(amount, one, many)} ${why}`);
  }
}
