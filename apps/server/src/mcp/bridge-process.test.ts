/** The downloaded bridge as an app would run it: a separate process, talking to the real server. */
import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import type { ClientOptions } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { createServer } from "../http/server.js";
import { listen } from "./testing/http.js";
import type { ListeningServer } from "./testing/http.js";

let folder: string;
let script: string;
let server: ListeningServer;
const cleanups: (() => unknown)[] = [];

beforeEach(async () => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), "benchledger-bridge-")));
  server = await listen({ maxUploadBytes: 5_000_000 });
  script = join(folder, "bridge.mjs");
  writeFileSync(script, await (await fetch(`${server.origin}/connect/bridge.mjs`)).text());
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  await server.close();
  rmSync(folder, { recursive: true });
  expect(server.problems).toEqual([]);
});

const settings = (token = server.secret()): Record<string, string> => ({ BENCHLEDGER_URL: server.origin, BENCHLEDGER_TOKEN: token, PATH: process.env.PATH ?? "" });

async function connect(options: ClientOptions = {}, args = ["--folders", folder]): Promise<Client> {
  const env = settings();
  const client = new Client({ name: "test", version: "1" }, options);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [script, ...args], env }));
  cleanups.push(() => client.close());
  return client;
}

const textOf = (result: Awaited<ReturnType<Client["callTool"]>>): string => {
  const [first] = result.content;
  return first?.type === "text" ? first.text : "";
};

function start(env: Record<string, string>, args: string[] = []): { child: ChildProcessWithoutNullStreams; lines: string[]; errors: () => string; exit: Promise<number | null> } {
  const child = spawn(process.execPath, [script, ...args], { env });
  const lines: string[] = [];
  let errors = "";
  createInterface({ input: child.stdout }).on("line", (line) => lines.push(line));
  child.stderr.on("data", (chunk) => { errors += String(chunk); });
  cleanups.push(() => child.kill());
  return { child, lines, errors: () => errors, exit: new Promise((done) => child.on("close", done)) };
}

describe.each([
  ["a new app", { versionNegotiation: { mode: "auto" } }],
  ["an older app", {}]
] satisfies [string, ClientOptions][])("%s through the bridge", (_name, options) => {
  it("lists the tools and uses them", async () => {
    const client = await connect(options);
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(18);
    expect(tools.find((tool) => tool.name === "add_file")!.inputSchema.properties).toHaveProperty("path");
    expect(textOf(await client.callTool({ name: "save_project", arguments: { name: "Kite" } }))).toContain("Created P-1 Kite");
  });

  it("uploads a local file and says what is in it", async () => {
    const bytes = randomBytes(3_000_000);
    writeFileSync(join(folder, "lid of the box.bin"), bytes);
    const client = await connect(options);
    await client.callTool({ name: "save_project", arguments: { name: "Box" } });
    const result = await client.callTool({ name: "add_file", arguments: { path: join(folder, "lid of the box.bin"), project: "Box", note: "First try" } });
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain("Stored lid of the box.bin as F-1.");
    expect(textOf(result)).toContain("P-1");
    const file = server.bench.store.get("files", "F-1")!;
    expect(file).toMatchObject({ size: 3_000_000, note: "First try", author: { kind: "agent", name: "Test agent" } });
    const stored = await fetch(textOf(result).match(/http\S+\/d\/\S+/u)![0]);
    expect(Buffer.from(await stored.arrayBuffer()).equals(bytes)).toBe(true);
  });
});

it("refuses files that are too large, secret or missing, and nothing leaves the computer", async () => {
  mkdirSync(join(folder, ".ssh"));
  writeFileSync(join(folder, ".ssh", "id_ed25519"), "secret");
  writeFileSync(join(folder, ".env"), "TOKEN=secret");
  writeFileSync(join(folder, "huge.bin"), new Uint8Array(5_000_001));
  const client = await connect();
  const send = async (name: string) => {
    const result = await client.callTool({ name: "add_file", arguments: { path: join(folder, name) } });
    expect(result.isError, name).toBe(true);
    return textOf(result);
  };
  expect(await send(".ssh/id_ed25519")).toContain("keys or passwords");
  expect(await send(".env")).toContain("hidden file");
  expect(await send("huge.bin")).toContain("The most this BenchLedger takes is 5 MB");
  expect(await send("nothing.stl")).toContain("There is no file at");
  expect(server.bench.store.list("files", {})).toEqual([]);
});

it("takes files only from the folders it was given, and from none when it was given none", async () => {
  mkdirSync(join(folder, "lamps"));
  writeFileSync(join(folder, "lamps", "lid.stl"), "solid lid");
  writeFileSync(join(folder, "taxes.txt"), "private");
  const send = async (client: Client, path: string) => textOf(await client.callTool({ name: "add_file", arguments: { path } }));
  const some = await connect({}, ["--folders", join(folder, "lamps")]);
  expect(await send(some, join(folder, "taxes.txt"))).toContain("may take files from");
  expect(await send(some, join(folder, "lamps", "lid.stl"))).toContain("Stored lid.stl as F-1.");

  const none = await connect({}, ["--folders", "${user_config.folders}"]);
  expect((await none.listTools()).tools.find((tool) => tool.name === "add_file")!.inputSchema.properties).not.toHaveProperty("path");
  expect(await send(none, join(folder, "lamps", "lid.stl"))).toContain("nobody has chosen a folder");
  expect(server.bench.store.list("files", {})).toHaveLength(1);
});

it("carries on after the server was away", async () => {
  const client = await connect();
  await client.callTool({ name: "save_project", arguments: { name: "Kite" } });
  const port = Number(new URL(server.origin).port);
  await server.app.close();
  const waiting = client.callTool({ name: "get_project", arguments: { project: "Kite" } });
  await pause(400);
  const next = await createServer({ bench: server.bench, config: server.config, access: server.access, secret: "x".repeat(40) });
  await next.listen({ port, host: "127.0.0.1" });
  cleanups.push(() => next.close());
  expect(textOf(await waiting)).toContain("# Kite (P-1)");
});

it("tells the assistant when the token does not work", async () => {
  const { child, lines, exit } = start(settings("bl_wrong"));
  child.stdin.end(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "workshop_overview", arguments: {} } })}\n`);
  expect(await exit).toBe(0);
  expect(JSON.parse(lines[0]!)).toMatchObject({ id: 1, result: { isError: true, content: [{ text: expect.stringContaining("make a new one on the Connect page") }] } });
});

it("writes nothing but protocol messages to standard output, and stops when the app does", async () => {
  const { child, lines, errors, exit } = start({ PATH: process.env.PATH ?? "" }, ["--url", server.origin, `--token=${server.secret()}`]);
  child.stdin.write("not json\n");
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "1" } } })}\n`);
  child.stdin.end(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  expect(await exit).toBe(0);
  expect(lines).toHaveLength(2);
  for (const line of lines) expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
  expect(errors()).toBe("");
});

it("explains missing settings on standard error", async () => {
  const { lines, errors, exit } = start({ PATH: process.env.PATH ?? "" });
  expect(await exit).toBe(2);
  expect(lines).toEqual([]);
  expect(errors()).toContain("Set BENCHLEDGER_URL");
});
