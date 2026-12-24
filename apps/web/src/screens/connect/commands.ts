/** Exactly what to paste, or which link to open, for each assistant. */
export interface Connection {
  /** Where the workshop is, without a path. */
  address: string;
  key: string;
}

const mcp = ({ address }: Connection): string => `${address}/mcp`;
const bearer = ({ key }: Connection): string => `Bearer ${key}`;
const byAddress = (to: Connection): object => ({ url: mcp(to), headers: { Authorization: bearer(to) } });
const pretty = (value: unknown): string => JSON.stringify(value, null, 2);

export const claudeCode = (to: Connection): string => `claude mcp add --transport http --scope user benchledger ${mcp(to)} --header "Authorization: ${bearer(to)}"`;

/** The key is written into the file, not a variable, because apps started from an icon never see the variables of a terminal. */
export const codexConfig = (to: Connection): string => `[mcp_servers.benchledger]\nurl = "${mcp(to)}"\nhttp_headers = { Authorization = "${bearer(to)}" }`;

/** Takes out an earlier connection first: the same table twice would keep Codex from starting. */
export const codexCommand = (to: Connection): string => `codex mcp remove benchledger\ncat >> ~/.codex/config.toml <<'END'\n\n${codexConfig(to)}\nEND`;

export const antigravity = (to: Connection): string => `agy mcp add --type http -H "Authorization: ${bearer(to)}" benchledger ${mcp(to)}`;

export const cursorLink = (to: Connection): string => `cursor://anysphere.cursor-deeplink/mcp/install?name=benchledger&config=${encodeURIComponent(btoa(JSON.stringify(byAddress(to))))}`;
export const cursorConfig = (to: Connection): string => pretty({ mcpServers: { benchledger: byAddress(to) } });

export const vscodeLink = (to: Connection): string => `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "benchledger", type: "http", ...byAddress(to) }))}`;
export const vscodeConfig = (to: Connection): string => pretty({ servers: { benchledger: { type: "http", ...byAddress(to) } } });

export const claudeWebLink = (address: string): string => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=BenchLedger&connectorUrl=${encodeURIComponent(`${address}/mcp`)}`;

export const genericConfig = (to: Connection): string => pretty({ mcpServers: { benchledger: { type: "http", ...byAddress(to) } } });
export const bridgeConfig = (to: Connection): string => pretty({
  mcpServers: { benchledger: { command: "node", args: ["/full/path/to/bridge.mjs"], env: { BENCHLEDGER_URL: to.address, BENCHLEDGER_TOKEN: to.key } } }
});
