import { afterEach, describe, expect, it } from "vitest";
import { cookieFrom, openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";

const PASSWORD = "three quiet spools";
let server: TestServer;
afterEach(() => server.close());

async function withPassword(...args: Parameters<typeof openTestServer>): Promise<string> {
  server = await openTestServer(...args);
  return cookieFrom(await server.send("POST", "/api/access", { body: { mode: "password", password: PASSWORD } }));
}
const signIn = (password: string, ip = "127.0.0.1", headers: Record<string, string> = {}) => server.send("POST", "/api/session", { body: { password }, ip, headers });

describe("a workshop on this computer", () => {
  it("needs no sign-in", async () => {
    server = await openTestServer();
    expect((await server.send("GET", "/api/status")).json()).toMatchObject({ access: { mode: "open", signedIn: true, needsSetupCode: false }, lanUrls: [], network: { open: false, here: true }, openUp: null, maxUploadBytes: server.config.maxUploadBytes });
    expect((await server.send("POST", "/api/ops/workshop_overview")).statusCode).toBe(200);
    expect((await signIn(PASSWORD)).statusCode).toBe(409);
  });
});

describe("a workshop on the network", () => {
  it("shows nothing until its owner has set it up with the code from the log", async () => {
    server = await openTestServer({ host: "0.0.0.0" });
    const refused = await server.send("POST", "/api/ops/workshop_overview");
    expect((await server.send("GET", "/api/status")).json()).not.toHaveProperty("network");
    expect(refused.statusCode).toBe(401);
    expect(refused.json().error.message).toMatch(/not been set up/u);
    expect((await server.send("POST", "/api/access", { body: { mode: "open" } })).statusCode).toBe(401);
    expect((await signIn(PASSWORD)).statusCode).toBe(409);

    const setUp = (code: unknown) => server.send("POST", "/api/setup", { body: { code, mode: "open" } });
    expect((await setUp("AAAA-AAAA")).statusCode).toBe(401);
    expect((await setUp(5)).statusCode).toBe(400);
    const done = await setUp(server.access.setupCode);
    expect(done.json()).toMatchObject({ ok: true, result: { access: { mode: "open", signedIn: true, needsSetupCode: false } } });
    expect((await server.send("POST", "/api/ops/workshop_overview")).statusCode).toBe(200);
    // It lets others in already, so there is no command to offer.
    expect((await server.send("GET", "/api/status")).json().openUp).toBeNull();
    expect((await setUp("AAAA-AAAA")).statusCode).toBe(409);
  });

  it("can start with a password", async () => {
    server = await openTestServer({ host: "0.0.0.0" });
    const short = await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "password", password: "short" } });
    expect([short.statusCode, short.json().error.message]).toEqual([400, expect.stringMatching(/at least 10/u)]);
    const done = await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "password", password: PASSWORD } });
    expect((await server.send("GET", "/api/status", { cookie: cookieFrom(done) })).json().access).toEqual({ mode: "password", signedIn: true, needsSetupCode: false });
    expect((await server.send("GET", "/api/status")).json().access.signedIn).toBe(false);
  });

  it("cannot go without a password on an internet address", async () => {
    server = await openTestServer({ publicBaseUrl: "https://bench.example", publicIsOnInternet: true });
    const response = await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "open" } });
    expect([response.statusCode, response.json().error.message]).toEqual([403, expect.stringMatching(/needs a password/u)]);
  });
});

