/** What an app can download to connect: the bridge, a one-click extension for Claude Desktop, and the skill. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";
import { TOOLS } from "./tools.js";

/** The same place seen from src/mcp and from dist/mcp. */
const SKILL_FOLDER = fileURLToPath(new URL("../../../../skills/benchledger/", import.meta.url));
/** A fixed date makes the same content the same file every time. */
const ZIP_OPTIONS = { mtime: new Date(2026, 0, 1), level: 9 } as const;

let bridge: string | undefined;

/**
 * bridge.ts as one runnable script. In the module itself nothing starts on
 * import, which is what lets it be tested, so the line that starts it is added here.
 */
export function bridgeScript(): string {
  if (bridge === undefined) {
    const compiled = new URL("./bridge.js", import.meta.url);
    // Running from source there is no compiled copy, but the file only needs its types taken out.
    const code = existsSync(compiled) ? readFileSync(compiled, "utf8") : stripTypeScriptTypes(readFileSync(new URL("./bridge.ts", import.meta.url), "utf8"));
    bridge = `#!/usr/bin/env node\n${code.replace(/^\/\/# sourceMappingURL=.*$/mu, "").trimEnd()}\n\nawait main();\n`;
  }
  return bridge;
}

/** An extension Claude Desktop installs with a double click. It asks for the key and keeps it in the system keychain. */
export function desktopExtension(origin: string, version: string): Uint8Array {
  const manifest = {
    manifest_version: "0.3",
    name: "benchledger",
    display_name: "BenchLedger",
    version,
    description: "Your workshop's memory: stock, machines, projects, prints and lessons.",
    long_description: "Lets Claude read and update your BenchLedger workshop, and attach files from the folders you choose. BenchLedger never buys anything and never controls a machine.",
    author: { name: "BenchLedger contributors" },
    license: "Apache-2.0",
    server: {
      type: "node",
      entry_point: "server/bridge.mjs",
      mcp_config: {
        command: "node",
        // An app puts every folder that was chosen here, each as an argument of its own.
        args: ["${__dirname}/server/bridge.mjs", "--folders", "${user_config.folders}"],
        env: { BENCHLEDGER_URL: "${user_config.url}", BENCHLEDGER_TOKEN: "${user_config.token}" }
      }
    },
    tools: TOOLS.map(({ name, title }) => ({ name, description: title })),
    user_config: {
      url: { type: "string", title: "BenchLedger address", description: "Where you open BenchLedger in a browser.", required: true, default: origin },
      token: { type: "string", title: "Key", description: "Copy it from Connect an assistant in BenchLedger.", required: true, sensitive: true },
      folders: {
        type: "directory", title: "Folders Claude may attach files from", multiple: true, required: false, default: [],
        description: "Choose where your models, slices and photos are. Claude cannot take files from anywhere else. Leave it empty to add files yourself."
      }
    },
    compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: ">=18.0.0" } }
  };
  return zipSync({ "manifest.json": strToU8(`${JSON.stringify(manifest, null, 2)}\n`), "server/bridge.mjs": strToU8(bridgeScript()) }, ZIP_OPTIONS);
}

/** The skill folder as a zip, or null when it was not installed with the server. */
export function skillZip(folder = SKILL_FOLDER): Uint8Array | null {
  if (!existsSync(join(folder, "SKILL.md"))) return null;
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  return zipSync(Object.fromEntries(files.map((path) => [`benchledger/${relative(folder, path).split(sep).join("/")}`, new Uint8Array(readFileSync(path))])), ZIP_OPTIONS);
}
