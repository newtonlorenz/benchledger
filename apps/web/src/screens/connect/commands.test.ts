import { describe, expect, it } from "vitest";
import * as paste from "./commands.js";

const to = { address: "http://192.0.2.10:8792", key: "bl_made-up_key" };
const server = { url: "http://192.0.2.10:8792/mcp", headers: { Authorization: "Bearer bl_made-up_key" } };

describe("what to paste into each assistant", () => {
  it("writes one line for the terminals that have a command for it", () => {
    expect(paste.claudeCode(to)).toBe('claude mcp add --transport http --scope user benchledger http://192.0.2.10:8792/mcp --header "Authorization: Bearer bl_made-up_key"');
    expect(paste.antigravity(to)).toBe('agy mcp add --type http -H "Authorization: Bearer bl_made-up_key" benchledger http://192.0.2.10:8792/mcp');
  });

  it("removes an earlier Codex connection before it adds one, so it can be pasted twice", () => {
    expect(paste.codexCommand(to).split("\n")).toEqual([
      "codex mcp remove benchledger", "cat >> ~/.codex/config.toml <<'END'", "",
      "[mcp_servers.benchledger]", 'url = "http://192.0.2.10:8792/mcp"', 'http_headers = { Authorization = "Bearer bl_made-up_key" }', "END"
    ]);
  });

  it("puts the same connection into the links that open an editor", () => {
    const cursor = new URL(paste.cursorLink(to));
    expect(cursor.searchParams.get("name")).toBe("benchledger");
    expect(JSON.parse(atob(cursor.searchParams.get("config")!))).toEqual(server);
    expect(JSON.parse(decodeURIComponent(paste.vscodeLink(to).split("?")[1]!))).toEqual({ name: "benchledger", type: "http", ...server });
  });

  it("writes settings files that are valid JSON", () => {
    expect(JSON.parse(paste.cursorConfig(to))).toEqual({ mcpServers: { benchledger: server } });
    expect(JSON.parse(paste.vscodeConfig(to))).toEqual({ servers: { benchledger: { type: "http", ...server } } });
    expect(JSON.parse(paste.genericConfig(to))).toEqual({ mcpServers: { benchledger: { type: "http", ...server } } });
    expect(JSON.parse(paste.bridgeConfig(to)).mcpServers.benchledger.env).toEqual({ BENCHLEDGER_URL: to.address, BENCHLEDGER_TOKEN: to.key });
  });

  it("fills in the connector form of Claude", () => {
    expect(new URL(paste.claudeWebLink("https://bench.example")).searchParams.get("connectorUrl")).toBe("https://bench.example/mcp");
  });
});
