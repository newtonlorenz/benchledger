import { createHash, randomBytes } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connections } from "../access/connections.js";
import { hashPassword } from "../access/password.js";
import { Sessions } from "../access/sessions.js";
import { cookieFrom, openTestServer, TEST_SECRET } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";

const ISSUER = "https://bench.example";
const RESOURCE = `${ISSUER}/mcp`;
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const PASSWORD = "three quiet spools";

let server: TestServer;
let clock: { now: Date };
/** The owner's session in their browser. */
let session: string;
let adminPasswordHash: string;
let cookieName: string;

const open = (): Promise<TestServer> => openTestServer({ publicBaseUrl: ISSUER, publicIsOnInternet: true, adminPasswordHash }, { now: () => clock.now });

// Passwords are slow on purpose, so the owner signs in for real once and the other tests start signed in.
beforeAll(async () => {
  clock = { now: new Date() };
  adminPasswordHash = await hashPassword(PASSWORD);
  server = await open();
  cookieName = cookieFrom(await request("POST", "/api/session", { body: { password: PASSWORD } })).split("=", 1)[0]!;
  await server.close();
});
beforeEach(async () => {
  clock = { now: new Date("2026-12-23T12:00:00.000Z") };
  server = await open();
  session = `${cookieName}=${new Sessions(server.bench.store, TEST_SECRET).start()}`;
});
afterEach(async () => {
  await server.close();
  expect(server.problems).toEqual([]);
});

const later = (seconds: number): void => {
  clock.now = new Date(clock.now.getTime() + seconds * 1000);
};

function request(method: "GET" | "POST" | "DELETE", url: string, options: { body?: unknown; cookie?: string; headers?: Record<string, string>; ip?: string } = {}): Promise<LightMyRequestResponse> {
  const { headers, ...rest } = options;
  return server.send(method, url, { ...rest, headers: { host: "bench.example", ...headers } });
}
/** What an app's own server sends: no cookie, no special header. */
const form = (url: string, fields: Record<string, string>): Promise<LightMyRequestResponse> =>
  server.app.inject({ method: "POST", url, headers: { host: "bench.example", "content-type": "application/x-www-form-urlencoded" }, payload: new URLSearchParams(fields).toString() });

const register = (body: unknown = { client_name: "Claude", redirect_uris: [CALLBACK] }, ip = "203.0.113.5"): Promise<LightMyRequestResponse> =>
  server.app.inject({ method: "POST", url: "/oauth/register", headers: { host: "bench.example", "content-type": "application/json" }, payload: JSON.stringify(body), remoteAddress: ip });

const newVerifier = (): string => randomBytes(32).toString("base64url");
const challengeOf = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url");

interface Attempt {
  clientId: string;
  verifier: string;
  redirectUri: string;
}
const newAttempt = async (): Promise<Attempt> => ({ clientId: (await register()).json().client_id as string, verifier: newVerifier(), redirectUri: CALLBACK });

const authorizeUrl = ({ clientId, verifier, redirectUri }: Attempt, changes: Record<string, string | undefined> = {}): string => {
  const fields = { response_type: "code", client_id: clientId, redirect_uri: redirectUri, code_challenge: challengeOf(verifier), code_challenge_method: "S256", resource: RESOURCE, scope: "read write", state: "s-1", ...changes };
  return `/oauth/authorize?${new URLSearchParams(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined))}`;
};

const openPage = (attempt: Attempt, changes?: Record<string, string | undefined>, cookie = session): Promise<LightMyRequestResponse> =>
  request("GET", authorizeUrl(attempt, changes), { cookie, headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" } });

const requestIdOn = (page: LightMyRequestResponse): string => /name="request" value="([^"]+)"/u.exec(page.body)![1]!;

/** Presses a button on the consent page, sending what a browser sends. */
function decide(page: LightMyRequestResponse, fields: Record<string, string> = { decision: "allow", scope: "write" }, cookie = `${session}; ${cookieFrom(page)}`, headers: Record<string, string> = { "sec-fetch-site": "same-origin", origin: "null" }): Promise<LightMyRequestResponse> {
  return server.app.inject({
    method: "POST", url: "/oauth/authorize", headers: { host: "bench.example", "content-type": "application/x-www-form-urlencoded", cookie, ...headers },
    payload: new URLSearchParams({ request: requestIdOn(page), ...fields }).toString()
  });
}

