/** Signing in and out, choosing how the workshop is protected, and the keys of assistants. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { BenchError } from "@benchledger/core";
import type { Access, AccessChoice } from "../access/access.js";
import { MIN_PASSWORD_LENGTH } from "../access/password.js";
import type { Connections } from "../access/connections.js";
import type { AccessStatus, TokenRecord } from "../access/types.js";
import type { ServerConfig } from "../config.js";
import type { HomeNetwork, NetworkStatus } from "./home-network.js";
import { lanUrls } from "./network.js";
import { openUp } from "./open-up.js";
import type { OpenUp } from "./open-up.js";
import type { SessionCookies } from "./protect.js";

/** What GET /api/status says. What comes after `publicUrl` is only for somebody signed in. */
export interface ServerStatus {
  name: "BenchLedger";
  version: string;
  demo: boolean;
  access: AccessStatus;
  /** True when "no password" is not on offer, because the address is on the internet or other computers were let in. */
  passwordRequired: boolean;
  minPasswordLength: number;
  publicUrl: string | null;
  lanUrls?: string[];
  /** The switch that lets other computers in. Null when the app has none, and `openUp` says what to do instead. */
  network?: NetworkStatus | null;
  /** The command that lets other computers in. Null when they can open it already, or when there is a switch for it. */
  openUp?: OpenUp | null;
  maxUploadBytes?: number;
}

/** These bodies hold a password at most, and some arrive before anyone has signed in. */
const SMALL_BODY = 16 * 1024;

const choice = { mode: z.enum(["open", "password"]), password: z.string().max(2000).optional() };
const SetupBody = z.object({ code: z.string().max(100), ...choice });
const AccessBody = z.object({ ...choice, currentPassword: z.string().max(2000).optional(), disconnectAll: z.boolean().default(false) });
const NetworkBody = z.object({ open: z.boolean(), password: z.string().max(2000).optional() });
const SignInBody = z.object({ password: z.string().max(2000) });
const connectionName = z.string().min(1).max(80);
const NameBody = z.object({ name: connectionName });
const TokenBody = z.object({
  name: connectionName,
  client: z.string().min(1).max(80).default("other"),
  scope: z.enum(["read", "write"]).default("write"),
  expiresInDays: z.number().positive().max(3650).optional()
});

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body ?? {});
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new BenchError("invalid", `Check the input. ${issue ? `${issue.path.join(".")}: ${issue.message}` : ""}`.trim());
}

const alreadyRemoved = (): BenchError => new BenchError("not_found", "That connection has already been removed.");

function chosen(body: { mode: "open" | "password"; password?: string | undefined }): AccessChoice {
  return body.mode === "open" ? { mode: "open" } : { mode: "password", password: body.password ?? "" };
}

export interface SessionRoutesOptions {
  access: Access;
  config: ServerConfig;
  cookies: SessionCookies;
  connections: Connections;
  network: HomeNetwork;
}

export function sessionRoutes(app: FastifyInstance, { access, config, cookies, connections, network }: SessionRoutesOptions): void {
  const statusFor = (request: FastifyRequest, signedIn = request.principal?.via === "session"): ServerStatus => ({
    name: "BenchLedger",
    version: config.version,
    demo: config.demo,
    access: { ...access.status(request.principal), signedIn },
    passwordRequired: access.passwordRequired,
    minPasswordLength: MIN_PASSWORD_LENGTH,
    publicUrl: config.publicBaseUrl,
    ...(signedIn ? { lanUrls: lanUrls(config), network: network.statusFor(request), openUp: openUp(config), maxUploadBytes: config.maxUploadBytes } : {})
  });

  app.get("/api/status", { config: { access: "public" } }, async (request) => statusFor(request));

  app.post("/api/session", { config: { access: "public" }, bodyLimit: SMALL_BODY }, async (request, reply) => {
    const session = await access.signIn(read(SignInBody, request.body).password, request.ip);
    cookies.write(request, reply, session);
    return { ok: true, result: statusFor(request, true) };
  });

  app.delete("/api/session", { config: { access: "public" }, bodyLimit: SMALL_BODY }, async (request, reply) => {
    const session = cookies.read(request);
    if (session !== undefined) access.signOut(session);
    cookies.write(request, reply, null);
    return { ok: true, result: statusFor(request, access.mode === "open") };
  });

  app.post("/api/setup", { config: { access: "public" }, bodyLimit: SMALL_BODY }, async (request, reply) => {
    const body = read(SetupBody, request.body);
    const session = await access.setUp(body.code, chosen(body), request.ip);
    if (session !== null) cookies.write(request, reply, session);
    return { ok: true, result: statusFor(request, true) };
  });

  app.post("/api/access", { config: { access: "person" }, bodyLimit: SMALL_BODY }, async (request, reply) => {
    const body = read(AccessBody, request.body);
    const session = await access.change(chosen(body), body.currentPassword, request.ip);
    cookies.write(request, reply, session);
    if (body.disconnectAll) connections.endAll();
    // A new password does not stop keys and apps, so say how many are left.
    return { ok: true, result: { ...statusFor(request, true), stillConnected: connections.list().length } };
  });

  /** Lets other computers in, or keeps them out again. */
  app.post("/api/network", { config: { access: "person" }, bodyLimit: SMALL_BODY }, async (request, reply) => {
    const { open, password } = read(NetworkBody, request.body);
    network.checkMayChange(request);
    if (open) {
      await network.checkPortIsFree();
      if (access.mode === "password" && password === undefined) await network.change(true);
      else cookies.write(request, reply, await access.choosePasswordFor(password ?? "", () => network.change(true)));
    } else {
      // Everybody else is out, also when something goes wrong with the port.
      try {
        await network.change(false);
      } finally {
        cookies.write(request, reply, access.signOutEverybody());
      }
    }
    return { ok: true, result: statusFor(request, true) };
  });

  app.get("/api/tokens", { config: { access: "person" } }, async () => ({ ok: true, result: { tokens: connections.list() } }));

  app.post("/api/tokens", { config: { access: "person" }, bodyLimit: SMALL_BODY }, async (request): Promise<{ ok: true; result: { secret: string; token: TokenRecord } }> => {
    const { expiresInDays, ...input } = read(TokenBody, request.body);
    return { ok: true, result: access.tokens.create({ ...input, ...(expiresInDays === undefined ? {} : { expiresIn: expiresInDays * 86_400 }) }) };
  });

  app.patch<{ Params: { id: string } }>("/api/tokens/:id", { config: { access: "person" }, bodyLimit: SMALL_BODY }, async (request): Promise<{ ok: true; result: { token: TokenRecord } }> => {
    const token = connections.rename(request.params.id, read(NameBody, request.body).name);
    if (!token) throw alreadyRemoved();
    return { ok: true, result: { token } };
  });

  app.delete<{ Params: { id: string } }>("/api/tokens/:id", { config: { access: "person" } }, async (request) => {
    if (!connections.end(request.params.id)) throw alreadyRemoved();
    return { ok: true, result: { revoked: request.params.id } };
  });
}