describe("with a password", () => {
  it("opens to a sign-in and closes again on signing out", async () => {
    await withPassword();
    expect((await server.send("POST", "/api/ops/workshop_overview")).statusCode).toBe(401);
    const wrong = await signIn("not the password");
    expect([wrong.statusCode, wrong.headers["set-cookie"], wrong.json().error.message]).toEqual([401, undefined, "That password is not right. Try again."]);

    const cookie = cookieFrom(await signIn(PASSWORD));
    expect((await server.send("POST", "/api/ops/workshop_overview", { cookie })).statusCode).toBe(200);
    const out = await server.send("DELETE", "/api/session", { cookie });
    expect(String(out.headers["set-cookie"])).toMatch(/Max-Age=0/u);
    expect(out.json().result.access.signedIn).toBe(false);
    // The old cookie is worthless even if somebody kept a copy.
    expect((await server.send("POST", "/api/ops/workshop_overview", { cookie })).statusCode).toBe(401);
  });

  it("changes only with the current password, and then signs out everyone else", async () => {
    const mine = await withPassword();
    const other = cookieFrom(await signIn(PASSWORD));
    const change = (body: unknown) => server.send("POST", "/api/access", { cookie: mine, body });
    expect((await change({ mode: "password", password: "a brand new one" })).statusCode).toBe(401);
    expect((await change({ mode: "open", currentPassword: "wrong" })).statusCode).toBe(401);
    expect((await change({ mode: "nothing" })).statusCode).toBe(400);
    const changed = await change({ mode: "password", password: "a brand new one", currentPassword: PASSWORD });
    expect((await server.send("GET", "/api/tokens", { cookie: other })).statusCode).toBe(401);
    expect((await server.send("GET", "/api/tokens", { cookie: mine })).statusCode).toBe(401);
    expect((await server.send("GET", "/api/tokens", { cookie: cookieFrom(changed) })).statusCode).toBe(200);
    expect((await signIn(PASSWORD)).statusCode).toBe(401);
  });

  it("says after a change how many can still connect, and ends them all when asked", async () => {
    let cookie = await withPassword();
    const key = (await server.send("POST", "/api/tokens", { cookie, body: { name: "Claude Code" } })).json().result.secret as string;
    const change = async (body: object) => {
      const response = await server.send("POST", "/api/access", { cookie, body: { mode: "password", password: PASSWORD, currentPassword: PASSWORD, ...body } });
      if (response.statusCode === 200) cookie = cookieFrom(response);
      return response;
    };
    const works = async () => (await server.send("POST", "/api/ops/workshop_overview", { headers: { authorization: `Bearer ${key}` } })).statusCode === 200;
    expect((await change({})).json().result).toMatchObject({ access: { mode: "password", signedIn: true }, stillConnected: 1 });
    expect((await change({ currentPassword: "wrong", disconnectAll: true })).statusCode).toBe(401);
    expect(await works()).toBe(true);
    expect((await change({ disconnectAll: true })).json().result.stillConnected).toBe(0);
    expect(await works()).toBe(false);
  });

  it("cannot be guessed at speed", async () => {
    await withPassword();
    const statuses: number[] = [];
    for (let n = 0; n < 7; n += 1) statuses.push((await signIn("wrong password", "10.0.0.9")).statusCode);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
    const refused = await signIn(PASSWORD, "10.0.0.9");
    expect(Number(refused.headers["retry-after"])).toBeGreaterThan(800);
    expect((await signIn(PASSWORD, "10.0.0.10")).statusCode).toBe(200);
  });

  it("does not believe an address the visitor made up", async () => {
    await withPassword();
    for (let n = 0; n < 5; n += 1) await signIn("wrong password", "10.0.0.9", { "x-forwarded-for": `10.9.9.${n}` });
    expect((await signIn("wrong password", "10.0.0.9", { "x-forwarded-for": "10.9.9.99" })).statusCode).toBe(429);
  });

  it("counts visitors behind a known proxy by the address the proxy saw", async () => {
    server = await openTestServer({ trustProxy: 1 });
    await server.send("POST", "/api/setup", { body: { code: server.access.setupCode, mode: "password", password: PASSWORD } });
    for (let n = 0; n < 5; n += 1) await signIn("wrong password", "127.0.0.1", { "x-forwarded-for": `198.51.100.${n}, 10.9.9.1` });
    expect((await signIn(PASSWORD, "127.0.0.1", { "x-forwarded-for": "198.51.100.77, 10.9.9.1" })).statusCode).toBe(429);
    expect((await signIn(PASSWORD, "127.0.0.1", { "x-forwarded-for": "10.9.9.2" })).statusCode).toBe(200);
  });

  it("keeps a session that is in use going", async () => {
    let clock = Date.parse("2026-12-24T09:00:00Z");
    const cookie = await withPassword({}, { now: () => new Date(clock) });
    expect((await server.send("GET", "/api/tokens", { cookie })).headers["set-cookie"]).toBeUndefined();
    clock += 20 * 86_400_000;
    const renewed = await server.send("GET", "/api/tokens", { cookie });
    expect(cookieFrom(renewed)).toBe(cookie);
    expect(String(renewed.headers["set-cookie"])).toContain("Max-Age=2592000");
    clock += 20 * 86_400_000;
    expect((await server.send("GET", "/api/tokens", { cookie })).statusCode).toBe(200);
    clock += 31 * 86_400_000;
    expect((await server.send("GET", "/api/tokens", { cookie })).statusCode).toBe(401);
  });

  it("judges a request that carries a token by the token alone", async () => {
    const cookie = await withPassword();
    for (const authorization of ["Bearer bl_wrong", "Basic abc", ""]) {
      expect((await server.send("POST", "/api/ops/workshop_overview", { cookie, headers: { authorization } })).statusCode).toBe(401);
      expect((await server.send("GET", "/api/status", { cookie, headers: { authorization } })).statusCode).toBe(401);
    }
  });
});

