/**
 * Checks that apply to every request before any handler or body parsing:
 * is it addressed to us, is it small enough, does it come from our own pages,
 * and may this caller do this?
 */
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { BenchError } from "@benchledger/core";
import type { Access } from "../access/access.js";
import type { Principal, Scope } from "../access/types.js";
import { SESSION_SECONDS } from "../access/sessions.js";
import type { ServerConfig } from "../config.js";
import { readCookie, sessionCookie } from "./cookies.js";
import { failure } from "./errors.js";
import { hostGate, hostNameOf, isLoopbackHost } from "./network.js";

/** Who may call a route. Every route under /api/ has to say. */
export type RouteAccess = "public" | Scope | "person";

declare module "fastify" {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
  interface FastifyRequest {
    correlationId: string;
    /** Set on routes under /api/ once the caller has been checked. */
    principal: Principal | null;
  }
}

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join("; ");

/** For everything that is not one of our own pages: nothing in it may load or run. */
export const INERT_CSP = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

const first = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

export interface SessionCookies {
  read(request: FastifyRequest): string | undefined;
  /** Sets the cookie, or clears it when given null. */
  write(request: FastifyRequest, reply: FastifyReply, value: string | null): void;
}

export function sessionCookies(name: string, config: ServerConfig): SessionCookies {
  const publicUrl = config.publicBaseUrl === null ? null : new URL(config.publicBaseUrl);
  /** Plain HTTP on the home network and an https address can be used side by side, so this depends on the address used. */
  const isSecure = (request: FastifyRequest): boolean =>
    config.secureCookies ?? (publicUrl?.protocol === "https:" && hostNameOf(request.headers.host) === publicUrl.hostname);
  return {
    read: (request) => readCookie(request.headers.cookie, name),
    write: (request, reply, value) => {
      reply.header("set-cookie", sessionCookie(name, value ?? "", { secure: isSecure(request), maxAge: value === null ? 0 : SESSION_SECONDS }));
    }
  };
}

/** What proxies add to a request. nginx adds nothing unless told to, but older versions speak HTTP/1.0 to the server behind them. */
function cameThroughProxy({ headers, raw }: FastifyRequest): boolean {
  return raw.httpVersion === "1.0" || Object.keys(headers).some((name) => name.startsWith("x-forwarded-") || ["forwarded", "via", "x-real-ip"].includes(name));
}

/**
 * True for somebody at the computer the server runs on, as far as a connection can tell: it came from here,
 * asked for this computer, and nothing passed it on. Headers that say so themselves are not believed.
 */
export function isAtThisComputer(request: FastifyRequest): boolean {
  return isLoopbackHost(request.raw.socket.remoteAddress ?? "") && isLoopbackHost(hostNameOf(request.headers.host) ?? "") && !cameThroughProxy(request);
}

const UNKNOWN_PROXY = "This came through a proxy or tunnel that BenchLedger was not told about, so it was refused. Set BENCHLEDGER_PUBLIC_BASE_URL to the address you open and BENCHLEDGER_TRUST_PROXY=1, then restart BenchLedger.";

/**
 * True unless a browser says the request was started by some other site.
 * Programs that are not browsers send neither header.
 */
function fromOwnPage(request: FastifyRequest, config: ServerConfig): boolean {
  // Browsers send this on https and on this computer, and no page can change it.
  const site = first(request.headers["sec-fetch-site"]);
  if (site !== undefined && site !== "same-origin" && site !== "none") return false;
  const { origin } = request.headers;
  if (origin === undefined || origin === config.publicBaseUrl) return true;
  // A form on a page that hides its address, as the consent page does.
  if (origin === "null") return site !== undefined;
  return URL.canParse(origin) && /^https?:$/u.test(new URL(origin).protocol) && new URL(origin).host === request.headers.host?.toLowerCase();
}

export interface ProtectOptions {
  config: ServerConfig;
  access: Access;
  cookies: SessionCookies;
  /** Writes that carry their own proof and no cookie, so it does not matter which page sent them. */
  openToOtherSites: (path: string) => boolean;
}

