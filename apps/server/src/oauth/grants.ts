/**
 * What the owner has allowed, one grant per connected app.
 *
 * A grant starts with a code that works once for a minute. It turns into an
 * access token for an hour and a refresh token for 60 days. Every refresh swaps
 * both. A code or refresh token that turns up twice means somebody copied it,
 * so everything that came from that grant stops working. Only hashes are kept.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Store } from "@benchledger/core";
import { cleanName } from "../access/tokens.js";
import type { Scope, TokenService } from "../access/types.js";
import { createOauthTables } from "./tables.js";

const CODE_SECONDS = 60;
const ACCESS_SECONDS = 3600;
const REFRESH_SECONDS = 60 * 24 * 3600;
/** How long a used code is remembered, to notice a copy. */
const USED_CODE_SECONDS = 24 * 3600;

export interface Permission {
  clientId: string;
  /** Shown in the activity feed and in Connect. */
  clientName: string;
  /** Picks the icon in Connect. */
  kind: string;
  scope: Scope;
  /** The address the tokens are good for. */
  resource: string;
}

export interface CodeRequest extends Permission {
  redirectUri: string;
  codeChallenge: string;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: Scope;
}

export interface ConnectedApp {
  id: string;
  name: string;
  client: string;
  scope: Scope;
  createdAt: string;
  lastRefreshedAt: string;
}

interface GrantRow extends Permission {
  id: string;
  createdAt: string;
}

interface CodeRow {
  grantId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  expiresAt: string;
  usedAt: string | null;
}

interface RefreshRow {
  grantId: string;
  clientId: string;
  expiresAt: string;
  usedAt: string | null;
}

const hash = (secret: string): string => createHash("sha256").update(secret).digest("hex");
const secretOf = (kind: string): string => `${kind}_${randomBytes(32).toString("base64url")}`;

export class Grants {
  readonly #store: Store;
  readonly #tokens: TokenService;

  constructor(store: Store, tokens: TokenService) {
    this.#store = store;
    this.#tokens = tokens;
    createOauthTables(store);
  }

