/** One MCP server per request. Nothing is kept between requests, so restarts go unnoticed. */
import { Server } from "@modelcontextprotocol/server";
import { callTool } from "./call.js";
import type { Connection, ToolRunner } from "./call.js";
import { INSTRUCTIONS } from "./instructions.js";
import { toolsFor } from "./tools.js";

/** Lets apps reuse the tool list for a while. It only changes when BenchLedger is updated. */
const TOOLS_FRESH_MS = 60 * 60 * 1000;

export function createMcpServer(connection: Connection, runner: ToolRunner, version: string): Server {
  const server = new Server(
    { name: "benchledger", title: "BenchLedger", version },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS, cacheHints: { "tools/list": { ttlMs: TOOLS_FRESH_MS, cacheScope: "private" } } }
  );
  server.setRequestHandler("tools/list", () => ({ tools: toolsFor(connection.principal.scope) }));
  server.setRequestHandler("tools/call", ({ params }) => callTool(params.name, params.arguments, connection, runner));
  return server;
}
