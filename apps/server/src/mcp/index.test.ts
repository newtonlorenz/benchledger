import { setTimeout } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { ClientOptions } from "@modelcontextprotocol/client";
import { unzipSync } from "fflate";
import { createServer } from "../http/server.js";
import { INSTRUCTIONS } from "./instructions.js";
import { listen } from "./testing/http.js";
import type { ListeningServer } from "./testing/http.js";

let server: ListeningServer;
beforeEach(async () => {
  server = await listen();
});
afterEach(async () => {
  await server.close();
  expect(server.problems).toEqual([]);
});

async function connect(options: ClientOptions = {}, secret = server.secret()): Promise<Client> {
  const client = new Client({ name: "test", version: "1" }, options);
  await client.connect(new StreamableHTTPClientTransport(new URL(`${server.origin}/mcp`), { requestInit: { headers: { authorization: `Bearer ${secret}` } } }));
  return client;
}

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>): string => {
  const [first] = result.content;
  return first?.type === "text" ? first.text : "";
};

const post = (body: unknown, headers: Record<string, string> = {}): Promise<Response> => fetch(`${server.origin}/mcp`, {
  method: "POST",
  headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body)
});

describe.each([
  ["an app that asks which version to use", { versionNegotiation: { mode: "auto" } }],
  ["an app that only speaks the newest version", { versionNegotiation: { mode: { pin: "2026-07-28" } } }],
  ["an older app", {}]
] satisfies [string, ClientOptions][])("%s", (_name, options) => {
  it("connects, reads the instructions, lists the tools and uses them", async () => {
    const client = await connect(options);
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    expect(client.getServerVersion()).toMatchObject({ name: "benchledger", title: "BenchLedger" });
    expect((await client.listTools()).tools).toHaveLength(18);

    const saved = await client.callTool({ name: "save_project", arguments: { name: "Birdhouse", goal: "A dry home for wrens" } });
    expect(textOf(saved)).toContain("Created P-1 Birdhouse");
    expect(textOf(saved)).toContain(`${server.origin}/go/P-1`);
    expect(textOf(await client.callTool({ name: "get_project", arguments: { project: "birdhouse" } }))).toContain("A dry home for wrens");

    const wrong = await client.callTool({ name: "get_project", arguments: { project: "Boat" } });
    expect(wrong.isError).toBe(true);
    await expect(client.callTool({ name: "save_settings", arguments: {} })).rejects.toThrow("There is no tool called save_settings.");
    await client.close();
  });

  it("sees only the reading tools with a reading token", async () => {
    const client = await connect(options, server.secret("read"));
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("get_project");
    expect(names).not.toContain("save_project");
    const refused = await client.callTool({ name: "save_project", arguments: { name: "Birdhouse" } });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toContain("can only read");
    expect((await server.bench.run("workshop_overview", {}, { actor: { kind: "person", name: "You" }, links: { page: String, download: String, upload: String } })).counts.projects).toBe(0);
    await client.close();
  });

  it("does not notice when the server starts again", async () => {
    const client = await connect(options);
    await client.callTool({ name: "workshop_overview", arguments: {} });
    const port = Number(new URL(server.origin).port);
    const { access, bench } = server;
    await server.app.close();
    // The same workshop behind a new server, as after an update.
    const next = await createServer({ bench, config: server.config, access, secret: "x".repeat(40) });
    await next.listen({ port, host: "127.0.0.1" });
    // Gives the app's connection pool a moment to see that the old connection is gone.
    await setTimeout(50);
    expect(textOf(await client.callTool({ name: "workshop_overview", arguments: {} }))).toContain("#");
    await client.close();
    await next.close();
  });
});

