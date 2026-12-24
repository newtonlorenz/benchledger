/** Puts the whole HTTP side together: app, API, live updates, files, MCP and OAuth. */
import { createHash, randomUUID } from "node:crypto";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { Bench } from "@benchledger/core";
import { Access } from "../access/access.js";
import { connections } from "../access/connections.js";
import { loadSecret } from "../access/secret.js";
import type { ServerConfig } from "../config.js";
import { registerMcp } from "../mcp/index.js";
import { registerOauth } from "../oauth/index.js";
import { readCookie } from "./cookies.js";
import { handleErrors } from "./errors.js";
import type { ReportProblem } from "./errors.js";
import { eventRoutes } from "./event-routes.js";
import { exportRoutes } from "./export-routes.js";
import { fileRoutes } from "./file-routes.js";
import { HomeNetwork } from "./home-network.js";
import { originReader, SignedLinks } from "./links.js";
import { opRoutes } from "./op-routes.js";
import { protect, sessionCookies } from "./protect.js";
import { sessionRoutes } from "./session-routes.js";
import { webRoutes } from "./web-routes.js";

export interface ServerOptions {
  bench: Bench;
  config: ServerConfig;
  /** Signs cookies and download links. Left out, the one kept in the data folder is used. */
  secret?: string;
  /** Pass one to know the setup code before anyone connects. */
  access?: Access;
  /** Called with faults on our side. The caller only sees a reference number. */
  report?: ReportProblem;
}

const DEFAULT_BODY = 1024 * 1024;
/** Long enough for a large model over slow Wi-Fi, short enough to shed stuck connections. */
const REQUEST_TIMEOUT_MS = 30 * 60 * 1000;

const logProblem: ReportProblem = (error, { correlationId, request }) => {
  console.error(`${new Date().toISOString()} ${correlationId} ${request}`, error);
};

/** Listen at `config.host` afterwards. It may have changed: other computers may have been let in last time. */
export async function createServer({ bench, config, report = logProblem, ...options }: ServerOptions): Promise<FastifyInstance> {
  const secret = options.secret ?? loadSecret(bench.dir, config.sessionSecret);
  const access = options.access ?? new Access({ store: bench.store, config, secret });
  const { trustProxy } = config;
  const app = Fastify({
    logger: false,
    bodyLimit: DEFAULT_BODY,
    requestTimeout: REQUEST_TIMEOUT_MS,
    // A count trusts only the nearest proxies, never what the client itself claimed.
    trustProxy: typeof trustProxy === "number" ? (_address: string, hop: number) => hop < trustProxy : trustProxy === false ? false : [...trustProxy]
  });
  app.removeContentTypeParser("text/plain");

  const network = new HomeNetwork({ server: app.server, config, access, store: bench.store });
  app.addHook("onClose", async () => network.stop());
  const originOf = originReader(config);
  const links = new SignedLinks(secret);
  // Browsers share cookies between ports, so the name keeps two workshops on one computer apart.
  const cookieName = `benchledger_${createHash("sha256").update(`cookie ${secret}`).digest("hex").slice(0, 8)}`;
  const cookies = sessionCookies(cookieName, config);

  handleErrors(app, report);
  protect(app, { config, access, cookies, openToOtherSites: (path) => /^\/(?:mcp|oauth\/(?:token|register|revoke))\/?$/u.test(path) });

  app.get("/health", async () => {
    bench.store.db.get("SELECT 1");
    return { ok: true, app: "BenchLedger" };
  });
  sessionRoutes(app, { access, config, cookies, connections: connections(bench.store, access.tokens), network });
  opRoutes(app, { bench, config, links, originOf });
  eventRoutes(app, { bench, recheck: ({ authorization, cookie }) => access.identify({ authorization, session: readCookie(cookie, cookieName) }) });
  exportRoutes(app, { bench, config });
  await app.register(async (scope) => fileRoutes(scope, { bench, config, links }));
  await registerMcp(app, {
    bench,
    tokens: access.tokens,
    config,
    links: (origin) => links.for(origin),
    originOf,
    report: (error) => report(error, { correlationId: randomUUID(), request: "POST /mcp" })
  });
  await registerOauth(app, {
    bench,
    tokens: access.tokens,
    config,
    isPersonSignedIn: (request) => access.identify({ authorization: undefined, session: cookies.read(request) }) !== null,
    originOf
  });
  await webRoutes(app, config);
  return app;
}
