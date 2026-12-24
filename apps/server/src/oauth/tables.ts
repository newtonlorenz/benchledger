/** What signing in remembers. Every secret is kept as a hash only. */
import type { Store } from "@benchledger/core";

export function createOauthTables({ db }: Store): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, redirectUris TEXT NOT NULL, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_grants (
      id TEXT PRIMARY KEY, clientId TEXT NOT NULL, clientName TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL, createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_codes (
      hash TEXT PRIMARY KEY, grantId TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE, redirectUri TEXT NOT NULL, codeChallenge TEXT NOT NULL,
      expiresAt TEXT NOT NULL, usedAt TEXT
    );
    CREATE TABLE IF NOT EXISTS oauth_access (
      tokenId TEXT PRIMARY KEY, hash TEXT NOT NULL, grantId TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE, expiresAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_refresh (
      hash TEXT PRIMARY KEY, grantId TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE, createdAt TEXT NOT NULL, expiresAt TEXT NOT NULL, usedAt TEXT
    );
  `);
}
