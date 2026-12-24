/** Things that only show on a real connection: live updates, slow uploads and stopping. */
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { cookieFrom, openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";

let server: TestServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function listen(...args: Parameters<typeof openTestServer>): Promise<{ origin: string; test: TestServer }> {
  const test = await openTestServer(...args);
  server = test;
  await test.app.listen({ host: "127.0.0.1", port: 0 });
  return { origin: `http://127.0.0.1:${(test.app.server.address() as AddressInfo).port}`, test };
}

async function follow(origin: string, headers: Record<string, string> = {}): Promise<{ response: Response; next(match: string): Promise<string>; ended: Promise<void>; stop(): void }> {
  const controller = new AbortController();
  const response = await fetch(`${origin}/api/events`, { headers, signal: controller.signal });
  let text = "";
  let wake: () => void = () => {};
  let over = false;
  const ended = (async () => {
    try {
      for await (const chunk of response.body!) {
        text += Buffer.from(chunk).toString("utf8");
        wake();
      }
    } catch {
      // The server or the test closed the connection.
    }
    over = true;
    wake();
  })();
  return {
    response,
    ended,
    stop: () => controller.abort(),
    async next(match) {
      while (!text.includes(match)) {
        if (over) throw new Error(`The stream ended without "${match}"`);
        await new Promise<void>((resolve) => { wake = resolve; });
      }
      return text;
    }
  };
}

describe("live updates", () => {
  it("tell every open page what changed and who did it", async () => {
    const { origin, test } = await listen();
    const page = await follow(origin);
    expect(page.response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    await page.next("retry:");
    await test.send("POST", "/api/ops/save_project", { body: { name: "Lamp" }, headers: test.token() });
    const text = await page.next("save_project");
    const event = JSON.parse(/^data: (.+)$/mu.exec(text)![1]!);
    expect(event).toEqual({ activityId: "A-1", op: "save_project", projectId: "P-1", refs: expect.arrayContaining(["P-1"]), tables: expect.arrayContaining(["projects"]), actor: { kind: "agent", name: "Test agent" } });
    page.stop();
    await page.ended;
  });

  it("stop for somebody who has been signed out", async () => {
    const { origin, test } = await listen();
    const cookie = cookieFrom(await test.send("POST", "/api/access", { body: { mode: "password", password: "three quiet spools" } }));
    expect((await fetch(`${origin}/api/events`)).status).toBe(401);
    const page = await follow(origin, { cookie });
    await page.next("retry:");
    await test.send("DELETE", "/api/session", { cookie });
    await test.send("POST", "/api/ops/save_project", { body: { name: "Private lamp" }, headers: test.token() });
    await page.ended;
    await expect(page.next("Private")).rejects.toThrow(/ended/u);
  });

  it("give each key a few places, and close its oldest when it wants more", async () => {
    const { origin, test } = await listen();
    const mine = await follow(origin);
    const other = await follow(origin, test.token("read"));
    const key = test.token("read");
    const theirs = [];
    for (let n = 0; n < 8; n += 1) theirs.push(await follow(origin, key));
    await Promise.all([theirs[0]!.ended, theirs[1]!.ended]);
    await test.send("POST", "/api/ops/save_project", { body: { name: "Lamp" } });
    await Promise.all([mine, other, ...theirs.slice(2)].map((page) => page.next("save_project")));
    for (const page of [mine, other, ...theirs]) page.stop();
  });

  it("keep the newest pages when a person has very many open", async () => {
    const { origin } = await listen();
    const pages = [];
    for (let n = 0; n < 61; n += 1) pages.push(await follow(origin));
    await pages[0]!.ended;
    expect(pages.every((page) => page.response.status === 200)).toBe(true);
    for (const page of pages) page.stop();
  });

  it("are not kept open at the MCP address, where there is nothing to announce", async () => {
    const { origin, test } = await listen();
    const params = { notifications: { toolsListChanged: true, resourcesListChanged: true }, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" } } };
    const response = await fetch(`${origin}/mcp`, {
      method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "subscriptions/listen", params }), signal: AbortSignal.timeout(3000),
      headers: { ...test.token("read"), "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": "subscriptions/listen" }
    });
    expect(await response.text()).toContain(`"resultType":"complete"`);
  });

  it("do not keep the server from stopping", async () => {
    const { origin, test } = await listen();
    const pages = await Promise.all([follow(origin), follow(origin)]);
    const started = performance.now();
    await test.app.close();
    expect(performance.now() - started).toBeLessThan(1500);
    await Promise.all(pages.map((page) => page.ended));
  });
});

describe("a proxy that says nothing about itself", () => {
  it("is recognised by its old way of asking, as nginx does by default", async () => {
    const { test } = await listen();
    const ask = (version: string) => new Promise<string>((resolve, reject) => {
      const socket = connect((test.app.server.address() as AddressInfo).port, "127.0.0.1", () => socket.write(`GET /api/status HTTP/${version}\r\nHost: 127.0.0.1:8792\r\nConnection: close\r\n\r\n`));
      let answer = "";
      socket.on("data", (chunk) => { answer += chunk.toString("utf8"); });
      socket.on("error", reject);
      socket.on("close", () => resolve(answer));
    });
    expect(await ask("1.0")).toMatch(/^HTTP\/1\.1 403 [\s\S]+BENCHLEDGER_TRUST_PROXY=1/u);
    expect(await ask("1.1")).toMatch(/^HTTP\/1\.1 200 /u);
  });
});

describe("uploads over a real connection", () => {
  it("stream to disk and stop at the limit when no length was given", async () => {
    const { origin, test } = await listen({ maxUploadBytes: 3_000_000 });
    const send = (bytes: number) => new Promise<{ status: number; body: string }>((resolve, reject) => {
      const request = httpRequest(`${origin}/api/files?name=big.bin`, { method: "PUT", headers: { "x-benchledger": "1", "transfer-encoding": "chunked" } }, (response) => {
        let body = "";
        response.on("data", (chunk: Buffer) => { body += chunk.toString("utf8"); });
        response.on("end", () => resolve({ status: response.statusCode!, body }));
      });
      request.on("error", reject);
      for (let sent = 0; sent < bytes; sent += 500_000) request.write(Buffer.alloc(Math.min(500_000, bytes - sent), 1));
      request.end();
    });
    const stored = await send(2_900_000);
    expect(stored.status, stored.body).toBe(200);
    expect(JSON.parse(stored.body).result.size).toBe(2_900_000);
    expect((await send(3_500_000)).status).toBe(413);
    expect(test.bench.store.count("files")).toBe(1);
  });

  it("leave nothing behind when the connection drops", async () => {
    const { origin, test } = await listen();
    await new Promise<void>((resolve) => {
      const request = httpRequest(`${origin}/api/files?name=cut.bin`, { method: "PUT", headers: { "x-benchledger": "1", "content-length": "1000000" } });
      request.on("error", () => resolve());
      request.write(Buffer.alloc(200_000, 1), () => setTimeout(() => request.destroy(), 50));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(test.bench.store.count("files")).toBe(0);
    expect((await test.bench.files.usage()).files).toBe(0);
    expect((await fetch(`${origin}/health`)).status).toBe(200);
  });
});
