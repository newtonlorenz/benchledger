import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { OP_NAMES } from "@benchledger/core";
import { cookieFrom, openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";

const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const server of open.splice(0)) await server.close();
});

async function start(...args: Parameters<typeof openTestServer>): Promise<TestServer> {
  const server = await openTestServer(...args);
  open.push(server);
  return server;
}

const INTERNET = { publicBaseUrl: "https://bench.example", publicIsOnInternet: true };
const save = { name: "Lamp" };

describe("which addresses it answers to", () => {
  it("refuses a name that is not its own, before anything else", async () => {
    const server = await start();
    for (const [method, url] of [["GET", "/"], ["GET", "/health"], ["GET", "/api/status"], ["POST", "/api/ops/save_project"], ["GET", "/nowhere"], ["PUT", "/u/ticket"]] as const) {
      const response = await server.send(method, url, { headers: { host: "attacker.example:8792" } });
      expect(response.statusCode, url).toBe(421);
      expect(response.json().error.message).toContain("BENCHLEDGER_ALLOWED_HOSTS");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    for (const host of ["127.0.0.1:9999", "[::1]:8792", "LOCALHOST"]) expect((await server.send("GET", "/health", { headers: { host } })).statusCode, host).toBe(200);
  });

  it("ignores what a proxy header says the host is", async () => {
    const server = await start({ trustProxy: 1, allowedHosts: ["proxy.lan"] });
    expect((await server.send("GET", "/health", { headers: { host: "attacker.example", "x-forwarded-host": "localhost" } })).statusCode).toBe(421);
    expect((await server.send("GET", "/health", { headers: { host: "proxy.lan", "x-forwarded-host": "attacker.example" } })).statusCode).toBe(200);
  });

  it("lets phones on the network in by address once it listens there", async () => {
    const server = await start({ host: "0.0.0.0" });
    expect((await server.send("GET", "/api/status", { headers: { host: "192.168.1.20:8792" } })).statusCode).toBe(200);
    expect((await server.send("GET", "/api/status", { headers: { host: "203.0.113.9" } })).statusCode).toBe(421);
  });
});

describe("a proxy nobody told it about", () => {
  const through: Record<string, string>[] = [{ "x-forwarded-for": "203.0.113.9" }, { "x-forwarded-host": "bench.example" }, { forwarded: "for=203.0.113.9" }, { via: "1.1 proxy" }, { "x-real-ip": "203.0.113.9" }];

  it("gets nothing from a workshop that has no password because it is only local", async () => {
    const server = await start();
    for (const headers of through) {
      for (const [method, url] of [["GET", "/"], ["GET", "/api/status"], ["POST", "/api/tokens"], ["GET", "/api/export"], ["POST", "/mcp"]] as const) {
        const response = await server.send(method, url, { headers });
        expect(response.statusCode, `${url} ${JSON.stringify(headers)}`).toBe(403);
        expect(response.json().error.message).toMatch(/BENCHLEDGER_PUBLIC_BASE_URL.+BENCHLEDGER_TRUST_PROXY=1/u);
      }
    }
    // What this workshop was protected with before does not matter, only that it is open now.
    await server.send("POST", "/api/access", { body: { mode: "open" } });
    expect((await server.send("GET", "/api/status", { headers: through[0]! })).statusCode).toBe(403);
  });

  it("is noticed by the owner when it hides the address, because the app stops working", async () => {
    const server = await start();
    const response = await server.send("POST", "/api/ops/workshop_overview", { headers: { host: "127.0.0.1:8792", origin: "https://bench.example", "sec-fetch-site": "same-origin" } });
    expect([response.statusCode, response.json().error.message]).toEqual([403, expect.stringMatching(/BENCHLEDGER_PUBLIC_BASE_URL.+BENCHLEDGER_TRUST_PROXY=1/u)]);
  });

  it("does not matter once there is a password or an address", async () => {
    const server = await start();
    await server.send("POST", "/api/access", { body: { mode: "password", password: "three quiet spools" } });
    const known = await start({ ...INTERNET, trustProxy: 1 });
    const onNetwork = await start({ host: "0.0.0.0" });
    for (const each of [server, known, onNetwork]) expect((await each.send("GET", "/api/status", { headers: through[0]! })).statusCode).toBe(200);
  });
});

describe("requests started by other websites", () => {
  it("cannot change anything", async () => {
    const server = await start();
    const cases: Record<string, string>[] = [
      { origin: "http://attacker.example" }, { origin: "null" }, { origin: "http://localhost:3000" }, { origin: "https://localhost.attacker.example" }, { origin: "nonsense" }, { origin: "ftp://localhost:8792" },
      { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }, { origin: "null", "sec-fetch-site": "cross-site" }, { origin: "http://localhost:8792", "sec-fetch-site": "cross-site" }
    ];
    for (const headers of cases) {
      for (const [method, url, body] of [["POST", "/api/ops/save_project", save], ["POST", "/api/session", { password: "x" }], ["POST", "/api/tokens", { name: "x" }], ["DELETE", "/api/session", undefined], ["PUT", "/api/files?name=a.txt", "x"]] as const) {
        const response = await server.send(method, url, { headers, body });
        expect(response.statusCode, `${url} ${JSON.stringify(headers)}`).toBe(403);
        expect(response.json().error.message).toMatch(/another website/u);
      }
    }
    expect(server.bench.store.count("projects")).toBe(0);
  });

  it("cannot read anything either, unless the person followed a link", async () => {
    const server = await start();
    expect((await server.send("GET", "/api/tokens", { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" } })).statusCode).toBe(403);
    expect((await server.send("GET", "/api/events", { headers: { origin: "http://attacker.example" } })).statusCode).toBe(403);
    expect((await server.send("GET", "/api/tokens", { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" } })).statusCode).toBe(200);
  });

  it("does not get in the way of its own pages", async () => {
    const server = await start({ ...INTERNET, publicIsOnInternet: false });
    await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "open" } });
    for (const headers of [{ origin: "http://localhost:8792" }, { origin: "http://localhost:8792", "sec-fetch-site": "same-origin" }, { origin: "null", "sec-fetch-site": "same-origin" }, { origin: "https://bench.example" }, { origin: "https://bench.example", "sec-fetch-site": "same-origin" }, { "sec-fetch-site": "none" }, {}] as Record<string, string>[]) {
      expect((await server.send("POST", "/api/ops/workshop_overview", { headers })).statusCode, JSON.stringify(headers)).toBe(200);
    }
  });

  it("needs a header no plain form can send", async () => {
    const server = await start();
    const response = await server.app.inject({ method: "POST", url: "/api/ops/save_project", headers: { host: "localhost" }, payload: save });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.message).toContain("X-BenchLedger: 1");
    expect((await server.app.inject({ method: "POST", url: "/api/ops/save_project", headers: { host: "localhost", ...server.token() }, payload: save })).statusCode).toBe(200);
    expect((await server.send("POST", "/api/ops/save_project", { headers: { "content-type": "application/x-www-form-urlencoded" }, body: "name=x" })).statusCode).toBe(415);
    expect((await server.send("POST", "/api/ops/save_project", { headers: { "content-type": "text/plain" }, body: JSON.stringify(save) })).statusCode).toBe(415);
  });
});

describe("size limits", () => {
  it("apply before anyone is asked to sign in", async () => {
    const server = await start({ ...INTERNET, maxUploadBytes: 10_000_000 });
    const claim = (method: "POST" | "PUT", url: string, bytes: number) => server.send(method, url, { headers: { "content-length": String(bytes), "content-type": "application/octet-stream" }, body: "x" });
    expect((await claim("POST", "/api/session", 64 * 1024)).statusCode).toBe(413);
    expect((await claim("POST", "/api/setup", 64 * 1024)).statusCode).toBe(413);
    expect((await claim("POST", "/api/ops/save_project", 9 * 1024 * 1024)).statusCode).toBe(413);
    expect((await claim("PUT", "/api/files?name=a", 10_000_001)).statusCode).toBe(413);
    expect((await claim("PUT", "/u/ticket", 10_000_001)).statusCode).toBe(413);
    expect((await claim("PUT", "/api/files?name=a", 9_000_000)).statusCode).toBe(401);
  });

  it("apply to bodies that do not say how long they are", async () => {
    const server = await start();
    const response = await server.send("POST", "/api/session", { body: { password: "x".repeat(64 * 1024) } });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ ok: false, error: { code: "too_large" } });
  });
});

describe("operations", () => {
  it("run with a session or a token and say who did it", async () => {
    const server = await start();
    const created = await server.send("POST", "/api/ops/save_project", { body: save });
    expect(created.json()).toMatchObject({ ok: true, result: { created: true, project: { name: "Lamp" } } });
    await server.send("POST", "/api/ops/save_project", { body: { project: "Lamp", goal: "Warm light" }, headers: server.token() });
    const activity = (await server.send("POST", "/api/ops/list_activity", { body: {} })).json().result.activity as { actor: unknown }[];
    expect(activity.map((entry) => entry.actor)).toEqual([{ kind: "agent", name: "Test agent" }, { kind: "person", name: "You" }]);
  });

  it("carry the name set in the browser, also on files", async () => {
    const server = await start();
    const headers = { "x-benchledger-name": "Zo%C3%AB" };
    await server.send("POST", "/api/ops/save_project", { body: save, headers });
    const file = await server.send("PUT", "/api/files?name=a.txt", { body: "a", headers: { ...headers, "content-type": "application/octet-stream" } });
    expect(file.json().result.author).toEqual({ kind: "person", name: "Zoë" });
    await server.send("POST", "/api/ops/save_project", { body: { project: "Lamp", goal: "Warm light" }, headers: { ...headers, ...server.token() } });
    const activity = (await server.send("POST", "/api/ops/list_activity", { body: {} })).json().result.activity as { actor: { name: string } }[];
    expect(activity.map((entry) => entry.actor.name)).toEqual(["Test agent", "Zoë", "Zoë"]);
  });

  it("let a reader read and nothing else", async () => {
    const server = await start();
    const headers = server.token("read");
    expect((await server.send("POST", "/api/ops/workshop_overview", { headers })).statusCode).toBe(200);
    for (const op of ["save_project", "remove", "undo", "add_file"]) {
      const response = await server.send("POST", `/api/ops/${op}`, { headers, body: { name: "x", id: "P-1" } });
      expect(response.statusCode, op).toBe(403);
      expect(response.json().error.message).toMatch(/can only read/u);
    }
    expect((await server.send("PUT", "/api/files?name=a.txt", { headers, body: "x" })).statusCode).toBe(403);
  });

  it("keep tokens made for the MCP address away from the rest", async () => {
    const server = await start(INTERNET);
    const { secret } = server.access.tokens.create({ name: "Claude", client: "claude", scope: "write", via: "oauth", audience: "https://bench.example/mcp" });
    expect((await server.send("POST", "/api/ops/workshop_overview", { headers: { authorization: `Bearer ${secret}` } })).statusCode).toBe(403);
  });

  it("do a repeated request only once", async () => {
    const server = await start();
    const send = (body: unknown, key = "same-key") => server.send("POST", "/api/ops/save_stock", { body, headers: { "idempotency-key": key } });
    const once = { items: [{ name: "M3 insert", add: 10 }] };
    const first = await send(once);
    expect((await send(once)).json()).toEqual(first.json());
    expect(server.bench.store.list("items")[0]?.quantity).toBe(10);
    expect((await send({ items: [{ name: "M3 insert", add: 5 }] })).statusCode).toBe(409);
    expect((await send(once, "has a space")).statusCode).toBe(400);
  });

  it("answer mistakes with something useful", async () => {
    const server = await start();
    expect((await server.send("POST", "/api/ops/make_tea", { body: {} })).json()).toMatchObject({ ok: false, error: { code: "not_found" } });
    const invalid = await server.send("POST", "/api/ops/search", { body: { query: 5 } });
    expect([invalid.statusCode, invalid.json().error.code]).toEqual([400, "invalid"]);
    const missing = await server.send("POST", "/api/ops/get_project", { body: { project: "Nothing" } });
    expect([missing.statusCode, missing.json().error.code]).toEqual([404, "not_found"]);
    const broken = await server.send("POST", "/api/ops/search", { headers: { "content-type": "application/json" }, body: `{"query": "<script>` });
    expect([broken.statusCode, broken.json().error.code]).toEqual([400, "invalid"]);
    expect(broken.body).not.toContain("<script>");
    expect((await server.send("POST", "/api/ops/__proto__", { body: {} })).statusCode).toBe(404);
  });

  it("are described by an OpenAPI document", async () => {
    const document = (await (await start(INTERNET)).send("GET", "/api/openapi.json")).json();
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths)).toEqual(OP_NAMES.map((name) => `/api/ops/${name}`));
    expect(document.paths["/api/ops/search"].post.requestBody.content["application/json"].schema).toMatchObject({ type: "object", required: ["query"] });
    expect(document.paths["/api/ops/search"].post.parameters).toBeUndefined();
    expect(document.paths["/api/ops/save_stock"].post.parameters).toHaveLength(1);
  });
});

describe("faults on our side", () => {
  it("show a reference number and keep the details in the log", async () => {
    const server = await start();
    server.bench.run = async () => { throw new Error("secret detail in /private/place"); };
    const response = await server.send("POST", "/api/ops/workshop_overview", { headers: { "x-correlation-id": "chosen-by-caller" } });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret detail");
    const { correlationId } = response.json().error.details;
    expect(response.headers["x-correlation-id"]).toBe(correlationId);
    expect(correlationId).not.toBe("chosen-by-caller");
    expect(server.problems).toEqual([{ correlationId, error: expect.objectContaining({ message: "secret detail in /private/place" }) }]);
  });
});

describe("public pages", () => {
  it("say little to strangers", async () => {
    const server = await start({ ...INTERNET, host: "0.0.0.0" });
    expect((await server.send("GET", "/health")).json()).toEqual({ ok: true, app: "BenchLedger" });
    const status = (await server.send("GET", "/api/status")).json();
    expect(status).toEqual({
      name: "BenchLedger", version: server.config.version, demo: false, access: { mode: "setup", signedIn: false, needsSetupCode: true },
      passwordRequired: true, minPasswordLength: 10, publicUrl: "https://bench.example"
    });
  });

  it("carry protective headers", async () => {
    const server = await start();
    for (const url of ["/", "/health", "/api/status", "/api/nothing", "/nothing.js"]) {
      const { headers } = await server.send("GET", url);
      expect(headers, url).toMatchObject({ "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "cross-origin-resource-policy": "same-origin" });
      expect(headers["access-control-allow-origin"]).toBeUndefined();
    }
    const page = String((await server.send("GET", "/")).headers["content-security-policy"]);
    for (const rule of ["script-src 'self';", "style-src 'self';", "object-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "worker-src 'self' blob:"]) expect(page).toContain(rule);
    expect(page).not.toMatch(/unsafe|\*/u);
    expect((await server.send("GET", "/api/status")).headers["content-security-policy"]).toMatch(/^default-src 'none'.*sandbox$/u);
  });

  it("refuse a route that forgets to say who may use it", async () => {
    const server = await start();
    expect(() => server.app.get("/api/forgotten", async () => "x")).toThrow("Route /api/forgotten does not say who may call it");
  });
});

describe("the web app", () => {
  let folder: string;
  async function withWeb(): Promise<TestServer> {
    folder = mkdtempSync(join(tmpdir(), "benchledger-web-"));
    mkdirSync(join(folder, "assets"));
    writeFileSync(join(folder, "index.html"), "<!doctype html><title>Fixture</title>");
    writeFileSync(join(folder, "assets", "app-1a2b3c.js"), "console.log('fixture')");
    writeFileSync(join(folder, "icon.svg"), "<svg/>");
    writeFileSync(join(folder, ".hidden"), "hidden");
    const web = folder;
    open.push({ close: async () => rmSync(web, { recursive: true, force: true }) });
    return start({ webDir: folder });
  }

  it("is served for every address inside it", async () => {
    const server = await withWeb();
    for (const url of ["/", "/projects", "/go/I-12", "/projects/lamp?tab=parts", "/connect", "/connect?app=codex"]) {
      const response = await server.send("GET", url);
      expect([response.statusCode, response.body], url).toEqual([200, expect.stringContaining("Fixture")]);
      expect(response.headers["cache-control"]).toBe("no-cache");
      expect(response.headers["content-type"]).toBe("text/html; charset=utf-8");
    }
  });

  it("keeps built files forever and everything else fresh", async () => {
    const server = await withWeb();
    const script = await server.send("GET", "/assets/app-1a2b3c.js");
    expect(script.body).toContain("fixture");
    expect(script.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(script.headers["content-type"]).toMatch(/javascript/u);
    expect((await server.send("GET", "/icon.svg")).headers["cache-control"]).toBe("no-cache");
  });

  it("does not hand out anything else", async () => {
    const server = await withWeb();
    for (const url of ["/assets/missing.js", "/missing.css", "/assets", "/assets/", "/.hidden", "/%2e%2e/package.json", "/..%2f..%2fetc/passwd", "/assets/%00", "/api/nothing", "/connect/nothing", "/.well-known/nothing"]) {
      const response = await server.send("GET", url);
      expect(response.statusCode, url).toBeGreaterThanOrEqual(400);
      expect(response.body, url).not.toMatch(/Fixture|hidden/u);
    }
    expect((await server.send("POST", "/projects")).statusCode).toBe(404);
  });

  it("explains itself when it has not been built", async () => {
    const server = await start({ webDir: null });
    const response = await server.send("GET", "/projects");
    expect(response.statusCode).toBe(503);
    expect(response.body).toContain("npm run build");
  });
});

describe("the session cookie", () => {
  it("is private to the server, and Secure only where the address is https", async () => {
    const server = await start(INTERNET);
    const code = server.access.setupCode;
    const choose = (host: string) => server.send("POST", "/api/setup", { body: { code, mode: "password", password: "three quiet spools" }, headers: { host } });
    const cookie = String((await choose("bench.example")).headers["set-cookie"]);
    expect(cookie).toMatch(/^benchledger_[0-9a-f]{8}=[^;]+; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/u);
    const local = await server.send("POST", "/api/session", { body: { password: "three quiet spools" } });
    expect(String(local.headers["set-cookie"])).not.toContain("Secure");
    expect((await server.send("GET", "/api/tokens", { cookie: cookieFrom(local) })).statusCode).toBe(200);
  });

  it("follows BENCHLEDGER_SECURE_COOKIES when it is set", async () => {
    const server = await start({ ...INTERNET, secureCookies: true });
    const response = await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "password", password: "three quiet spools" } });
    expect(String(response.headers["set-cookie"])).toContain("; Secure");
  });
});
