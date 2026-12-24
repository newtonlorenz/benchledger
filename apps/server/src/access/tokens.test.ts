import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "@benchledger/core";
import { createTokenService } from "./tokens.js";
import type { TokenService } from "./types.js";

let clock = Date.parse("2026-12-24T09:00:00Z");
let store: Store;
let tokens: TokenService;

beforeEach(() => {
  clock = Date.parse("2026-12-24T09:00:00Z");
  store = new Store(":memory:", { now: () => new Date(clock) });
  tokens = createTokenService(store, { publicBaseUrl: "https://bench.example" });
});
afterEach(() => store.close());

const bearer = (secret: string): string => `Bearer ${secret}`;

describe("access tokens", () => {
  it("shows the secret once and stores only its hash", () => {
    const { secret, token } = tokens.create({ name: "Claude Code", client: "claude-code", scope: "write" });
    expect(secret).toMatch(/^bl_[A-Za-z0-9_-]{43}$/u);
    expect(token).toEqual({ id: "K-1", name: "Claude Code", client: "claude-code", scope: "write", via: "token", createdAt: "2026-12-24T09:00:00.000Z", lastUsedAt: null, expiresAt: null });
    expect(JSON.stringify([token, tokens.list(), store.db.all("SELECT * FROM access_tokens")])).not.toContain(secret.slice(3));
  });

  it("recognises its owner", () => {
    const { secret } = tokens.create({ name: "Codex", client: "codex", scope: "read" });
    expect(tokens.verifyBearer(bearer(secret))).toEqual({ actor: { kind: "agent", name: "Codex" }, scope: "read", via: "token", tokenId: "K-1" });
    expect(tokens.verifyBearer(`bearer ${secret}`)?.tokenId).toBe("K-1");
  });

  it("refuses anything else", () => {
    const { secret } = tokens.create({ name: "Codex", client: "codex", scope: "read" });
    const other = `${secret.slice(0, -1)}${secret.endsWith("A") ? "B" : "A"}`;
    for (const header of [undefined, "", "Bearer", secret, `Basic ${secret}`, bearer(other), bearer(`${secret} ${secret}`), bearer(`${secret}x`), bearer("x".repeat(100_000)), bearer("bl_")]) {
      expect(tokens.verifyBearer(header)).toBeNull();
    }
  });

  it("stops working when revoked or expired", () => {
    const kept = tokens.create({ name: "Kept", client: "x", scope: "read" });
    const gone = tokens.create({ name: "Gone", client: "x", scope: "read" });
    const short = tokens.create({ name: "Short", client: "x", scope: "read", expiresIn: 60 });
    expect(tokens.revoke(gone.token.id)).toBe(true);
    expect(tokens.revoke(gone.token.id)).toBe(false);
    expect(tokens.verifyBearer(bearer(gone.secret))).toBeNull();
    expect(tokens.verifyBearer(bearer(short.secret))).not.toBeNull();
    clock += 60_000;
    expect(tokens.verifyBearer(bearer(short.secret))).toBeNull();
    expect(tokens.list().map((token) => token.name)).toEqual(["Kept"]);
    expect(tokens.verifyBearer(bearer(kept.secret))).not.toBeNull();
    expect(tokens.create({ name: "New", client: "x", scope: "read" }).token.id).toBe("K-4");
  });

  it("notes the last use at most once a minute", () => {
    const { secret } = tokens.create({ name: "Codex", client: "codex", scope: "read" });
    const lastUsed = () => tokens.list()[0]!.lastUsedAt;
    tokens.verifyBearer(bearer(secret));
    expect(lastUsed()).toBe("2026-12-24T09:00:00.000Z");
    clock += 59_000;
    tokens.verifyBearer(bearer(secret));
    expect(lastUsed()).toBe("2026-12-24T09:00:00.000Z");
    clock += 1000;
    tokens.verifyBearer(bearer(secret));
    expect(lastUsed()).toBe("2026-12-24T09:01:00.000Z");
  });

  it("accepts a token made for an address only at that address", () => {
    const oauth = { name: "Claude", client: "claude", scope: "write", via: "oauth" } as const;
    const ours = tokens.create({ ...oauth, audience: "https://bench.example/mcp" });
    const elsewhere = tokens.create({ ...oauth, audience: "https://other.example/mcp" });
    expect(tokens.verifyBearer(bearer(ours.secret))?.via).toBe("oauth");
    expect(tokens.verifyBearer(bearer(elsewhere.secret))).toBeNull();
    expect(createTokenService(store).verifyBearer(bearer(ours.secret))).toBeNull();
  });

  it("tidies names and refuses empty ones", () => {
    expect(tokens.create({ name: " My\n\u202eagent\u0000 ", client: "x", scope: "read" }).token.name).toBe("My agent");
    expect(tokens.create({ name: "x".repeat(500), client: "x", scope: "read" }).token.name).toHaveLength(80);
    expect(() => tokens.create({ name: "\n", client: "x", scope: "read" })).toThrow(/name/u);
    expect(() => tokens.create({ name: "x", client: "x", scope: "admin" as "read" })).toThrow(/read or write/u);
    expect(() => tokens.create({ name: "x", client: "x", scope: "read", expiresIn: Number.NaN })).toThrow(/zero seconds/u);
  });
});
