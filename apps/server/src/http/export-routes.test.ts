import { createHash, randomBytes } from "node:crypto";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Clients } from "../oauth/clients.js";
import { Grants } from "../oauth/grants.js";
import { cookieFrom, openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";

let server: TestServer;
afterEach(() => server.close());
const YOU = { kind: "person", name: "You" } as const;
const PASSWORD = "three quiet spools";
/** Where the copy of the database is while it is being sent. */
const halfDone = () => readdirSync(join(server.bench.dir, "files", "incoming"));

function databaseIn(zip: Record<string, Uint8Array>): DatabaseSync {
  const path = join(server.bench.dir, "from-the-zip.db");
  writeFileSync(path, zip["benchledger.db"]!);
  return new DatabaseSync(path, { readOnly: true });
}

describe("GET /api/export", () => {
  it("is named after the day of whoever asks, and believes nothing else in its place", async () => {
    server = await openTestServer({}, { now: () => new Date("2026-12-24T23:30:00Z") });
    const nameFor = async (query: string) => String((await server.send("GET", `/api/export${query}`)).headers["content-disposition"]);
    expect(await nameFor("?day=2026-12-25")).toBe('attachment; filename="benchledger-2026-12-25.zip"');
    for (const query of ["", "?day=today", "?day=2026-12-25%22;x", "?day=2026-12-25&day=2026-12-26"]) expect(await nameFor(query)).toBe('attachment; filename="benchledger-2026-12-24.zip"');
  });

  it("contains everything, readable without BenchLedger", async () => {
    server = await openTestServer();
    await server.send("POST", "/api/ops/save_project", { body: { name: "Lamp", parts: [{ name: "M3 insert", quantity: 4 }] } });
    await server.send("POST", "/api/ops/save_stock", { body: { items: [{ name: "Black PETG", count: 700, unit: "g" }, { name: "Old glue" }] } });
    await server.send("POST", "/api/ops/remove", { body: { id: "I-2" } });
    const big = Buffer.alloc(300_000, "layer ");
    await server.bench.addFile(big, { name: "lid.gcode", project: "Lamp" }, YOU);
    await server.bench.addFile(Buffer.from("notes"), { name: "read me.txt" }, YOU);
    const gone = await server.bench.addFile(Buffer.from("gone"), { name: "gone.txt" }, YOU);
    rmSync(server.bench.files.path(gone.sha256));
    server.access.tokens.create({ name: "Secret agent", client: "x", scope: "read" });

    const response = await server.send("GET", "/api/export");
    expect(response.headers).toMatchObject({ "content-type": "application/zip", "content-disposition": expect.stringMatching(/^attachment; filename="benchledger-\d{4}-\d{2}-\d{2}\.zip"$/u) });
    const zip = unzipSync(response.rawPayload);
    expect(Object.keys(zip)).toEqual(["workshop.json", "benchledger.db", "files/F-1 lid.gcode", "files/F-2 read me.txt"]);
    expect(Buffer.from(zip["files/F-1 lid.gcode"]!).equals(big)).toBe(true);

    const text = Buffer.from(zip["workshop.json"]!).toString("utf8");
    const data = JSON.parse(text);
    expect(data).toMatchObject({ format: "benchledger-export", formatVersion: 1, settings: { currency: expect.any(String) } });
    expect(data.items.map((item: { name: string }) => item.name)).toEqual(["Black PETG"]);
    expect(data.needs).toHaveLength(1);
    expect(data.files.map((file: { path: string | null }) => file.path)).toEqual(["files/F-1 lid.gcode", "files/F-2 read me.txt", null]);
    expect(data.activity.length).toBeGreaterThan(3);
    expect(text).not.toMatch(/Secret agent|passwordHash/u);
    await vi.waitFor(() => expect(halfDone()).toEqual([]));
  });

  it("has nothing in it that lets somebody in, not even in leftover bytes", async () => {
    server = await openTestServer();
    const { store } = server.bench;
    const cookie = cookieFrom(await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } }));
    const key = server.access.tokens.create({ name: "Codex", client: "codex", scope: "write" });
    const ended = server.access.tokens.create({ name: "Old", client: "other", scope: "write" });
    const client = new Clients({ store }).register({ client_name: "Claude", redirect_uris: ["https://claude.ai/cb"] }, "203.0.113.5");
    const grants = new Grants(store, server.access.tokens);
    const verifier = randomBytes(32).toString("base64url");
    const newCode = () => grants.createCode({
      clientId: client.id, clientName: "Claude", kind: "claude", scope: "write", resource: "https://bench.example/mcp", redirectUri: "https://claude.ai/cb",
      codeChallenge: createHash("sha256").update(verifier).digest("base64url")
    });
    const [code, unused] = [newCode(), newCode()];
    const issued = grants.redeemCode({ code, clientId: client.id, verifier, redirectUri: undefined })!;
    // The answer to a repeated request is kept for a while, with the upload link in it.
    const upload = await server.send("POST", "/api/ops/add_file", { headers: { authorization: `Bearer ${key.secret}`, "idempotency-key": "once" }, body: { name: "later.stl" } });
    const link = /\/u\/([\w-]+)/u.exec(upload.body)![1]!;

    const secrets = new Set([PASSWORD, cookie.split(/[=.]/u)[1]!, key.secret, ended.secret, code, unused, issued.accessToken, issued.refreshToken, link, client.id, verifier, store.getSetting<{ passwordHash: string }>("access")!.passwordHash]);
    // Every value in the tables that say who may come in, except the ones that are no secret.
    const open = new Set(["name", "clientName", "kind", "client", "scope", "via", "resource", "audience", "redirectUri", "redirectUris", "tokenId", "createdAt", "lastUsedAt", "expiresAt", "usedAt"]);
    const tables = store.db.all<{ name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table' AND (name GLOB 'access_*' OR name GLOB 'oauth_*')").map(({ name }) => name);
    expect(tables.sort()).toEqual(["access_sessions", "access_tokens", "oauth_access", "oauth_clients", "oauth_codes", "oauth_grants", "oauth_refresh"]);
    for (const table of tables) {
      const rows = store.db.all(`SELECT * FROM ${table}`);
      expect(rows, table).not.toEqual([]);
      for (const row of rows) for (const [column, value] of Object.entries(row)) if (!open.has(column) && String(value).length > 8) secrets.add(String(value));
    }
    server.access.tokens.revoke(ended.token.id);

    const { rawPayload } = await server.send("GET", "/api/export", { cookie });
    const zip = unzipSync(rawPayload);
    expect(secrets.size).toBeGreaterThan(18);
    for (const bytes of [rawPayload, ...Object.values(zip)]) for (const secret of secrets) expect(Buffer.from(bytes).includes(secret), secret).toBe(false);

    const db = databaseIn(zip);
    const names = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'search_index_%'").all().map(({ name }) => name);
    // A new table shows up here or stays out of the backup. Decide which, in zip-backup.ts.
    expect(names.sort()).toEqual(["activity", "aliases", "checks", "counters", "files", "items", "needs", "notes", "orders", "projects", "runs", "search_index", "search_rows", "settings", "steps", "stock_events", "tasks", "versions"]);
    db.close();
  });

  it("clears up when the browser goes away in the middle", async () => {
    server = await openTestServer();
    await server.bench.addFile(randomBytes(30_000_000), { name: "big.stl" }, YOU);
    await server.app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = server.app.server.address() as AddressInfo;
    await new Promise<void>((resolve, reject) => {
      const request = get({ host: "127.0.0.1", port, path: "/api/export" }, (response) => {
        response.once("data", () => {
          expect(halfDone()).toHaveLength(1);
          response.destroy();
          resolve();
        });
      });
      request.on("error", reject);
    });
    await vi.waitFor(() => expect(halfDone()).toEqual([]), 5000);
    // And the next one works.
    expect((await server.send("GET", "/api/export", { headers: { host: `127.0.0.1:${port}` } })).statusCode).toBe(200);
  });

  it("points to the backup command when a zip cannot hold it", async () => {
    server = await openTestServer();
    const file = await server.bench.addFile(Buffer.from("x"), { name: "x.txt" }, YOU);
    server.bench.store.db.run("UPDATE files SET size = ? WHERE id = ?", [5 * 1024 ** 3, file.id]);
    const response = await server.send("GET", "/api/export");
    expect([response.statusCode, response.json().error.message]).toEqual([413, expect.stringContaining("benchledger backup")]);
    // Just below the limit there is no room for the records any more.
    server.bench.store.db.run("UPDATE files SET size = ? WHERE id = ?", [4 * 1024 ** 3 - 64 * 1024 ** 2 - 10, file.id]);
    expect((await server.send("GET", "/api/export")).statusCode).toBe(413);
    expect(halfDone()).toEqual([]);
  });
});
