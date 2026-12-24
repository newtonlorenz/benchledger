/**
 * Everything for working on BenchLedger, with one command: npm run dev
 *
 * Rebuilds the core and the server when a file changes, restarts the server, and
 * serves the web app with instant updates. Uses its own workshop in data/dev
 * unless BENCHLEDGER_DATA_DIR says otherwise. Extra options go to the server:
 * npm run dev -- --demo
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const tsc = join(root, "node_modules/typescript/bin/tsc");
const vite = join(root, "node_modules/vite/bin/vite.js");
const port = process.env.BENCHLEDGER_PORT ?? "8792";
const env = { ...process.env, BENCHLEDGER_PORT: port, BENCHLEDGER_DATA_DIR: process.env.BENCHLEDGER_DATA_DIR ?? join(root, "data/dev"), BENCHLEDGER_DEV_SERVER: `http://127.0.0.1:${port}` };

const node = (args, options = {}) => spawn(process.execPath, args, { cwd: root, env, stdio: "inherit", ...options });

const build = (workspace) =>
  new Promise((resolve, reject) => {
    node([tsc, "-p", `${workspace}/tsconfig.build.json`]).on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${workspace} does not build yet. Fix the errors above, then run this again.`))));
  });

try {
  await build("packages/core");
  await build("apps/server");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const children = [
  node([tsc, "-p", "packages/core/tsconfig.build.json", "--watch", "--preserveWatchOutput"]),
  node([tsc, "-p", "apps/server/tsconfig.build.json", "--watch", "--preserveWatchOutput"]),
  node(["--watch", "--watch-preserve-output", "apps/server/dist/cli.js", "serve", ...process.argv.slice(2)]),
  node([vite], { cwd: join(root, "apps/web") })
];

let stopping = false;
const stop = (code) => {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
};
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
// One of them ending on its own means the set is incomplete, so end them all.
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