  #in(seconds: number): string {
    return new Date(Date.parse(this.#store.now()) + seconds * 1000).toISOString();
  }

  /** The owner said yes. Returns the code for the app to exchange. */
  createCode({ redirectUri, codeChallenge, ...permission }: CodeRequest): string {
    const { db } = this.#store;
    const code = secretOf("blc");
    return db.transaction(() => {
      this.#tidy();
      // The owner may type this to end the connection, so it is plain and never starts with a dash.
      const id = randomBytes(6).toString("hex");
      db.run("INSERT INTO oauth_grants (id, clientId, clientName, kind, scope, resource, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)", [
        id, permission.clientId, permission.clientName, permission.kind, permission.scope, permission.resource, this.#store.now()
      ]);
      db.run("INSERT INTO oauth_codes (hash, grantId, redirectUri, codeChallenge, expiresAt) VALUES (?, ?, ?, ?, ?)", [hash(code), id, redirectUri, codeChallenge, this.#in(CODE_SECONDS)]);
      return code;
    });
  }

  /** Null means no, whatever the reason: the app has to start again either way. */
  redeemCode(input: { code: string; clientId: string; verifier: string; redirectUri: string | undefined }): IssuedTokens | null {
    const { db } = this.#store;
    return db.transaction(() => {
      const row = db.get<CodeRow>(
        "SELECT c.grantId, g.clientId, c.redirectUri, c.codeChallenge, c.expiresAt, c.usedAt FROM oauth_codes c JOIN oauth_grants g ON g.id = c.grantId WHERE c.hash = ?",
        [hash(input.code)]
      );
      if (!row) return null;
      const fits =
        row.usedAt === null && row.expiresAt > this.#store.now() && row.clientId === input.clientId &&
        (input.redirectUri === undefined || input.redirectUri === row.redirectUri) && answersChallenge(input.verifier, row.codeChallenge);
      if (!fits) {
        // Used before, or tried by somebody it was not meant for.
        this.revoke(row.grantId);
        return null;
      }
      db.run("UPDATE oauth_codes SET usedAt = ? WHERE hash = ?", [this.#store.now(), hash(input.code)]);
      return this.#issue(this.#grant(row.grantId)!);
    });
  }

  /** Swaps a refresh token for a new pair. `scope` may ask for less than was granted, never more. */
  refresh(input: { refreshToken: string; clientId: string; scope: Scope | undefined }): IssuedTokens | null {
    const { db } = this.#store;
    this.followRemovals();
    return db.transaction(() => {
      const row = this.#refreshRow(input.refreshToken);
      if (!row || row.clientId !== input.clientId) return null;
      if (row.usedAt !== null) {
        this.revoke(row.grantId);
        return null;
      }
      if (row.expiresAt <= this.#store.now()) return null;
      db.run("UPDATE oauth_refresh SET usedAt = ? WHERE hash = ?", [this.#store.now(), hash(input.refreshToken)]);
      const grant = this.#grant(row.grantId)!;
      return this.#issue(grant, input.scope === "read" ? "read" : grant.scope);
    });
  }

  /** What a refresh token allows, without using it up. */
  scopeOf(refreshToken: string): Scope | null {
    const row = this.#refreshRow(refreshToken);
    return row ? this.#grant(row.grantId)!.scope : null;
  }

  /** The app gives up its access, with either of its tokens. */
  giveUp(token: string, clientId: string): void {
    const { db } = this.#store;
    const row = this.#refreshRow(token) ?? db.get<{ grantId: string; clientId: string }>(
      "SELECT a.grantId, g.clientId FROM oauth_access a JOIN oauth_grants g ON g.id = a.grantId WHERE a.hash = ?", [hash(token)]);
    if (row && row.clientId === clientId) this.revoke(row.grantId);
  }

  /** Also renames the token the app is using right now, or its changes would carry the old name for up to an hour. */
  rename(grantId: string, name: string): boolean {
    const { db } = this.#store;
    return db.transaction(() => {
      for (const { tokenId } of this.#accessOf(grantId)) this.#tokens.rename(tokenId, name);
      return db.run("UPDATE oauth_grants SET clientName = ? WHERE id = ?", [cleanName(name), grantId]).changes > 0;
    });
  }

  /** Ends a grant and every token that came from it. */
  revoke(grantId: string): boolean {
    const { db } = this.#store;
    return db.transaction(() => {
      for (const { tokenId } of this.#accessOf(grantId)) this.#tokens.revoke(tokenId);
      return db.run("DELETE FROM oauth_grants WHERE id = ?", [grantId]).changes > 0;
    });
  }

  /** Also ends grants whose code the app has not used yet, which no list shows. */
  revokeAll(): void {
    for (const { id } of this.#store.db.all<{ id: string }>("SELECT id FROM oauth_grants")) this.revoke(id);
  }

  /**
   * The owner disconnects an app by removing its token, which knows nothing of
   * grants. A token that is gone before its time was removed, so its grant goes too.
   */
  followRemovals(): void {
    const { db } = this.#store;
    const live = new Set(this.#tokens.list().map(({ id }) => id));
    for (const { tokenId, grantId } of db.all<{ tokenId: string; grantId: string }>("SELECT tokenId, grantId FROM oauth_access WHERE expiresAt > ?", [this.#store.now()])) {
      if (!live.has(tokenId)) this.revoke(grantId);
    }
  }

  /** Apps that can still connect, including those whose access token has run out for now. */
  list(): ConnectedApp[] {
    return this.#store.db.all<ConnectedApp>(
      `SELECT g.id, g.clientName AS name, g.kind AS client, g.scope, g.createdAt, MAX(r.createdAt) AS lastRefreshedAt
       FROM oauth_grants g JOIN oauth_refresh r ON r.grantId = g.id AND r.usedAt IS NULL AND r.expiresAt > ? GROUP BY g.id ORDER BY g.createdAt DESC`,
      [this.#store.now()]
    ).map((row) => ({ ...row }));
  }

  #accessOf(grantId: string): { tokenId: string }[] {
    return this.#store.db.all<{ tokenId: string }>("SELECT tokenId FROM oauth_access WHERE grantId = ?", [grantId]);
  }

  #grant(id: string): GrantRow | undefined {
    return this.#store.db.get<GrantRow>("SELECT * FROM oauth_grants WHERE id = ?", [id]);
  }

  #refreshRow(token: string): RefreshRow | undefined {
    return this.#store.db.get<RefreshRow>(
      "SELECT r.grantId, g.clientId, r.expiresAt, r.usedAt FROM oauth_refresh r JOIN oauth_grants g ON g.id = r.grantId WHERE r.hash = ?", [hash(token)]);
  }

  #issue(grant: GrantRow, scope: Scope = grant.scope): IssuedTokens {
    const { db } = this.#store;
    const { secret, token } = this.#tokens.create({ name: grant.clientName, client: grant.kind, scope, via: "oauth", expiresIn: ACCESS_SECONDS, audience: grant.resource });
    const refreshToken = secretOf("blr");
    db.run("INSERT INTO oauth_access (tokenId, hash, grantId, expiresAt) VALUES (?, ?, ?, ?)", [token.id, hash(secret), grant.id, token.expiresAt ?? this.#in(ACCESS_SECONDS)]);
    db.run("INSERT INTO oauth_refresh (hash, grantId, createdAt, expiresAt) VALUES (?, ?, ?, ?)", [hash(refreshToken), grant.id, this.#store.now(), this.#in(REFRESH_SECONDS)]);
    return { accessToken: secret, refreshToken, expiresIn: ACCESS_SECONDS, scope };
  }

  /** Forgets what can no longer matter. */
  #tidy(): void {
    const { db } = this.#store;
    const now = this.#store.now();
    db.run("DELETE FROM oauth_codes WHERE expiresAt < ?", [this.#in(-USED_CODE_SECONDS)]);
    db.run("DELETE FROM oauth_access WHERE expiresAt < ?", [now]);
    db.run("DELETE FROM oauth_refresh WHERE expiresAt < ?", [now]);
    db.run("DELETE FROM oauth_grants WHERE id NOT IN (SELECT grantId FROM oauth_refresh) AND id NOT IN (SELECT grantId FROM oauth_codes)");
  }
}

/** PKCE with S256: only the app that started the request knows the verifier. */
function answersChallenge(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/u.test(verifier)) return false;
  const [given, expected] = [Buffer.from(createHash("sha256").update(verifier).digest("base64url")), Buffer.from(challenge)];
  return given.length === expected.length && timingSafeEqual(given, expected);
}
