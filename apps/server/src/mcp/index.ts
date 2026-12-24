/** Where assistants connect: POST /mcp, and what they can download to get there. */
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { BenchError } from "@benchledger/core/contract";
import type { Bench, Links } from "@benchledger/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { TokenService } from "../access/types.js";
import type { ServerConfig } from "../config.js";
import { oauthIssuer, RESOURCE_METADATA_PATH } from "../oauth/issuer.js";
import type { Connection } from "./call.js";
import { bridgeScript, desktopExtension, skillZip } from "./download.js";
import { createMcpServer } from "./server.js";

export interface McpOptions {
  bench: Bench;
  tokens: TokenService;
  config: Pick<ServerConfig, "publicBaseUrl" | "version">;
  links(origin: string): Links;
  originOf(request: FastifyRequest): string;
  /** Told about faults on our side. Written to the server's log when left out. */
  report?: (error: unknown) => void;
}

/** Room for add_file with its largest text or base64 content. */
const BODY_LIMIT = 8 * 1024 * 1024;

declare module "fastify" {
  interface FastifyRequest {
    /** Set on /mcp once the token has been checked. */
    mcpConnection: Connection | null;
  }
}

export async function registerMcp(app: FastifyInstance, options: McpOptions): Promise<void> {
  const { bench, tokens, config, links, originOf } = options;
  const report = options.report ?? ((error: unknown) => console.error(`${new Date().toISOString()} MCP`, error));
  const issuer = oauthIssuer(config);

  const handler = createMcpHandler(
    ({ authInfo }) => createMcpServer(authInfo?.extra?.connection as Connection, { bench, report }, config.version),
    { onerror: () => undefined, maxRequestBodySize: BODY_LIMIT }
  );
  // Open subscriptions would otherwise keep the server from stopping.
  app.addHook("preClose", () => handler.close());

  /** Refuses a page on another site, then anyone without a token. A session cookie is never enough. */
  async function admit(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
    const { origin } = request.headers;
    const own = originOf(request);
    if (origin !== undefined && origin !== own && origin !== config.publicBaseUrl) {
      return reply.code(403).send(rpcError("This request came from another website, so it was refused."));
    }
    const { authorization } = request.headers;
    const principal = tokens.verifyBearer(authorization);
    if (principal === null) {
      return reply
        .code(401)
        .header("www-authenticate", challenge(issuer !== null && own.startsWith("https:") ? issuer : null, authorization !== undefined))
        .send(rpcError(authorization === undefined ? "This needs a key. Make one on the Connect page in BenchLedger." : "This key is not valid any more. Make a new one on the Connect page in BenchLedger."));
    }
    const requestId = request.headers["idempotency-key"];
    request.mcpConnection = {
      principal,
      links: links(own),
      ...(typeof requestId === "string" && /^[\x21-\x7e]{1,200}$/u.test(requestId) ? { requestId } : {})
    };
    return undefined;
  }

  await app.register(async (scope) => {
    scope.decorateRequest("mcpConnection", null);
    // The protocol has its own answers for a body that is not valid JSON, so it gets the bytes as they came.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_request, body, done) => done(null, body));

    scope.post("/mcp", { bodyLimit: BODY_LIMIT, onRequest: admit }, async (request, reply) => {
      const connection = request.mcpConnection!;
      const gone = new AbortController();
      reply.raw.on("close", () => gone.abort());
      const { principal } = connection;
      const authInfo: AuthInfo = { token: "", clientId: principal.tokenId ?? "", scopes: [principal.scope], extra: { connection } };
      const response = await handler.fetch(
        new Request(`${originOf(request)}/mcp`, { method: "POST", headers: plainHeaders(request), body: request.body as Uint8Array<ArrayBuffer> | undefined ?? null, signal: gone.signal }),
        { authInfo }
      );
      return reply.send(response);
    });

    // There are no sessions to resume or end.
    scope.route({
      method: ["GET", "DELETE"],
      url: "/mcp",
      handler: async (_request, reply) => reply.code(405).header("allow", "POST").send(rpcError("Send MCP messages here with POST."))
    });
  });

  // ---------------------------------------------------------------- downloads

  app.get("/connect/bridge.mjs", async (_request, reply) => download(reply, "bridge.mjs", "text/javascript; charset=utf-8", bridgeScript()));
  app.get("/connect/benchledger.mcpb", async (request, reply) =>
    download(reply, "benchledger.mcpb", "application/octet-stream", Buffer.from(desktopExtension(originOf(request), config.version))));
  app.get("/connect/skill.zip", async (_request, reply) => {
    const zip = skillZip();
    if (zip === null) throw new BenchError("not_found", "The skill was not installed with this server. You can find it in the BenchLedger source, in skills/benchledger.");
    return download(reply, "benchledger-skill.zip", "application/zip", Buffer.from(zip));
  });
}

function download(reply: FastifyReply, name: string, type: string, content: string | Buffer): FastifyReply {
  return reply.type(type).header("content-disposition", `attachment; filename="${name}"`).header("cache-control", "no-cache").send(content);
}

const rpcError = (message: string): object => ({ jsonrpc: "2.0", id: null, error: { code: -32000, message } });

/** Tells an app how to get in. Only an https address has the sign-in flow for apps on the web. */
function challenge(issuer: string | null, wrongToken: boolean): string {
  const parts = [
    ...(wrongToken ? [`error="invalid_token"`] : []),
    ...(issuer === null ? [] : [`resource_metadata="${issuer}${RESOURCE_METADATA_PATH}"`, `scope="read write"`])
  ];
  return ["Bearer", parts.join(", ")].filter(Boolean).join(" ");
}

/** The token stays here: nothing past this point needs it. */
function plainHeaders(request: FastifyRequest): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (name === "authorization" || name === "cookie" || name === "content-length" || name === "transfer-encoding" || value === undefined) continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  return headers;
}
