/** Browser sign-ins. Each lives in the database, so signing out or changing the password really ends it. */
import { createHash, randomBytes } from "node:crypto";
import type { Store } from "@benchledger/core";
import { Signer } from "./secret.js";

export const SESSION_SECONDS = 30 * 24 * 60 * 60;
/** A session in use is extended, but not on every request. */
const RENEW_AFTER_MS = 60 * 60 * 1000;

export class Sessions {
  readonly #store: Store;
  readonly #signer: Signer;

  constructor(store: Store, secret: string) {
    this.#store = store;
    this.#signer = new Signer(secret, "session");
    prepareTable(store);
  }

  /** Returns the value for the cookie. */
  start(): string {
    const id = randomBytes(32).toString("base64url");
    this.#store.db.run("DELETE FROM access_sessions WHERE expiresAt <= ?", [this.#store.now()]);
    this.#store.db.run("INSERT INTO access_sessions (hash, createdAt, expiresAt) VALUES (?, ?, ?)", [hash(id), this.#store.now(), this.#expiry()]);
    return this.#signer.sign(id);
  }

  isValid(cookie: string): boolean {
    return this.#find(cookie) !== null;
  }

  /** Extends a session in use. True when the browser should be given its cookie again. */
  renew(cookie: string): boolean {
    const session = this.#find(cookie);
    if (!session || Date.parse(this.#expiry()) - Date.parse(session.expiresAt) < RENEW_AFTER_MS) return false;
    this.#store.db.run("UPDATE access_sessions SET expiresAt = ? WHERE hash = ?", [this.#expiry(), session.hash]);
    return true;
  }

  end(cookie: string): void {
    const session = this.#find(cookie);
    if (session) this.#store.db.run("DELETE FROM access_sessions WHERE hash = ?", [session.hash]);
  }

  #find(cookie: string): { hash: string; expiresAt: string } | null {
    const id = this.#signer.open(cookie);
    if (id === null) return null;
    return this.#store.db.get<{ hash: string; expiresAt: string }>("SELECT hash, expiresAt FROM access_sessions WHERE hash = ? AND expiresAt > ?", [hash(id), this.#store.now()]) ?? null;
  }

  #expiry(): string {
    return new Date(Date.parse(this.#store.now()) + SESSION_SECONDS * 1000).toISOString();
  }
}

function prepareTable(store: Store): void {
  store.db.exec("CREATE TABLE IF NOT EXISTS access_sessions (hash TEXT PRIMARY KEY, createdAt TEXT NOT NULL, expiresAt TEXT NOT NULL)");
}

export function endAllSessions(store: Store): void {
  prepareTable(store);
  store.db.run("DELETE FROM access_sessions");
}

function hash(id: string): string {
  return createHash("sha256").update(id).digest("hex");
}