const returned = (response: LightMyRequestResponse): Record<string, string> => Object.fromEntries(new URL(response.headers.location!).searchParams);

async function getCode(attempt: Attempt, fields?: Record<string, string>, changes?: Record<string, string | undefined>): Promise<string> {
  return returned(await decide(await openPage(attempt, changes), fields)).code!;
}
const redeem = (attempt: Attempt, code: string, changes: Record<string, string> = {}): Promise<LightMyRequestResponse> =>
  form("/oauth/token", { grant_type: "authorization_code", code, client_id: attempt.clientId, redirect_uri: attempt.redirectUri, code_verifier: attempt.verifier, resource: RESOURCE, ...changes });
const refresh = (attempt: Attempt, refreshToken: string, changes: Record<string, string> = {}): Promise<LightMyRequestResponse> =>
  form("/oauth/token", { grant_type: "refresh_token", refresh_token: refreshToken, client_id: attempt.clientId, resource: RESOURCE, ...changes });

interface Tokens {
  access_token: string;
  refresh_token: string;
  scope: string;
}
async function connect(fields?: Record<string, string>): Promise<Attempt & Tokens> {
  const attempt = await newAttempt();
  return { ...attempt, ...(await redeem(attempt, await getCode(attempt, fields))).json<Tokens>() };
}