export function protect(app: FastifyInstance, { config, access, cookies, openToOtherSites }: ProtectOptions): void {
  const isOurs = hostGate(config);

  app.decorateRequest("correlationId", "");
  app.decorateRequest("principal", null);

  app.addHook("onRoute", (route) => {
    if (route.url.startsWith("/api/") && route.config?.access === undefined) throw new Error(`Route ${route.url} does not say who may call it`);
  });

  app.addHook("onRequest", async (request, reply) => {
    request.correlationId = randomUUID();
    reply.header("x-correlation-id", request.correlationId);

    if (!isOurs(request.headers.host)) {
      return reply.code(421).send(failure("forbidden", "BenchLedger does not know this address. Open it by its IP address, or add this name to BENCHLEDGER_ALLOWED_HOSTS and restart."));
    }
    if (access.openOnlyHere && cameThroughProxy(request)) return reply.code(403).send(failure("forbidden", UNKNOWN_PROXY));
    const { config: route, bodyLimit = 0 } = request.routeOptions;
    if (Number(request.headers["content-length"] ?? 0) > bodyLimit && !READS.has(request.method)) {
      return reply.code(413).header("connection", "close").send(failure("too_large", `That is too big. The most this address accepts is ${readableSize(bodyLimit)}.`));
    }

    const isRead = READS.has(request.method);
    const hasToken = request.headers.authorization !== undefined;
    const openedDirectly = isRead && request.headers["sec-fetch-mode"] === "navigate";
    const path = request.url.split("?", 1)[0]!;
    if (!hasToken && !openedDirectly && (route.access !== undefined || !isRead) && !openToOtherSites(path) && !fromOwnPage(request, config)) {
      // The page is ours, but its address is not one we know: a proxy in between changed the Host.
      const hidden = first(request.headers["sec-fetch-site"]) === "same-origin";
      return reply.code(403).send(failure("forbidden", hidden ? UNKNOWN_PROXY : "This request came from another website, so it was refused."));
    }

    if (route.access === undefined) return;
    if (!isRead && !hasToken && first(request.headers["x-benchledger"]) !== "1") {
      return reply.code(403).send(failure("forbidden", "Add the header X-BenchLedger: 1, or use a key."));
    }
    const session = cookies.read(request);
    request.principal = access.identify({ authorization: request.headers.authorization, session, name: first(request.headers["x-benchledger-name"]) });
    if (request.principal === null && (hasToken || route.access !== "public")) {
      reply.header("www-authenticate", "Bearer");
      return reply.code(401).send(failure("forbidden", notSignedIn(access, hasToken)));
    }
    if (route.access !== "public") requireAccess(request.principal, route.access);
    if (!hasToken && session !== undefined && access.renew(session)) cookies.write(request, reply, session);
  });

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    reply.header("cross-origin-resource-policy", "same-origin");
    if (!reply.hasHeader("content-security-policy")) {
      reply.header("content-security-policy", String(reply.getHeader("content-type") ?? "").startsWith("text/html") ? APP_CSP : INERT_CSP);
    }
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    return payload;
  });
}

/** Refuses a caller who is known but may not do this. */
export function requireAccess(principal: Principal | null, needed: Scope | "person"): Principal {
  if (principal === null) throw new BenchError("forbidden", "Sign in first.");
  if (needed === "person" && principal.via !== "session") throw new BenchError("forbidden", "Only a person signed in to the app can do this.");
  if (principal.via === "oauth") throw new BenchError("forbidden", "This connection is for the MCP address only. Make a key on the Connect page for anything else.");
  if (needed === "write" && principal.scope !== "write") throw new BenchError("forbidden", "This connection can only read. Create one that can also write in Connect.");
  return principal;
}

function notSignedIn(access: Access, hasToken: boolean): string {
  if (hasToken) return "This key is not valid any more. Make a new one on the Connect page.";
  return access.mode === "setup" ? "This workshop has not been set up yet. Open it in a browser to finish." : "Sign in first.";
}

export function readableSize(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  if (megabytes < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return megabytes < 1024 ? `${Math.round(megabytes)} MB` : `${Math.round((megabytes / 1024) * 10) / 10} GB`;
}
