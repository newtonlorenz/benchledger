/** Starts the server and says, in plain words, how to reach it. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Bench } from "@benchledger/core";
import { Access } from "../access/access.js";
import { loadSecret } from "../access/secret.js";
import type { ServerConfig } from "../config.js";
import { appMaySwitch, insideContainer, isLoopbackHost, lanUrls, openedInApp } from "../http/network.js";
import { openUp } from "../http/open-up.js";
import { createServer } from "../http/server.js";
import { keepDailyBackups } from "./backup.js";
import { CliError } from "./io.js";
import type { Io } from "./io.js";

/** How long open requests get to finish once the server is told to stop. */
const GRACE_MS = 3000;

export interface RunningServer {
  /** The address on this computer. */
  url: string;
  setupCode: string | null;
  close(): Promise<void>;
}

export async function startServer(config: ServerConfig, io: Io): Promise<RunningServer> {
  if (!config.demo) refuseOldFolder(config.dataDir);
  if (config.demo) io.note("Setting up the sample workshop. This takes a few seconds.");
  const bench = await openBench(config);
  try {
    const secret = loadSecret(bench.dir, config.sessionSecret);
    const access = new Access({ store: bench.store, config, secret });
    const app = await createServer({ bench, config, access, secret });
    try {
      if (config.port !== 0 && (await somebodyAnswers(config.port))) throw Object.assign(new Error("In use"), { code: "EADDRINUSE" });
      await app.listen({ host: config.host, port: config.port });
    } catch (error) {
      await app.close();
      throw explainListen(error, config);
    }
    // Port 0 means "any free one". From here on, everything shows the real one.
    config.port = (app.server.address() as AddressInfo).port;
    const stopBackups = config.demo ? async () => {} : keepDailyBackups(bench.dir, (error) => io.note(`Today's backup could not be made: ${error instanceof Error ? error.message : String(error)}`));
    return {
      url: `http://localhost:${config.port}`,
      setupCode: access.setupCode,
      async close() {
        const cutOff = setTimeout(() => app.server.closeAllConnections(), GRACE_MS);
        try {
          await app.close();
          await stopBackups();
        } finally {
          clearTimeout(cutOff);
          await bench.close();
        }
      }
    };
  } catch (error) {
    await bench.close();
    throw error;
  }
}

/** Runs until told to stop with Ctrl+C or by the system. */
export async function serve(config: ServerConfig, options: { open: boolean }, io: Io): Promise<void> {
  const server = await startServer(config, io);
  io.out(welcome(config, server));
  if (options.open) openBrowser(server.url);
  await untilToldToStop();
  io.note("Stopping...");
  await server.close();
}

export function welcome(config: ServerConfig, server: Pick<RunningServer, "url" | "setupCode">): string {
  const network = lanUrls(config);
  const contained = insideContainer() && !isLoopbackHost(config.host);
  const alone = openUp(config);
  const lines: [string, string][] = [
    ["On this computer", server.url],
    ...network.map((url, index): [string, string] => [index === 0 ? "On your network" : "", url]),
    ...(contained ? [["On your network", "the address of the machine this container runs on"] as [string, string]] : []),
    ...(config.publicBaseUrl === null ? [] : [["Public address", config.publicBaseUrl] as [string, string]]),
    ["Your data", config.demo ? "a temporary folder, deleted when you stop" : config.dataDir]
  ];
  const parts = [`BenchLedger ${config.version} is running${config.demo ? " as a demo" : ""}.`, lines.map(([label, value]) => `  ${label.padEnd(18)}${value}`).join("\n")];
  if (server.setupCode !== null) parts.push(`  Setup code        ${server.setupCode}\n  Open the address above and type this code to finish setting up.`);
  else if (appMaySwitch(config) && !openedInApp(config)) parts.push("  Only this computer can open it. To let your phone and other computers in, go to Settings.");
  else if (alone?.docker === false) parts.push(`  Only this computer can open it. To let your phone and other computers in, stop it and start it with:\n\n    ${alone.command}`);
  parts.push("  Press Ctrl+C to stop.");
  return `\n${parts.join("\n\n")}\n`;
}

function untilToldToStop(): Promise<void> {
  return new Promise((resolve) => {
    let told = false;
    const stop = (): void => {
      // Asked twice: the person does not want to wait.
      if (told) process.exit(1);
      told = true;
      resolve();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
  });
}

async function openBench(config: ServerConfig): Promise<Bench> {
  const limits = { maxFileBytes: config.maxUploadBytes, maxTotalBytes: config.maxStorageBytes };
  if (config.demo) {
    const { openDemo } = await import("@benchledger/core/demo");
    return openDemo(limits);
  }
  try {
    return await Bench.open({ ...limits, dir: config.dataDir });
  } catch (error) {
    throw new CliError(`Could not open the workshop in ${config.dataDir}. ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Starting on a folder from version 0 would show an empty workshop beside the old one. */
function refuseOldFolder(dataDir: string): void {
  if (existsSync(join(dataDir, "benchledger.db")) || !existsSync(join(dataDir, "benchledger.sqlite"))) return;
  throw new CliError(`${dataDir} holds a workshop from an older BenchLedger. Copy it into a new folder first. Nothing in the old one is changed:\n\n  benchledger migrate ${dataDir} --data <new folder>`);
}

/**
 * Some systems let two programs share a port when one answers the whole network and the other only this
 * computer. Then this computer would see another workshop than the phone, so it counts as taken.
 */
function somebodyAnswers(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port, timeout: 500 });
    const say = (answer: boolean) => (): void => {
      socket.destroy();
      resolve(answer);
    };
    socket.once("connect", say(true)).once("error", say(false)).once("timeout", say(false));
  });
}

function explainListen(error: unknown, config: ServerConfig): unknown {
  switch ((error as NodeJS.ErrnoException).code) {
    case "EADDRINUSE":
      return new CliError(`Port ${config.port} is already in use. BenchLedger may be running already: try http://localhost:${config.port}. Or choose another port with --port.`);
    case "EACCES":
      return new CliError(`This computer does not allow port ${config.port}. Choose one above 1023 with --port.`);
    case "EADDRNOTAVAIL":
    case "ENOTFOUND":
      return new CliError(`${config.host} is not an address of this computer. Use 127.0.0.1, or 0.0.0.0 to reach it from other devices.`);
    default:
      return error;
  }
}

function openBrowser(url: string): void {
  const [command, args]: [string, string[]] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  // Without a desktop there is nothing to open, and the address has been printed anyway.
  spawn(command, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
}