const useTool = (accessToken: string, name = "workshop_overview", args: object = {}): Promise<LightMyRequestResponse> => server.app.inject({
  method: "POST", url: "/mcp",
  headers: { host: "bench.example", authorization: `Bearer ${accessToken}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": "2025-06-18" },
  payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
});
const works = async (accessToken: string): Promise<boolean> => (await useTool(accessToken)).statusCode === 200;

describe("finding the way in", () => {
  it("starts at the refusal and leads to everything an app needs", async () => {
    const refused = await server.app.inject({ method: "POST", url: "/mcp", headers: { host: "bench.example" } });
    expect(refused.statusCode).toBe(401);
    const challenge = refused.headers["www-authenticate"] as string;
    const address = /resource_metadata="([^"]+)"/u.exec(challenge)![1]!;
    expect(address).toBe(`${ISSUER}/.well-known/oauth-protected-resource/mcp`);
    const resource = (await request("GET", new URL(address).pathname)).json();
    expect(resource).toMatchObject({ resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: ["read", "write"], bearer_methods_supported: ["header"] });
    expect((await request("GET", "/.well-known/oauth-protected-resource")).json()).toEqual(resource);
    expect((await request("GET", "/.well-known/oauth-authorization-server")).json()).toMatchObject({
      issuer: ISSUER, authorization_endpoint: `${ISSUER}/oauth/authorize`, token_endpoint: `${ISSUER}/oauth/token`, registration_endpoint: `${ISSUER}/oauth/register`,
      code_challenge_methods_supported: ["S256"], response_types_supported: ["code"], token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true
    });
  });

  it("does not exist without a public https address", async () => {
    for (const publicBaseUrl of [null, "http://bench.example"]) {
      const plain = await openTestServer({ publicBaseUrl, allowedHosts: ["bench.example"] });
      for (const url of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server", "/oauth/authorize"]) {
        expect((await plain.send("GET", url, { headers: { host: "bench.example" } })).statusCode, url).toBe(404);
      }
      expect((await plain.send("POST", "/oauth/token", { headers: { host: "bench.example" } })).statusCode).toBe(404);
      expect((await plain.send("POST", "/mcp")).headers["www-authenticate"]).toBe("Bearer");
      await plain.close();
    }
  });
});

describe("connecting an app", () => {
  it("goes from the consent page to a working connection", async () => {
    const attempt = await newAttempt();
    const page = await openPage(attempt);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Connect Claude to your workshop?");
    expect(page.body).toContain("<strong>claude.ai</strong>");
    expect(page.body).toContain("BenchLedger cannot check that");

    const answer = await decide(page);
    expect(answer.statusCode).toBe(303);
    expect(answer.headers.location).toMatch(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback\?/u);
    expect(returned(answer)).toEqual({ code: expect.stringMatching(/^blc_/u), state: "s-1", iss: ISSUER });

    const response = await redeem(attempt, returned(answer).code!);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const tokens = response.json<Tokens>();
    expect(tokens).toEqual({ access_token: expect.stringMatching(/^bl_/u), token_type: "Bearer", expires_in: 3600, refresh_token: expect.stringMatching(/^blr_/u), scope: "read write" });

    expect((await useTool(tokens.access_token, "save_project", { name: "Kite" })).body).toContain("Created P-1 Kite");
    expect(server.bench.store.listActivity({ limit: 1 })[0]!.actor).toEqual({ kind: "agent", name: "Claude" });
    expect(server.access.tokens.list()).toMatchObject([{ name: "Claude", client: "claude", scope: "write", via: "oauth" }]);
  });

  it("lets the owner allow reading only", async () => {
    const { access_token: token, scope } = await connect({ decision: "allow", scope: "read" });
    expect(scope).toBe("read");
    expect((await useTool(token, "save_project", { name: "Kite" })).body).toContain("can only read");
  });

  it("does not offer writing to an app that only asked to read, even if the form says so", async () => {
    const attempt = await newAttempt();
    const page = await openPage(attempt, { scope: "read" });
    expect(page.body).not.toContain('value="write"');
    const { code } = returned(await decide(page));
    expect((await redeem(attempt, code!)).json<Tokens>().scope).toBe("read");
  });

  it("tells the app when the owner says no", async () => {
    const page = await openPage(await newAttempt());
    expect(returned(await decide(page, { decision: "deny" }))).toEqual({ error: "access_denied", error_description: expect.any(String), state: "s-1", iss: ISSUER });
    expect(returned(await decide(await openPage(await newAttempt()), {}))).toMatchObject({ error: "access_denied" });
  });

  it("asks a visitor to sign in first and brings them back", async () => {
    const url = authorizeUrl(await newAttempt());
    const response = await request("GET", url);
    expect(response.statusCode).toBe(302);
    const next = new URL(response.headers.location!, ISSUER);
    expect(next.pathname).toBe("/signin");
    expect(next.searchParams.get("next")).toBe(url);
  });

  it("accepts any free port for a program on this computer", async () => {
    const clientId = (await register({ client_name: "Command line", redirect_uris: ["http://127.0.0.1/callback"] })).json().client_id as string;
    const attempt = { clientId, verifier: newVerifier(), redirectUri: "http://127.0.0.1:50123/callback" };
    const page = await openPage(attempt);
    expect(page.body).toContain("an app on this computer");
    const answer = await decide(page);
    expect(new URL(answer.headers.location!).port).toBe("50123");
    expect((await redeem(attempt, returned(answer).code!)).statusCode).toBe(200);
  });
});

describe("the consent page", () => {
  it("shows what an app calls itself as text, never as markup", async () => {
    const clientId = (await register({ client_name: `<img src=x onerror="alert(1)">\u202e&`, redirect_uris: [CALLBACK] })).json().client_id as string;
    const page = await openPage({ clientId, verifier: newVerifier(), redirectUri: CALLBACK });
    expect(page.body).not.toContain("<img");
    expect(page.body).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(page.body).not.toContain("\u202e");
  });

  it("cannot be framed, scripted or styled from outside, and its own style applies", async () => {
    const page = await openPage(await newAttempt());
    const policy = page.headers["content-security-policy"] as string;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    const style = /<style>([\s\S]*?)<\/style>/u.exec(page.body)![1]!;
    expect(policy).toContain(`'sha256-${createHash("sha256").update(style).digest("base64")}'`);
    expect(page.body).not.toContain("<script");
    expect(page.headers["cache-control"]).toContain("no-store");
    expect(String(page.headers["set-cookie"])).toMatch(/^__Host-benchledger_oauth=[\w-]{43}; Path=\/; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/u);
  });

  it.each([
    ["another browser", (page: LightMyRequestResponse) => decide(page, undefined, `${session}; __Host-benchledger_oauth=${"a".repeat(43)}`)],
    ["a browser without the page's cookie", (page: LightMyRequestResponse) => decide(page, undefined, session)],
    ["somebody who is not signed in", (page: LightMyRequestResponse) => decide(page, undefined, cookieFrom(page))],
    ["a made-up request", (page: LightMyRequestResponse) => decide(page, { decision: "allow", scope: "write", request: "made-up" })]
  ])("does not take an answer from %s", async (_name, answer) => {
    const response = await answer(await openPage(await newAttempt()));
    expect(response.statusCode).toBe(400);
    expect(response.headers.location).toBeUndefined();
    expect(response.body).toContain("too old, or was opened in another browser");
  });

  it("does not take an answer sent from another website", async () => {
    const page = await openPage(await newAttempt());
    const forged = await decide(page, undefined, undefined, { "sec-fetch-site": "cross-site", origin: "https://evil.example" });
    expect(forged.statusCode).toBe(403);
    // Older browsers send only the origin.
    expect((await decide(page, undefined, undefined, { origin: "https://evil.example" })).statusCode).toBe(403);
  });

  it("works once and for ten minutes", async () => {
    const page = await openPage(await newAttempt());
    expect((await decide(page)).statusCode).toBe(303);
    expect((await decide(page)).statusCode).toBe(400);
    const slow = await openPage(await newAttempt());
    later(601);
    expect((await decide(slow)).statusCode).toBe(400);
  });

  it("keeps two connections in the same browser apart", async () => {
    const [first, second] = [await newAttempt(), await newAttempt()];
    const firstPage = await openPage(first);
    const cookie = `${session}; ${cookieFrom(firstPage)}`;
    const secondPage = await openPage(second, { state: "s-2" }, cookie);
    expect(returned(await decide(secondPage, undefined, `${session}; ${cookieFrom(secondPage)}`)).state).toBe("s-2");
    expect(returned(await decide(firstPage, undefined, `${session}; ${cookieFrom(secondPage)}`)).state).toBe("s-1");
  });

  it("forgets the oldest open pages instead of growing without end", async () => {
    const attempt = await newAttempt();
    const first = await openPage(attempt);
    for (let count = 0; count < 200; count += 1) await openPage(attempt);
    expect((await decide(first)).statusCode).toBe(400);
  });
});

describe("requests that are refused before anybody is asked", () => {
  it.each([
    ["an unknown app", { client_id: "app_unknown" }, "does not know this app"],
    ["no app", { client_id: undefined }, "left out something"],
    ["no return address", { redirect_uri: undefined }, "left out something"],
    ["a return address that was not registered", { redirect_uri: "https://evil.example/cb" }, "did not register"],
    ["a return address that is only similar", { redirect_uri: `${CALLBACK}/` }, "did not register"]
  ])("%s ends on our page and goes nowhere", async (_name, changes, message) => {
    const response = await openPage(await newAttempt(), changes);
    expect(response.statusCode).toBe(400);
    expect(response.headers.location).toBeUndefined();
    expect(response.body).toContain(message);
  });

  it("does not accept a field that is there twice", async () => {
    const response = await request("GET", `${authorizeUrl(await newAttempt())}&redirect_uri=https://evil.example/cb`, { cookie: session });
    expect(response.statusCode).toBe(400);
    expect(response.headers.location).toBeUndefined();
  });

  it.each([
    ["another response type", { response_type: "token" }, "unsupported_response_type"],
    ["no PKCE", { code_challenge: undefined, code_challenge_method: undefined }, "invalid_request"],
    ["plain PKCE", { code_challenge_method: "plain" }, "invalid_request"],
    ["PKCE without its method", { code_challenge_method: undefined }, "invalid_request"],
    ["a challenge of the wrong length", { code_challenge: "short" }, "invalid_request"],
    ["no resource", { resource: undefined }, "invalid_target"],
    ["another resource", { resource: "https://other.example/mcp" }, "invalid_target"],
    ["only the site as resource", { resource: ISSUER }, "invalid_target"]
  ])("%s goes back to the app with a reason", async (_name, changes, error) => {
    const response = await openPage(await newAttempt(), changes);
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toMatch(/^https:\/\/claude\.ai\//u);
    expect(returned(response)).toEqual({ error, error_description: expect.any(String), state: "s-1", iss: ISSUER });
  });
});

