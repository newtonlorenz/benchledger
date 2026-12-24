/** Who may do what. The seam between access control, the HTTP routes, MCP and OAuth. */
import type { Actor } from "@benchledger/core";

export type Scope = "read" | "write";

/** A caller whose identity has been checked. */
export interface Principal {
  actor: Actor;
  scope: Scope;
  via: "session" | "token" | "oauth";
  /** Token code for via token and oauth. */
  tokenId: string | null;
}

export interface TokenRecord {
  id: string;
  /** Shown in the activity feed: "Claude Code". */
  name: string;
  /** Which app it was made for: claude-code, codex, cursor... Drives the icon and setup help. */
  client: string;
  scope: Scope;
  via: "token" | "oauth";
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface CreateToken {
  name: string;
  client: string;
  scope: Scope;
  via?: "token" | "oauth";
  /** Seconds from now. Left out, a personal token does not expire. */
  expiresIn?: number;
  /** For OAuth: the resource the token is good for. */
  audience?: string;
}

export interface TokenService {
  /** Returns the secret once; only its SHA-256 is stored. */
  create(input: CreateToken): { secret: string; token: TokenRecord };
  list(): TokenRecord[];
  /** False when nothing has this code. What it wrote so far keeps the name it had then. */
  rename(id: string, name: string): boolean;
  revoke(id: string): boolean;
  /** Checks `Authorization: Bearer ...`. Records the time of last use at most once a minute. */
  verifyBearer(header: string | undefined): Principal | null;
}

export interface AccessStatus {
  /** setup: nobody owns this workshop yet. open: anyone on the network. password: sign in. */
  mode: "setup" | "open" | "password";
  signedIn: boolean;
  /** Whether claiming it needs the code printed in the server log. */
  needsSetupCode: boolean;
}
