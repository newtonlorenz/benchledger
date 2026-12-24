/** Everything that can connect without the password: access keys, and apps connected by signing in. */
import type { Store } from "@benchledger/core";
import { Grants } from "../oauth/grants.js";
import type { TokenRecord, TokenService } from "./types.js";

export interface Connections {
  list(): TokenRecord[];
  /** Null when nothing has this code. */
  rename(id: string, name: string): TokenRecord | null;
  /** False when nothing has this code. */
  end(id: string): boolean;
  endAll(): void;
}

export function connections(store: Store, tokens: TokenService): Connections {
  const grants = new Grants(store, tokens);
  const list = (): TokenRecord[] => {
    const keys = tokens.list().filter(({ via }) => via === "token");
    // An app gets a new token every hour, so the app itself is what gets listed.
    const apps = grants.list().map(({ lastRefreshedAt, ...app }): TokenRecord => ({ ...app, via: "oauth", lastUsedAt: lastRefreshedAt, expiresAt: null }));
    return [...keys, ...apps].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };
  const find = (id: string): TokenRecord | undefined => list().find((one) => one.id === id);
  // An upload link works without a key. It only knows the name of who asked for it, which may have changed since, so all of them go. A new one is quickly asked for.
  const endUploadLinks = (): void => void store.db.run("DELETE FROM uploads WHERE usedAt IS NULL");
  return {
    list,
    rename(id, name) {
      const one = find(id);
      if (!one) return null;
      if (one.via === "oauth") grants.rename(id, name);
      else tokens.rename(id, name);
      return find(id) ?? null;
    },
    end(id) {
      const ended = grants.revoke(id) || tokens.revoke(id);
      if (ended) endUploadLinks();
      return ended;
    },
    endAll() {
      grants.revokeAll();
      for (const { id } of tokens.list()) tokens.revoke(id);
      endUploadLinks();
    }
  };
}