describe("exchanging the code", () => {
  const expectRefusal = (response: LightMyRequestResponse, error: string, status = 400): void => {
    expect(response.json()).toEqual({ error, error_description: expect.any(String) });
    expect(response.statusCode).toBe(status);
    expect(response.headers["cache-control"]).toBe("no-store");
  };

  it("ends the whole connection when a code is used twice", async () => {
    const attempt = await newAttempt();
    const code = await getCode(attempt);
    const tokens = (await redeem(attempt, code)).json<Tokens>();
    expect(await works(tokens.access_token)).toBe(true);
    expectRefusal(await redeem(attempt, code), "invalid_grant");
    expect(await works(tokens.access_token)).toBe(false);
    expectRefusal(await refresh(attempt, tokens.refresh_token), "invalid_grant");
  });

  it.each([
    ["the wrong verifier", { code_verifier: newVerifier() }],
    ["a verifier that is too short", { code_verifier: "short" }],
    ["another return address", { redirect_uri: "https://claude.ai/other" }],
    ["another app", { client_id: "app_other" }]
  ])("refuses %s, and the code is spent", async (_name, changes) => {
    const attempt = await newAttempt();
    const code = await getCode(attempt);
    expectRefusal(await redeem(attempt, code, changes), "invalid_grant");
    expectRefusal(await redeem(attempt, code), "invalid_grant");
  });

  it("refuses a code that is older than a minute", async () => {
    const attempt = await newAttempt();
    const code = await getCode(attempt);
    later(61);
    expectRefusal(await redeem(attempt, code), "invalid_grant");
  });

  it("refuses incomplete, repeated or unknown requests", async () => {
    const attempt = await newAttempt();
    const code = await getCode(attempt);
    expectRefusal(await redeem(attempt, code, { resource: "https://other.example/mcp" }), "invalid_target");
    expectRefusal(await form("/oauth/token", { grant_type: "authorization_code", client_id: attempt.clientId, code }), "invalid_request");
    expectRefusal(await form("/oauth/token", { grant_type: "authorization_code", code }), "invalid_client", 401);
    expectRefusal(await form("/oauth/token", { grant_type: "client_credentials", client_id: attempt.clientId }), "unsupported_grant_type");
    expectRefusal(await form("/oauth/token", { grant_type: "refresh_token", client_id: attempt.clientId }), "invalid_request");
    const headers = { host: "bench.example", "content-type": "application/x-www-form-urlencoded" };
    expectRefusal(await server.app.inject({ method: "POST", url: "/oauth/token", headers, payload: "client_id=a&client_id=b" }), "invalid_request");
    expectRefusal(await server.app.inject({ method: "POST", url: "/oauth/token", headers: { ...headers, "content-type": "application/json" }, payload: "{}" }), "invalid_request");
    // None of that used the code up.
    expect((await redeem(attempt, code)).statusCode).toBe(200);
  });

  it("keeps only hashes of what it hands out", async () => {
    const attempt = await newAttempt();
    const code = await getCode(attempt);
    const tokens = (await redeem(attempt, code)).json<Tokens>();
    const { db } = server.bench.store;
    const stored = JSON.stringify(["oauth_grants", "oauth_codes", "oauth_access", "oauth_refresh"].map((table) => db.all(`SELECT * FROM ${table}`)));
    for (const secret of [code, tokens.access_token, tokens.refresh_token, attempt.verifier]) expect(stored).not.toContain(secret);
  });
});

