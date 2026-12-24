/**
 * A small OAuth 2.1 authorization server, so that Claude and ChatGPT on the web
 * can connect by signing in. Public clients only, PKCE always, and tokens that
 * work for this server's /mcp address and nothing else.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Bench } from "@benchledger/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Scope, TokenService } from "../access/types.js";
import type { ServerConfig } from "../config.js";
import { readCookie } from "../http/cookies.js";
import { Clients, kindOf, OauthProblem, redirectFor } from "./clients.js";
import type { Client } from "./clients.js";
import { Grants } from "./grants.js";
import type { IssuedTokens } from "./grants.js";
import { oauthIssuer, RESOURCE_METADATA_PATH } from "./issuer.js";
import { consentPage, PAGE_POLICY, problemPage } from "./page.js";

export interface OauthOptions {
  bench: Bench;
  tokens: TokenService;
  config: Pick<ServerConfig, "publicBaseUrl">;
  isPersonSignedIn(request: FastifyRequest): boolean;
  originOf(request: FastifyRequest): string;
  /** Fetches the document that describes an app. Replaceable in tests. */
  fetchClientDocument?: (address: string) => Promise<unknown>;
}

const SMALL_BODY = 16 * 1024;
const CONSENT_MS = 10 * 60 * 1000;
const MAX_WAITING = 200;
const COOKIE = "__Host-benchledger_oauth";

/** A request the owner is looking at. Kept in memory: after a restart they simply start again. */
interface Waiting {
  client: Client;
  redirectUri: string;
  codeChallenge: string;
  state: string | undefined;
  mayWrite: boolean;
  /** Ties the page to the browser it was shown in. */
  browser: string;
  until: number;
}

type Fields = Record<string, string | undefined>;