describe("access tokens", () => {
  it("are made, listed and revoked by a person", async () => {
    const cookie = await withPassword();
    const made = await server.send("POST", "/api/tokens", { cookie, body: { name: "Claude Code", client: "claude-code", expiresInDays: 90 } });
    const { secret, token } = made.json().result;
    expect(token).toMatchObject({ name: "Claude Code", client: "claude-code", scope: "write", via: "token" });
    expect(token.expiresAt).not.toBeNull();
    const headers = { authorization: `Bearer ${secret}` };
    expect((await server.send("POST", "/api/ops/workshop_overview", { headers })).statusCode).toBe(200);
    const list = await server.send("GET", "/api/tokens", { cookie });
    expect(list.json().result.tokens).toHaveLength(1);
    expect(list.body).not.toContain(secret);
    expect((await server.send("DELETE", `/api/tokens/${token.id}`, { cookie })).statusCode).toBe(200);
    expect((await server.send("DELETE", `/api/tokens/${token.id}`, { cookie })).statusCode).toBe(404);
    expect((await server.send("POST", "/api/ops/workshop_overview", { headers })).statusCode).toBe(401);
    expect((await server.send("POST", "/api/tokens", { cookie, body: { name: "" } })).statusCode).toBe(400);
  });

  it("can be renamed by a person, and what they wrote keeps the name it had then", async () => {
    const cookie = await withPassword();
    const { secret, token } = (await server.send("POST", "/api/tokens", { cookie, body: { name: "Claude Code", client: "claude-code" } })).json().result;
    const rename = (id: string, body: unknown, headers: Record<string, string> = { cookie }) =>
      server.app.inject({ method: "PATCH", url: `/api/tokens/${id}`, headers: { host: "localhost:8792", "x-benchledger": "1", ...headers }, payload: body as object });
    const write = (name: string) => server.send("POST", "/api/ops/save_project", { headers: { authorization: `Bearer ${secret}` }, body: { name } });
    await write("Lamp");
    expect((await rename(token.id, { name: "  Anna's\n Claude " })).json()).toEqual({ ok: true, result: { token: { ...token, name: "Anna's Claude", lastUsedAt: expect.any(String) } } });
    await write("Shelf");
    expect(server.bench.store.listActivity().map(({ actor }) => actor.name)).toEqual(["Anna's Claude", "Claude Code"]);
    expect((await server.send("GET", "/api/tokens", { cookie })).json().result.tokens).toMatchObject([{ id: token.id, name: "Anna's Claude" }]);

    for (const body of [{ name: "" }, { name: " \n " }, { name: "x".repeat(81) }, {}, { name: 5 }]) expect((await rename(token.id, body)).statusCode, JSON.stringify(body)).toBe(400);
    expect((await rename("K-99", { name: "Nobody" })).statusCode).toBe(404);
    expect((await rename(token.id, { name: "Me" }, {})).statusCode).toBe(401);
    expect((await rename(token.id, { name: "Me" }, { cookie, "sec-fetch-site": "cross-site" })).statusCode).toBe(403);
    expect((await rename(token.id, { name: "Me" }, { authorization: `Bearer ${secret}` })).json().error.message).toMatch(/Only a person/u);
    expect(server.access.tokens.list()[0]!.name).toBe("Anna's Claude");
  });

  it("cannot be used to make more tokens or change how the workshop is protected", async () => {
    server = await openTestServer();
    const headers = server.token("write");
    for (const [method, url, body] of [["GET", "/api/tokens", undefined], ["POST", "/api/tokens", { name: "x" }], ["DELETE", "/api/tokens/K-1", undefined], ["POST", "/api/access", { mode: "password", password: PASSWORD }], ["GET", "/api/export", undefined]] as const) {
      const response = await server.send(method, url, { headers, body });
      expect([response.statusCode, response.json().error.message], url).toEqual([403, expect.stringMatching(/Only a person/u)]);
    }
    expect(server.access.mode).toBe("open");
  });
});