describe("a connection written by hand, the way version 1 did it", () => {
  it("answers initialize, takes the notification and keeps no session", async () => {
    const authorization = `Bearer ${server.secret()}`;
    const hello = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "1" } } }, { authorization });
    expect(hello.status).toBe(200);
    expect(hello.headers.get("mcp-session-id")).toBeNull();
    expect(await messageIn(hello)).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "benchledger" } } });

    const ready = await post({ jsonrpc: "2.0", method: "notifications/initialized" }, { authorization, "mcp-protocol-version": "2025-06-18" });
    expect(ready.status).toBe(202);

    const called = await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "find_stock", arguments: { queries: "tape" } } }, { authorization, "mcp-protocol-version": "2025-06-18" });
    expect(await messageIn(called)).toMatchObject({ id: 2, result: { content: [{ type: "text" }] } });
  });

  it("does a change once when the app repeats it with the same key", async () => {
    const headers = { authorization: `Bearer ${server.secret()}`, "idempotency-key": "k-1", "mcp-protocol-version": "2025-06-18" };
    const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "save_project", arguments: { name: "Kite" } } };
    const texts = [await messageIn(await post(message, headers)), await messageIn(await post(message, headers))].map((answer) => JSON.stringify(answer));
    expect(texts[0]).toContain("P-1");
    expect(texts[1]).toBe(texts[0]);
  });

  it("explains a body that is not JSON", async () => {
    const response = await post("{nope", { authorization: `Bearer ${server.secret()}` });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32700 } });
  });

  it("refuses a body that is far too large", async () => {
    const response = await post(JSON.stringify({ filler: "x".repeat(9 * 1024 * 1024) }), { authorization: `Bearer ${server.secret()}` }).catch(() => null);
    // The server may hang up while the rest is still on its way.
    if (response) expect(response.status).toBe(413);
  });
});

describe("who gets in", () => {
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };

  it("wants a token and says where to make one", async () => {
    const response = await post(list);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await response.json()).toMatchObject({ error: { message: expect.stringContaining("Connect page") } });
  });

  it("refuses a wrong, removed or expired token", async () => {
    const wrong = await post(list, { authorization: "Bearer bl_nope" });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("www-authenticate")).toBe('Bearer error="invalid_token"');
    const { secret, token } = server.access.tokens.create({ name: "Old", client: "test", scope: "write" });
    expect((await post(list, { authorization: `Bearer ${secret}` })).status).toBe(200);
    server.access.tokens.revoke(token.id);
    expect((await post(list, { authorization: `Bearer ${secret}` })).status).toBe(401);
  });

  it("never takes a session cookie instead of a token", async () => {
    const headers = { "content-type": "application/json", "x-benchledger": "1" };
    const signedIn = await fetch(`${server.origin}/api/access`, { method: "POST", headers, body: JSON.stringify({ mode: "password", password: "three quiet spools" }) });
    const cookie = signedIn.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    expect((await fetch(`${server.origin}/api/ops/workshop_overview`, { method: "POST", headers: { ...headers, cookie }, body: "{}" })).status).toBe(200);
    expect((await post(list, { cookie })).status).toBe(401);
  });

  it("refuses calls from pages on other websites, even with a token", async () => {
    const authorization = `Bearer ${server.secret()}`;
    expect((await post(list, { authorization, origin: "https://evil.example" })).status).toBe(403);
    expect((await post(list, { authorization, origin: "null" })).status).toBe(403);
    expect((await post(list, { authorization, origin: server.origin })).status).toBe(200);
  });

  it("has no session to resume or end", async () => {
    for (const method of ["GET", "DELETE"]) {
      const response = await fetch(`${server.origin}/mcp`, { method, headers: { authorization: `Bearer ${server.secret()}` } });
      expect(response.status, method).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
    }
  });
});

describe("downloads", () => {
  it("offers the bridge as a script", async () => {
    const response = await fetch(`${server.origin}/connect/bridge.mjs`);
    expect(response.headers.get("content-type")).toContain("text/javascript");
    expect(response.headers.get("content-disposition")).toContain("bridge.mjs");
    expect(await response.text()).toMatch(/^#!\/usr\/bin\/env node\n/u);
  });

  it("offers an extension that already knows this address", async () => {
    const response = await fetch(`${server.origin}/connect/benchledger.mcpb`);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"])) as { user_config: { url: { default: string } } };
    expect(manifest.user_config.url.default).toBe(server.origin);
  });

  it("offers the skill", async () => {
    const response = await fetch(`${server.origin}/connect/skill.zip`);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(Object.keys(unzipSync(new Uint8Array(await response.arrayBuffer())))).toContain("benchledger/SKILL.md");
  });
});

/** The one message in a response, sent plainly or as a stream. */
async function messageIn(response: Response): Promise<unknown> {
  const text = await response.text();
  return JSON.parse(response.headers.get("content-type")?.includes("event-stream") ? text.split("\n").find((line) => line.startsWith("data:"))!.slice(5) : text) as unknown;
}