export async function registerOauth(app: FastifyInstance, options: OauthOptions): Promise<void> {
  const { bench, tokens, config, isPersonSignedIn, fetchClientDocument } = options;
  const issuer = oauthIssuer(config);
  if (issuer === null) return;

  const resource = `${issuer}/mcp`;
  const clients = new Clients({ store: bench.store, ...(fetchClientDocument ? { fetchClientDocument } : {}) });
  const grants = new Grants(bench.store, tokens);
  const waiting = new Map<string, Waiting>();
  const now = (): number => Date.parse(bench.store.now());

  // When the owner removes a connection, its refresh token has to stop working as well.
  app.addHook("onResponse", async (request) => {
    if (request.method === "DELETE" && request.routeOptions.url?.startsWith("/api/tokens/")) grants.followRemovals();
  });

  // ---------------------------------------------------------------- descriptions

  const resourceMetadata = {
    resource,
    resource_name: "BenchLedger",
    authorization_servers: [issuer],
    scopes_supported: ["read", "write"],
    bearer_methods_supported: ["header"]
  };
  const serverMetadata = {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    scopes_supported: ["read", "write"],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true
  };
  app.get("/.well-known/oauth-protected-resource", async () => resourceMetadata);
  app.get(RESOURCE_METADATA_PATH, async () => resourceMetadata);
  app.get("/.well-known/oauth-authorization-server", async () => serverMetadata);

  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: SMALL_BODY }, (_request, body, done) => done(null, body));
    scope.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: SMALL_BODY }, (_request, body, done) => done(null, new URLSearchParams(String(body))));
    const small = { bodyLimit: SMALL_BODY };

    // -------------------------------------------------------------- registration

    scope.post("/oauth/register", small, answering(async (request, reply) => {
      const client = clients.register(parseJson(request.body), request.ip);
      return reply.code(201).send({
        client_id: client.id,
        client_id_issued_at: Math.floor(Date.parse(client.createdAt) / 1000),
        client_name: client.name,
        redirect_uris: client.redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none"
      });
    }));

    // -------------------------------------------------------------- asking the owner

    scope.get("/oauth/authorize", async (request, reply) => {
      // Before anything else, so that strangers cannot make this server look up addresses.
      if (!isPersonSignedIn(request)) return reply.redirect(`/signin?next=${encodeURIComponent(request.url)}`, 302);

      const query = request.query as Record<string, string | string[] | undefined>;
      const repeated = Object.keys(query).some((key) => Array.isArray(query[key]));
      const fields = query as Fields;
      let client: Client;
      let redirectUri: string | null;
      try {
        if (repeated || !fields.client_id || !fields.redirect_uri) throw new OauthProblem("invalid_request", "The app left out something it has to send. Try to connect again from the app.");
        client = await clients.find(fields.client_id);
        redirectUri = redirectFor(client, fields.redirect_uri);
        if (redirectUri === null) throw new OauthProblem("invalid_request", "The app wants you to return to an address it did not register, so BenchLedger stopped here.");
      } catch (error) {
        // Never send anybody on to an address that has not been checked.
        if (error instanceof OauthProblem) return showProblem(reply, error.message);
        throw error;
      }

      const problem = requestProblem(fields, resource);
      if (problem) return reply.redirect(returnAddress(redirectUri, { error: problem.code, error_description: problem.message, state: fields.state }), 302);

      const browser = readCookie(request.headers.cookie, COOKIE) ?? "";
      const secret = /^[\w-]{43}$/u.test(browser) ? browser : randomBytes(32).toString("base64url");
      const id = randomBytes(24).toString("base64url");
      const mayWrite = scopesIn(fields.scope).write;
      for (const [key, entry] of waiting) if (entry.until <= now()) waiting.delete(key);
      const oldest = waiting.keys().next().value;
      if (waiting.size >= MAX_WAITING && oldest !== undefined) waiting.delete(oldest);
      waiting.set(id, { client, redirectUri, codeChallenge: fields.code_challenge!, state: fields.state, mayWrite, browser: digest(secret), until: now() + CONSENT_MS });
      return reply
        .header("set-cookie", `${COOKIE}=${secret}; Path=/; Max-Age=${CONSENT_MS / 1000}; HttpOnly; Secure; SameSite=Lax`)
        .header("content-security-policy", PAGE_POLICY)
        .type("text/html; charset=utf-8")
        .send(consentPage({ client, redirectUri, requestId: id, mayWrite }));
    });

    scope.post("/oauth/authorize", small, async (request, reply) => {
      const fields = formFields(request);
      const entry = waiting.get(fields?.request ?? "");
      const browser = readCookie(request.headers.cookie, COOKIE) ?? "";
      if (!fields || !entry || entry.until <= now() || digest(browser) !== entry.browser || !isPersonSignedIn(request)) {
        return showProblem(reply, "This page is too old, or was opened in another browser. Go back to the app and connect again.");
      }
      waiting.delete(fields.request!);
      const { client, redirectUri, codeChallenge, state } = entry;
      if (fields.decision !== "allow") {
        return reply.redirect(returnAddress(redirectUri, { error: "access_denied", error_description: "The owner chose not to connect.", state }), 303);
      }
      const granted: Scope = entry.mayWrite && fields.scope === "write" ? "write" : "read";
      const code = grants.createCode({ clientId: client.id, clientName: client.name, kind: kindOf(client, redirectUri), scope: granted, resource, redirectUri, codeChallenge });
      return reply.redirect(returnAddress(redirectUri, { code, state }), 303);
    });

    // -------------------------------------------------------------- tokens

    scope.post("/oauth/token", small, answering(async (request, reply) => {
      const fields = requireForm(request);
      if (!fields.client_id) throw new OauthProblem("invalid_client", "Send the client_id.", 401);
      if (fields.resource !== undefined && !isSameResource(fields.resource, resource)) throw new OauthProblem("invalid_target", `Tokens from here only work for ${resource}.`);
      return reply.header("pragma", "no-cache").send(tokenResponse(exchange(fields, fields.client_id)));
    }));

    scope.post("/oauth/revoke", small, answering(async (request, reply) => {
      const fields = requireForm(request);
      if (!fields.client_id) throw new OauthProblem("invalid_client", "Send the client_id.", 401);
      if (!fields.token) throw new OauthProblem("invalid_request", "Send the token to revoke.");
      // A token that is unknown or belongs to another app gets the same answer, so nothing can be learned here.
      grants.giveUp(fields.token, fields.client_id);
      return reply.code(200).send({});
    }));
  });

  function exchange(fields: Fields, clientId: string): IssuedTokens {
    if (fields.grant_type === "authorization_code") {
      if (!fields.code || !fields.code_verifier) throw new OauthProblem("invalid_request", "Send the code and the code_verifier.");
      const issued = grants.redeemCode({ code: fields.code, clientId, verifier: fields.code_verifier, redirectUri: fields.redirect_uri });
      if (!issued) throw new OauthProblem("invalid_grant", "This code is wrong, too old or already used. Connect again.");
      return issued;
    }
    if (fields.grant_type === "refresh_token") {
      if (!fields.refresh_token) throw new OauthProblem("invalid_request", "Send the refresh_token.");
      const asked = fields.scope === undefined ? undefined : scopesIn(fields.scope).write ? "write" : "read";
      if (asked === "write" && grants.scopeOf(fields.refresh_token) === "read") throw new OauthProblem("invalid_scope", "The owner only allowed reading.");
      const issued = grants.refresh({ refreshToken: fields.refresh_token, clientId, scope: asked });
      if (!issued) throw new OauthProblem("invalid_grant", "This connection has ended. Connect again.");
      return issued;
    }
    throw new OauthProblem("unsupported_grant_type", "Use authorization_code or refresh_token.");
  }

  /** Every answer names its issuer, so an app cannot be tricked into sending a code to the wrong server (RFC 9207). */
  function returnAddress(redirectUri: string, answer: Fields): string {
    const address = new URL(redirectUri);
    for (const [key, value] of Object.entries({ ...answer, iss: issuer! })) if (value !== undefined) address.searchParams.set(key, value);
    return address.href;
  }
}

