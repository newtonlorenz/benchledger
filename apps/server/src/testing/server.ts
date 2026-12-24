/** A real server on a temporary workshop, for tests. */
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { Bench } from "@benchledger/core";
import { Access } from "../access/access.js";
import { GuessGuard } from "../access/guard.js";
import type { Scope } from "../access/types.js";
import { loadConfig } from "../config.js";
import type { ServerConfig } from "../config.js";
import { createServer } from "../http/server.js";

export const TEST_SECRET = "k3Jf9-Qw2LzX8pV0bN4mR7tY1uE6sA5dG_hC";

export interface TestServer {
  app: FastifyInstance;
  bench: Bench;
  access: Access;
  config: ServerConfig;
  problems: { error: unknown; correlationId: string }[];
  /** Sends what the web app would send: the custom header, and cookies when given. */
  send(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD", url: string, options?: { body?: unknown; cookie?: string; headers?: Record<string, string>; ip?: string }): Promise<LightMyRequestResponse>;
  token(scope?: Scope): Record<string, string>;
  close(): Promise<void>;
}

export async function openTestServer(overrides: Partial<ServerConfig> = {}, options: { slowMs?: number; now?: () => Date } = {}): Promise<TestServer> {
  const config: ServerConfig = { ...loadConfig({}), webDir: null, hostGiven: overrides.host !== undefined, ...overrides };
  const bench = await Bench.open({ analyse: false, maxFileBytes: config.maxUploadBytes, ...(options.now ? { now: options.now } : {}) });
  const access = new Access({ store: bench.store, config, secret: TEST_SECRET, guard: new GuessGuard({ slowMs: options.slowMs ?? 0 }) });
  const problems: TestServer["problems"] = [];
  const app = await createServer({ bench, config, access, secret: TEST_SECRET, report: (error, { correlationId }) => problems.push({ error, correlationId }) });
  return {
    app, bench, access, config, problems,
    send(method, url, { body, cookie, headers, ip } = {}) {
      const request: InjectOptions = { method, url, headers: { host: "localhost:8792", "x-benchledger": "1", ...(cookie === undefined ? {} : { cookie }), ...headers } };
      if (body !== undefined) request.payload = body as NonNullable<InjectOptions["payload"]>;
      if (ip !== undefined) request.remoteAddress = ip;
      return app.inject(request);
    },
    token: (scope = "write") => ({ authorization: `Bearer ${access.tokens.create({ name: "Test agent", client: "test", scope }).secret}` }),
    async close() {
      await app.close();
      await bench.close();
    }
  };
}

/** The Cookie header a browser would send back after this response. */
export function cookieFrom(response: LightMyRequestResponse): string {
  return [response.headers["set-cookie"] ?? []].flat().map((value) => value.split(";", 1)[0]!).join("; ");
}
