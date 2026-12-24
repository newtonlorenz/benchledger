/** Access tokens for assistants and scripts. Only a SHA-256 of each secret is kept. */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { BenchError } from "@benchledger/core";
import type { Store } from "@benchledger/core";
import type { CreateToken, Principal, TokenRecord, TokenService } from "./types.js";

const SECRET = /^Bearer +(bl_[A-Za-z0-9_-]{43})$/iu;
const LAST_USED_EVERY_MS = 60_000;

interface TokenRow extends TokenRecord {
  hash: string;
  audience: string | null;
}

export interface TokenOptions {
  /** The origin tokens made for one address must match. Null when there is no public address. */
  publicBaseUrl?: string | null;
}

export function createTokenService(store: Store, options: TokenOptions = {}): TokenService {
  const { db } = store;
  db.exec(`CREATE TABLE IF NOT EXISTS access_tokens (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, client TEXT NOT NULL, scope TEXT NOT NULL, via TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE, audience TEXT, createdAt TEXT NOT NULL, lastUsedAt TEXT, expiresAt TEXT
  )`);

  const now = (): number => Date.parse(store.now());
  const removeExpired = (): void => {
    db.run("DELETE FROM access_tokens WHERE expiresAt IS NOT NULL AND expiresAt <= ?", [store.now()]);
  };

  return {
    create(input: CreateToken): { secret: string; token: TokenRecord } {
      const name = cleanName(input.name);
      const client = cleanLabel(input.client, "Say which app the connection is for.");
      if (input.scope !== "read" && input.scope !== "write") throw new BenchError("invalid", "Access is either read or write.");
      if (input.expiresIn !== undefined && !(Number.isFinite(input.expiresIn) && input.expiresIn > 0)) {
        throw new BenchError("invalid", "The time a connection lasts should be more than zero seconds.");
      }
      const secret = `bl_${randomBytes(32).toString("base64url")}`;
      return db.transaction(() => {
        removeExpired();
        const row: TokenRow = {
          id: `K-${store.nextNumber("K")}`,
          name,
          client,
          scope: input.scope,
          via: input.via ?? "token",
          hash: sha256(secret),
          audience: input.audience ?? null,
          createdAt: store.now(),
          lastUsedAt: null,
          expiresAt: input.expiresIn === undefined ? null : new Date(now() + input.expiresIn * 1000).toISOString()
        };
        db.run(
          "INSERT INTO access_tokens (id, name, client, scope, via, hash, audience, createdAt, lastUsedAt, expiresAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [row.id, row.name, row.client, row.scope, row.via, row.hash, row.audience, row.createdAt, row.lastUsedAt, row.expiresAt]
        );
        return { secret, token: view(row) };
      });
    },

    list(): TokenRecord[] {
      return db
        .all<TokenRow>("SELECT * FROM access_tokens WHERE expiresAt IS NULL OR expiresAt > ? ORDER BY createdAt DESC, CAST(substr(id, 3) AS INTEGER) DESC", [store.now()])
        .map(view);
    },

    rename(id: string, name: string): boolean {
      return db.run("UPDATE access_tokens SET name = ? WHERE id = ?", [cleanName(name), id]).changes > 0;
    },

    revoke(id: string): boolean {
      return db.run("DELETE FROM access_tokens WHERE id = ?", [id]).changes > 0;
    },

    verifyBearer(header: string | undefined): Principal | null {
      const secret = SECRET.exec(header ?? "")?.[1];
      if (secret === undefined) return null;
      const hash = sha256(secret);
      const row = db.get<TokenRow>("SELECT * FROM access_tokens WHERE hash = ?", [hash]);
      if (!row || !timingSafeEqual(Buffer.from(row.hash), Buffer.from(hash))) return null;
      if (row.expiresAt !== null && Date.parse(row.expiresAt) <= now()) return null;
      if (row.audience !== null && !sameOrigin(row.audience, options.publicBaseUrl)) return null;
      if (row.lastUsedAt === null || now() - Date.parse(row.lastUsedAt) >= LAST_USED_EVERY_MS) {
        db.run("UPDATE access_tokens SET lastUsedAt = ? WHERE id = ?", [store.now(), row.id]);
      }
      return { actor: { kind: "agent", name: row.name }, scope: row.scope, via: row.via, tokenId: row.id };
    }
  };
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function sameOrigin(audience: string, publicBaseUrl: string | null | undefined): boolean {
  return Boolean(publicBaseUrl) && URL.canParse(audience) && new URL(audience).origin === publicBaseUrl;
}

export const cleanName = (value: unknown): string => cleanLabel(value, "Give the connection a name, such as Claude Code.");

/** Names are shown in the activity feed, so they are one short line of ordinary text. */
function cleanLabel(value: unknown, message: string): string {
  const label = typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, 80) : "";
  if (label === "") throw new BenchError("invalid", message);
  return label;
}

function view(row: TokenRow): TokenRecord {
  const { id, name, client, scope, via, createdAt, lastUsedAt, expiresAt } = row;
  return { id, name, client, scope, via, createdAt, lastUsedAt, expiresAt };
}
