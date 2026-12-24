/** How to let other computers in, in the one command that fits the way this BenchLedger was started. */
import { basename } from "node:path";
import { DEFAULT_DATA_DIR, DEFAULT_PORT } from "../config.js";
import type { ServerConfig } from "../config.js";
import { appMaySwitch, insideContainer, isLoopbackHost } from "./network.js";

export interface OpenUp {
  /** Starts it again the same way, but open to the network. */
  command: string;
  /** In a container it cannot see whether others get in already, nor under which address. */
  docker: boolean;
}

const EVERYBODY = "0.0.0.0";
/** The scripts in package.json that start a server and pass on what follows two dashes. */
const NPM: Record<string, string> = { start: "npm start --", demo: "npm run demo --", dev: "npm run dev --" };

/** Null when others can open it already, as far as the server knows, and when it takes no more than a switch in the app. */
export function openUp(
  config: Pick<ServerConfig, "host" | "hostGiven" | "trustProxy" | "port" | "dataDir" | "demo" | "publicBaseUrl">,
  started: { script: string; npm: string | undefined } = { script: process.argv[1] ?? "", npm: process.env.npm_lifecycle_event },
  contained = insideContainer()
): OpenUp | null {
  if (config.publicBaseUrl !== null) return null;
  if (contained) return { docker: true, command: `BENCHLEDGER_BIND_ADDRESS=${EVERYBODY} docker compose -f deploy/compose.example.yml up -d` };
  if (!isLoopbackHost(config.host) || appMaySwitch(config, contained)) return null;
  const program = NPM[started.npm ?? ""] ?? (basename(started.script) === "cli.js" ? `node ${quoted(started.script)}` : "benchledger");
  // Without these it would open another workshop, or this one at another address.
  const same = [
    config.demo && started.npm !== "demo" ? "--demo" : "",
    config.port === DEFAULT_PORT ? "" : `--port ${config.port}`,
    config.demo || config.dataDir === DEFAULT_DATA_DIR ? "" : `--data ${quoted(config.dataDir)}`
  ].filter(Boolean);
  return { docker: false, command: [program, ...same, `--host ${EVERYBODY}`].join(" ") };
}

/** Folders can have spaces in their names. */
const quoted = (path: string): string => (/^[\w@%+=:,./\\~-]+$/u.test(path) ? path : `"${process.platform === "win32" ? path : path.replace(/["$`\\]/gu, "\\$&")}"`);
