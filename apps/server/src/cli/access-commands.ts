/** Keys, connected apps and the password, managed at the computer the workshop lives on. Safe while the server runs. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Store } from "@benchledger/core";
import { resetPassword } from "../access/access.js";
import { connections } from "../access/connections.js";
import type { Connections } from "../access/connections.js";
import { checkNewPassword } from "../access/password.js";
import { createTokenService } from "../access/tokens.js";
import type { Scope, TokenRecord } from "../access/types.js";
import { CliError } from "./io.js";
import type { Io } from "./io.js";

async function withStore<T>(dataDir: string, work: (store: Store) => T | Promise<T>): Promise<T> {
  const path = join(dataDir, "benchledger.db");
  if (!existsSync(path)) throw new CliError(`There is no workshop in ${dataDir}. Start BenchLedger once, or say where it is with --data <folder>.`);
  const store = new Store(path);
  try {
    return await work(store);
  } finally {
    store.close();
  }
}

export function createToken(dataDir: string, input: { name: string; client: string; scope: Scope; days: number | undefined }, io: Io): Promise<void> {
  return withStore(dataDir, (store) => {
    const { secret, token } = createTokenService(store).create({
      name: input.name, client: input.client, scope: input.scope, ...(input.days === undefined ? {} : { expiresIn: input.days * 86_400 })
    });
    io.note(`${token.name} (${token.id}) can ${token.scope === "read" ? "read" : "read and write"}${token.expiresAt === null ? "" : ` until ${token.expiresAt.slice(0, 10)}`}. This is shown only once:`);
    io.out(secret);
  });
}

export function listTokens(dataDir: string, io: Io): Promise<void> {
  return withStore(dataDir, (store) => {
    const connected = connectionsOf(store).list();
    if (connected.length === 0) io.note("Nothing is connected yet. Add one with: benchledger token create \"Claude Code\"");
    for (const line of table(connected)) io.out(line);
  });
}

const connectionsOf = (store: Store): Connections => connections(store, createTokenService(store));

function table(connected: readonly TokenRecord[]): string[] {
  const rows = connected.map((one) => [one.id, one.name, one.scope === "read" ? "read" : "read and write", one.lastUsedAt === null ? "never used" : `last used ${one.lastUsedAt.slice(0, 10)}`]);
  const widths = [0, 1, 2].map((column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ").trimEnd());
}

export function revokeToken(dataDir: string, wanted: string, io: Io): Promise<void> {
  return withStore(dataDir, (store) => {
    const all = connectionsOf(store);
    const { id, name } = find(all.list(), wanted);
    all.end(id);
    io.out(`${name} (${id}) can no longer connect.`);
  });
}

function find(connected: readonly TokenRecord[], wanted: string): TokenRecord {
  const matches = connected.filter(({ id, name }) => id.toLowerCase() === wanted.toLowerCase() || name.toLowerCase() === wanted.toLowerCase());
  if (matches.length > 1) throw new CliError(`Several connections are called ${wanted}. Use a code instead: ${matches.map(({ id }) => id).join(", ")}`);
  const [match] = matches;
  if (!match) throw new CliError(`Nothing is connected as ${wanted}. See them all with: benchledger token list`);
  return match;
}

export function changePassword(dataDir: string, { disconnectAll }: { disconnectAll: boolean }, io: Io): Promise<void> {
  return withStore(dataDir, async (store) => {
    const password = checkNewPassword(await io.askSecret("New password: "));
    if ((await io.askSecret("Type it again: ")) !== password) throw new CliError("The two passwords are not the same. Nothing was changed.");
    await resetPassword(store, password);
    io.out("The password has been changed. Sign in again on every device.");
    const all = connectionsOf(store);
    const connected = all.list();
    if (disconnectAll) all.endAll();
    if (connected.length === 0) return;
    if (disconnectAll) io.out(`${howMany(connected)} ${connected.length === 1 ? "was" : "were"} disconnected. Connect the ones you use again on the Connect page.`);
    else {
      io.out(`\n${howMany(connected)} can still connect without the password:\n\n  ${table(connected).join("\n  ")}\n`);
      io.out("End one you do not know with: benchledger token revoke <name or code>\nEnd them all with: benchledger password reset --disconnect-all");
    }
  });
}

function howMany(connected: readonly TokenRecord[]): string {
  const keys = connected.filter(({ via }) => via === "token").length;
  const apps = connected.length - keys;
  return [[keys, "key"], [apps, "app"]].filter(([amount]) => amount !== 0).map(([amount, noun]) => `${amount} ${noun}${amount === 1 ? "" : "s"}`).join(" and ");
}
