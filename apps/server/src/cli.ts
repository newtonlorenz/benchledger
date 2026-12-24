#!/usr/bin/env node
/** The benchledger command. */

// Whatever is written here is only for the person who runs it, even inside a folder others can read.
process.umask(0o077);

// Some Node 24 releases announce their SQLite as experimental on every start.
// That says nothing to the person reading the setup code, so only that notice is left out.
const listeners = process.listeners("warning");
process.removeAllListeners("warning");
process.on("warning", (warning) => {
  if (warning.name === "ExperimentalWarning" && warning.message.startsWith("SQLite ")) return;
  for (const listener of listeners) listener.call(process, warning);
});

// Loaded only now, because the notice comes as soon as SQLite is loaded.
const { main } = await import("./cli/main.js");
process.exitCode = await main(process.argv.slice(2));
// Everything is closed by now. If something still keeps the process alive, do not wait for it.
setTimeout(() => process.exit(), 1000).unref();