// ------------------------------------------------------------------ reading requests

/** What is wrong with a request whose app and return address are already known to be right. */
function requestProblem(fields: Fields, resource: string): OauthProblem | null {
  if (fields.response_type !== "code") return new OauthProblem("unsupported_response_type", "Only response_type code is offered.");
  if (fields.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/u.test(fields.code_challenge ?? "")) {
    return new OauthProblem("invalid_request", "PKCE with code_challenge_method S256 is required.");
  }
  if (!fields.resource || !isSameResource(fields.resource, resource)) return new OauthProblem("invalid_target", `The resource has to be ${resource}.`);
  return null;
}

const isSameResource = (given: string, resource: string): boolean => URL.canParse(given) && new URL(given).href.replace(/\/$/u, "") === resource;

/** Asking for nothing in particular, or only for things we do not have, means everything the owner may allow. */
function scopesIn(value: string | undefined): { write: boolean } {
  const asked = (value ?? "").split(/\s+/u);
  return { write: asked.includes("write") || !asked.includes("read") };
}

/** Null when the body is not a form or says something twice. */
function formFields({ body }: FastifyRequest): Fields | null {
  if (!(body instanceof URLSearchParams)) return null;
  const keys = [...body.keys()];
  return new Set(keys).size === keys.length ? Object.fromEntries(body) : null;
}

function requireForm(request: FastifyRequest): Fields {
  const fields = formFields(request);
  if (!fields) throw new OauthProblem("invalid_request", "Send each field once, as application/x-www-form-urlencoded.");
  return fields;
}

function parseJson(body: unknown): unknown {
  try {
    return JSON.parse(String(body));
  } catch {
    throw new OauthProblem("invalid_client_metadata", "Send the app's details as JSON.");
  }
}

// ------------------------------------------------------------------ answering

type Handler = (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply>;

/** Reports problems the way programs that speak OAuth expect. */
function answering(handler: Handler): Handler {
  return async (request, reply) => {
    reply.header("cache-control", "no-store");
    try {
      return await handler(request, reply);
    } catch (error) {
      if (!(error instanceof OauthProblem)) throw error;
      if (error.status === 429) reply.header("retry-after", "3600");
      return reply.code(error.status).send({ error: error.code, error_description: error.message });
    }
  };
}

const tokenResponse = ({ accessToken, refreshToken, expiresIn, scope }: IssuedTokens): object => ({
  access_token: accessToken, token_type: "Bearer", expires_in: expiresIn, refresh_token: refreshToken, scope: scope === "write" ? "read write" : "read"
});

function showProblem(reply: FastifyReply, message: string): FastifyReply {
  return reply.code(400).header("content-security-policy", PAGE_POLICY).type("text/html; charset=utf-8").send(problemPage(message));
}

const digest = (value: string): string => createHash("sha256").update(value).digest("hex");
