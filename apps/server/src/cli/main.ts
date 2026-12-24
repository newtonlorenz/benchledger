/** The benchledger command. */
import { parseArgs } from "node:util";
import { BenchError } from "@benchledger/core";
import { ConfigError, loadConfig } from "../config.js";
import type { ServerConfig } from "../config.js";
import { readableSize } from "../http/protect.js";
import { changePassword, createToken, listTokens, revokeToken } from "./access-commands.js";
import { createBackup, restoreBackup } from "./backup.js";
import { CliError, terminal } from "./io.js";
import type { Io } from "./io.js";
import { migrate } from "./migrate.js";
import { serve } from "./serve.js";
import { isZipBackup, restoreZip } from "./zip-backup.js";

export const HELP = `BenchLedger, your workshop's memory

  benchledger [serve]                      Start it, then open the address it prints
      --demo                               Try it with a sample workshop, nothing is kept
      --host 0.0.0.0                       Let other devices on your network open it
      --port 8792                          Use another port
      --open                               Open it in your browser

  benchledger backup <folder>              Copy everything to a new folder, even while it runs
  benchledger restore <backup> <folder>    Put a backup into a new data folder, also the zip
                                           you downloaded in Settings
  benchledger migrate <old data folder>    Bring over a workshop from BenchLedger 0.x
      --dry-run                            Only show what would come over

  benchledger token create <name>          Let an assistant or script connect
      --read-only                          It can look, but not change anything
      --client claude-code                 Which app it is for
      --days 90                            Stop working after this many days
  benchledger token list
  benchledger token revoke <name or code>
  benchledger password reset               Choose a new password if you forgot yours
      --disconnect-all                     Also end every key and connected app

  benchledger version
  benchledger help

  --data <folder> chooses the data folder for any command. It is ~/.benchledger
  unless BENCHLEDGER_DATA_DIR says otherwise.`;

const OPTIONS = {
  demo: { type: "boolean" },
  host: { type: "string" },
  port: { type: "string" },
  data: { type: "string" },
  open: { type: "boolean" },
  "dry-run": { type: "boolean" },
  "read-only": { type: "boolean" },
  client: { type: "string" },
  days: { type: "string" },
  "disconnect-all": { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" }
} as const;

type Options = ReturnType<typeof parse>["values"];
type Option = keyof typeof OPTIONS;

interface Command {
  /** What has to follow the command, in order. */
  takes: string[];
  options?: Option[];
  run(context: { config: ServerConfig; values: string[]; options: Options; io: Io }): Promise<void>;
}

const COMMANDS: Record<string, Command> = {
  serve: {
    takes: [],
    options: ["demo", "host", "port", "open"],
    run: ({ config, options, io }) => serve(config, { open: options.open ?? false }, io)
  },
  backup: {
    takes: ["folder"],
    async run({ config, values, io }) {
      io.note("Copying and checking every file. This can take a while.");
      const result = await createBackup({ dataDir: config.dataDir, destination: values[0]!, version: config.version });
      io.out(`Backed up to ${result.folder}: the database and ${count(result.files, "file")}, ${readableSize(result.bytes)}, all checked.`);
      if (result.damaged.length > 0) io.note(`The contents of ${count(result.damaged.length, "file")} were already missing or damaged in the workshop, so they are not in the backup:\n  ${result.damaged.join("\n  ")}`);
    }
  },
  restore: {
    takes: ["backup", "new data folder"],
    async run({ values, io }) {
      const options = { backup: values[0]!, destination: values[1]! };
      const fromZip = await isZipBackup(options.backup);
      const { folder, files, damaged, removed } = fromZip ? await restoreZip(options) : { ...(await restoreBackup(options)), removed: 0 };
      if (damaged.length > 0) io.note(`The contents of ${count(damaged.length, "file")} are missing from this backup or damaged:\n  ${damaged.join("\n  ")}`);
      if (removed > 0) io.note(`Not in this backup: the contents of ${count(removed, "file")} that had been removed. Undo cannot bring those back.`);
      const signIn = fromZip ? " The backup has no password and no keys in it, so set a password and connect your assistants again." : "";
      io.out(`Restored the database and ${count(files, "file")} to ${folder}, all checked.${signIn} Start it with:\n\n  benchledger --data ${folder}`);
    }
  },
  migrate: {
    takes: ["old data folder"],
    options: ["dry-run"],
    run: ({ config, values, options, io }) => migrate(config, { source: values[0]!, dryRun: options["dry-run"] ?? false }, io)
  },
  "token create": {
    takes: ["name"],
    options: ["read-only", "client", "days"],
    run: ({ config, values, options, io }) =>
      createToken(config.dataDir, { name: values[0]!, client: options.client ?? "other", scope: options["read-only"] ? "read" : "write", days: readDays(options.days) }, io)
  },
  "token list": { takes: [], run: ({ config, io }) => listTokens(config.dataDir, io) },
  "token revoke": { takes: ["name or code"], run: ({ config, values, io }) => revokeToken(config.dataDir, values[0]!, io) },
  "password reset": {
    takes: [],
    options: ["disconnect-all"],
    run: ({ config, options, io }) => changePassword(config.dataDir, { disconnectAll: options["disconnect-all"] ?? false }, io)
  }
};

const GROUPS = new Set(["token", "password"]);

/** Runs one command. Resolves to the exit code. */
export async function main(argv: readonly string[], io: Io = terminal, env: Readonly<Record<string, string | undefined>> = process.env): Promise<number> {
  try {
    const { values: options, positionals } = parse(argv);
    if (options.help || positionals[0] === "help") {
      io.out(HELP);
      return 0;
    }
    if (options.version || positionals[0] === "version") {
      io.out(loadConfig({}).version);
      return 0;
    }
    const words = GROUPS.has(positionals[0] ?? "") ? 2 : 1;
    const name = positionals.slice(0, words).join(" ") || "serve";
    const values = positionals.slice(words);
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (!command) throw new CliError(`There is no command "${name}". See them all with: benchledger help`);
    checkUse(name, command, values, options);
    const config = loadConfig(env, { host: options.host, port: options.port, data: options.data, demo: options.demo });
    await command.run({ config, values, options, io });
    return 0;
  } catch (error) {
    if (error instanceof CliError || error instanceof ConfigError || error instanceof BenchError) io.note(error.message);
    else io.note(`Something went wrong.\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    return 1;
  }
}

function parse(argv: readonly string[]) {
  try {
    return parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true });
  } catch (error) {
    // Node's own message names the option. The rest of it is advice for programmers.
    const reason = (error instanceof Error ? error.message : String(error)).split(/\. (?:To|If|Did)/u, 1)[0]!;
    throw new CliError(`${reason}. See what is possible with: benchledger help`);
  }
}

function checkUse(name: string, command: Command, values: readonly string[], options: Options): void {
  if (values.length !== command.takes.length) {
    throw new CliError(`Use it like this: benchledger ${[name, ...command.takes.map((what) => `<${what}>`)].join(" ")}`);
  }
  const allowed: Option[] = ["data", ...(command.options ?? [])];
  const stray = (Object.keys(options) as Option[]).find((option) => !allowed.includes(option));
  if (stray) throw new CliError(`--${stray} does nothing with "benchledger ${name}". See what is possible with: benchledger help`);
}

function readDays(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^[1-9]\d{0,3}$/u.test(raw)) throw new CliError(`--days should be a whole number of days. It is "${raw}".`);
  return Number(raw);
}

const count = (amount: number, noun: string): string => `${amount} ${noun}${amount === 1 ? "" : "s"}`;