describe("staying connected", () => {
  it("swaps both tokens, and the access token lasts an hour", async () => {
    const first = await connect();
    later(3601);
    expect(await works(first.access_token)).toBe(false);
    const second = (await refresh(first, first.refresh_token)).json<Tokens>();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(second.scope).toBe("read write");
    expect(await works(second.access_token)).toBe(true);
  });

  it("ends the connection when an old refresh token turns up again", async () => {
    const first = await connect();
    const second = (await refresh(first, first.refresh_token)).json<Tokens>();
    expect((await refresh(first, first.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
    expect(await works(second.access_token)).toBe(false);
    expect((await refresh(first, second.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
  });

  it("ends after 60 days without a visit", async () => {
    const tokens = await connect();
    later(60 * 24 * 3600 + 1);
    expect((await refresh(tokens, tokens.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
  });

  it("is of no use to another app", async () => {
    const tokens = await connect();
    expect((await refresh(tokens, tokens.refresh_token, { client_id: "app_other" })).json()).toMatchObject({ error: "invalid_grant" });
    expect((await refresh(tokens, "blr_made_up")).json()).toMatchObject({ error: "invalid_grant" });
    expect((await refresh(tokens, tokens.refresh_token)).statusCode).toBe(200);
  });

  it("may ask for less, never for more", async () => {
    const writer = await connect();
    const less = (await refresh(writer, writer.refresh_token, { scope: "read" })).json<Tokens>();
    expect(less.scope).toBe("read");
    expect((await useTool(less.access_token, "save_project", { name: "Kite" })).body).toContain("can only read");
    const reader = await connect({ decision: "allow", scope: "read" });
    expect((await refresh(reader, reader.refresh_token, { scope: "read write" })).json()).toMatchObject({ error: "invalid_scope" });
    expect((await refresh(reader, reader.refresh_token)).json<Tokens>().scope).toBe("read");
  });

  it("gives a token that only opens /mcp here", async () => {
    const { access_token: token } = await connect();
    const elsewhere = await openTestServer({ publicBaseUrl: "https://other.example" });
    expect(elsewhere.access.tokens.verifyBearer(`Bearer ${token}`)).toBeNull();
    await elsewhere.close();
  });
});

describe("renaming a connection", () => {
  const rename = (id: string, name: string): Promise<LightMyRequestResponse> =>
    server.app.inject({ method: "PATCH", url: `/api/tokens/${id}`, headers: { host: "bench.example", "x-benchledger": "1", cookie: session }, payload: { name } });

  it("counts from the next change on, and stays when the app gets new tokens", async () => {
    const { access_token: first, refresh_token: refreshToken, ...attempt } = await connect();
    const save = (accessToken: string, name: string) => useTool(accessToken, "save_project", { name });
    await save(first, "Lamp");
    const [app] = (await request("GET", "/api/tokens", { cookie: session })).json().result.tokens;
    expect((await rename(app.id, "Anna's Claude")).json().result.token).toEqual({ ...app, name: "Anna's Claude" });
    await save(first, "Shelf");
    later(3500);
    const { access_token: second } = (await refresh(attempt, refreshToken)).json<Tokens>();
    await save(second, "Tray");
    expect(server.bench.store.listActivity().map(({ actor }) => actor.name)).toEqual(["Anna's Claude", "Anna's Claude", "Claude"]);
    expect((await request("GET", "/api/tokens", { cookie: session })).json().result.tokens).toMatchObject([{ id: app.id, name: "Anna's Claude", via: "oauth" }]);
    expect((await rename(app.id, " ")).statusCode).toBe(400);
  });
});

describe("ending a connection", () => {
  it("by the app, with either token and without telling strangers anything", async () => {
    for (const field of ["access_token", "refresh_token"] as const) {
      const tokens = await connect();
      expect((await form("/oauth/revoke", { token: tokens[field], client_id: "app_other" })).statusCode).toBe(200);
      expect(await works(tokens.access_token)).toBe(true);
      expect((await form("/oauth/revoke", { token: tokens[field], client_id: tokens.clientId })).statusCode).toBe(200);
      expect(await works(tokens.access_token)).toBe(false);
      expect((await refresh(tokens, tokens.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
    }
    expect((await form("/oauth/revoke", { token: "made-up", client_id: "app_other" })).statusCode).toBe(200);
    expect((await form("/oauth/revoke", { token: "made-up" })).statusCode).toBe(401);
    expect((await form("/oauth/revoke", { client_id: "app_other" })).statusCode).toBe(400);
  });

  it("by the owner, on the Connect page, for good", async () => {
    const tokens = await connect();
    const [token] = server.access.tokens.list();
    expect((await request("DELETE", `/api/tokens/${token!.id}`, { cookie: session })).statusCode).toBe(200);
    // Long after, so that this does not depend on the refresh noticing it.
    later(3601);
    expect((await refresh(tokens, tokens.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
  });

  it("lists apps whose access token ran out for now, and can end those too", async () => {
    const tokens = await connect();
    const all = connections(server.bench.store, server.access.tokens);
    later(7200);
    expect(server.access.tokens.list()).toEqual([]);
    const [app] = all.list();
    expect(app).toMatchObject({ name: "Claude", client: "claude", scope: "write", via: "oauth" });
    expect(all.end(app!.id)).toBe(true);
    expect(all.end(app!.id)).toBe(false);
    expect(all.list()).toEqual([]);
    expect((await refresh(tokens, tokens.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
  });

  it("all at once, also an app that has not collected its tokens yet", async () => {
    const tokens = await connect();
    const attempt = await newAttempt();
    const code = await getCode(attempt);
    const key = server.token();
    const all = connections(server.bench.store, server.access.tokens);
    expect(all.list().map(({ name }) => name).sort()).toEqual(["Claude", "Test agent"]);
    all.endAll();
    expect(all.list()).toEqual([]);
    expect(await works(tokens.access_token)).toBe(false);
    expect((await refresh(tokens, tokens.refresh_token)).json()).toMatchObject({ error: "invalid_grant" });
    expect((await redeem(attempt, code)).json()).toMatchObject({ error: "invalid_grant" });
    expect((await request("POST", "/api/ops/workshop_overview", { headers: key })).statusCode).toBe(401);
  });
});

describe("registering an app", () => {
  it("answers the way the standard asks", async () => {
    const response = await register({ client_name: "Claude", redirect_uris: [CALLBACK, CALLBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "client_secret_post" });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      client_id: expect.stringMatching(/^app_[\w-]{22}$/u), client_id_issued_at: Math.floor(clock.now.getTime() / 1000), client_name: "Claude", redirect_uris: [CALLBACK],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none"
    });
  });

  it.each([
    [{}, "invalid_redirect_uri"],
    [{ redirect_uris: [] }, "invalid_redirect_uri"],
    [{ redirect_uris: "https://app.example/cb" }, "invalid_redirect_uri"],
    [{ redirect_uris: ["https://app.example/cb", "http://app.example/cb"] }, "invalid_redirect_uri"],
    [{ redirect_uris: ["https://app.example/cb#x"] }, "invalid_redirect_uri"],
    [{ redirect_uris: Array.from({ length: 11 }, (_, index) => `https://app.example/${index}`) }, "invalid_redirect_uri"],
    [{ redirect_uris: [CALLBACK], grant_types: ["implicit"] }, "invalid_client_metadata"],
    [{ redirect_uris: [CALLBACK], response_types: ["token"] }, "invalid_client_metadata"]
  ])("refuses %j", async (body, error) => {
    const response = await register(body);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error });
  });

  it("refuses a body that is not JSON or is far too long", async () => {
    const headers = { host: "bench.example", "content-type": "application/json" };
    expect((await server.app.inject({ method: "POST", url: "/oauth/register", headers, payload: "{" })).json()).toMatchObject({ error: "invalid_client_metadata" });
    expect((await register({ redirect_uris: [CALLBACK], filler: "x".repeat(20_000) })).statusCode).toBe(413);
  });

  it("slows down somebody who registers again and again", async () => {
    const statuses: number[] = [];
    for (let count = 0; count < 11; count += 1) statuses.push((await register()).statusCode);
    expect(statuses).toEqual([...Array.from({ length: 10 }, () => 201), 429]);
    expect((await register()).headers["retry-after"]).toBe("3600");
    expect((await register(undefined, "203.0.113.6")).statusCode).toBe(201);
    later(3601);
    expect((await register()).statusCode).toBe(201);
  });
});
