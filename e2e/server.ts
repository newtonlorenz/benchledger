/** A BenchLedger of its own for each test: the built command, a free port, a new data folder. */
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { test as base, expect } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";

const CLI = fileURLToPath(new URL("../apps/server/dist/cli.js", import.meta.url));

export interface Running {
  url: string;
  setupCode: string | null;
  dir: string;
  stop(): Promise<void>;
}

export async function start(...options: string[]): Promise<Running> {
  const dir = await mkdtemp(join(tmpdir(), "benchledger-e2e-"));
  const child = spawn(process.execPath, [CLI, "serve", "--port", "0", "--data", dir, ...options], { stdio: ["ignore", "pipe", "pipe"] });
  const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const stop = async (): Promise<void> => {
    child.kill("SIGTERM");
    await ended;
    await rm(dir, { recursive: true, force: true });
  };
  let said = "";
  let complaints = "";
  child.stderr.on("data", (chunk: Buffer) => { complaints += chunk.toString(); });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`BenchLedger did not start in time.\n${said}${complaints}`)), 40_000);
      child.stdout.on("data", (chunk: Buffer) => {
        said += chunk.toString();
        if (said.includes("Press Ctrl+C")) { clearTimeout(timer); resolve(); }
      });
      void ended.then(() => { clearTimeout(timer); reject(new Error(`BenchLedger stopped while starting.\n${said}${complaints}`)); });
    });
  } catch (error) {
    await stop();
    throw error;
  }
  return { url: /http:\/\/localhost:\d+/u.exec(said)![0], setupCode: /Setup code\s+(\S+)/u.exec(said)?.[1] ?? null, dir, stop };
}

/** One operation, sent the way the app sends it. For setting a scene and for checking what was saved. */
export async function op<Output = unknown>(request: APIRequestContext, url: string, name: string, input: Record<string, unknown> = {}): Promise<Output> {
  const answer = await request.post(`${url}/api/ops/${name}`, { data: input, headers: { "X-BenchLedger": "1" } });
  const body = (await answer.json()) as { ok: boolean; result: Output; error?: { message: string } };
  if (!body.ok) throw new Error(`${name}: ${body.error?.message}`);
  return body.result;
}

/** An assistant connected the way Claude or ChatGPT connects: over MCP, with an access key. */
export interface Assistant {
  call(tool: string, input?: Record<string, unknown>): Promise<string>;
  close(): Promise<void>;
}

export async function connect(url: string, token: string, name = "claude-code"): Promise<Assistant> {
  const client = new Client({ name, version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return {
    async call(tool, input = {}) {
      const answer = await client.callTool({ name: tool, arguments: input });
      const text = (answer.content as { type: string; text?: string }[]).map((part) => part.text ?? "").join("\n");
      if (answer.isError) throw new Error(`${tool}: ${text}`);
      return text;
    },
    close: () => client.close()
  };
}

/** Anything a person would call broken while a page is open. */
export interface Trouble {
  readonly found: string[];
}

interface Fixtures {
  /** The sample workshop, open and ready. */
  demo: Running;
  /** A new, empty workshop that has not been set up. */
  fresh: Running;
  trouble: Trouble;
}

/** The page goes first. An open one would complain that its server is gone, and that is the end of the test, not trouble. */
async function leave(page: Page, running: Running): Promise<void> {
  await page.goto("about:blank");
  await running.stop();
}

export const test = base.extend<Fixtures>({
  demo: async ({ page }, use) => {
    const running = await start("--demo");
    await use(running);
    await leave(page, running);
  },
  fresh: async ({ page }, use) => {
    const running = await start();
    await use(running);
    await leave(page, running);
  },
  trouble: [async ({ page }, use) => {
    const found: string[] = [];
    page.on("pageerror", (error) => found.push(`page error: ${error.message}`));
    // Drawing 3D without a graphics card makes the browser grumble about speed. That is the test machine, not the app.
    page.on("console", (message) => { if (["error", "warning"].includes(message.type()) && !message.text().includes("GL Driver Message")) found.push(`${message.type()}: ${message.text()}`); });
    await use({ found });
    expect(found, "the browser console stays quiet").toEqual([]);
  }, { auto: true }]
});

export { expect };
