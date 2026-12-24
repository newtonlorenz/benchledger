import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bench, Store } from "@benchledger/core";
import { loadConfig } from "../config.js";
import { createTokenService } from "../access/tokens.js";
import { Grants } from "../oauth/grants.js";
import type { Io } from "./io.js";
import { HELP, main } from "./main.js";
import { startServer, welcome } from "./serve.js";
import type { RunningServer } from "./serve.js";

let root: string;
let data: string;
let answers: string[];
let io: Io & { output: string[]; notes: string[] };
const running: RunningServer[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "benchledger-cli-"));
  data = join(root, "data");
  answers = [];
  const [output, notes]: [string[], string[]] = [[], []];
  io = { output, notes, out: (text) => output.push(text), note: (text) => notes.push(text), askSecret: async () => answers.shift() ?? "" };
});
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
  rmSync(root, { recursive: true, force: true });
});

const run = (...argv: string[]): Promise<number> => main(argv, io, { BENCHLEDGER_DATA_DIR: data });
const makeWorkshop = async (): Promise<void> => (await Bench.open({ dir: data, analyse: false })).close();
/** An app the owner connected by signing in, `hoursAgo`, so its short-lived token may be long gone. */
function connectApp(clientName: string, hoursAgo = 0): void {
  const store = new Store(join(data, "benchledger.db"), { now: () => new Date(Date.now() - hoursAgo * 3_600_000) });
  const verifier = "v".repeat(43);
  const grants = new Grants(store, createTokenService(store));
  const code = grants.createCode({
    clientId: "app_1", clientName, kind: "claude", scope: "write", resource: "https://bench.example/mcp", redirectUri: "https://claude.ai/cb",
    codeChallenge: createHash("sha256").update(verifier).digest("base64url")
  });
  expect(grants.redeemCode({ code, clientId: "app_1", verifier, redirectUri: undefined })).not.toBeNull();
  store.close();
}
async function start(env: Record<string, string> = {}): Promise<RunningServer> {
  const server = await startServer(loadConfig({ BENCHLEDGER_DATA_DIR: data, BENCHLEDGER_PORT: "0", ...env }), io);
  running.push(server);
  return server;
}

describe("the command line", () => {
  it("explains itself", async () => {
    expect(await run("help")).toBe(0);
    expect(await run("--help")).toBe(0);
    expect(await run("version")).toBe(0);
    expect(io.output).toEqual([HELP, HELP, loadConfig({}).version]);
  });

  it.each([
    [["make-tea"], /no command "make-tea"/u], [["token"], /no command "token"/u], [["token", "make"], /no command "token make"/u], [["constructor"], /no command/u],
    [["backup"], /Use it like this: benchledger backup <folder>/u], [["backup", "a", "b"], /Use it like this/u],
    [["--colour"], /Unknown option '--colour'\. See what is possible/u], [["--port"], /--port/u],
    [["--port", "x"], /--port should be a number/u], [["token", "list", "--demo"], /--demo does nothing/u], [["token", "create", "x", "--days", "soon"], /--days should be/u]
  ])("answers %j plainly", async (argv, message) => {
    expect(await run(...argv)).toBe(1);
    expect(io.notes.join()).toMatch(message);
    expect(io.notes.join()).not.toMatch(/\bat .+:\d+/u);
  });

  it("does not make a workshop by accident", async () => {
    for (const argv of [["token", "list"], ["token", "create", "x"], ["password", "reset"], ["backup", join(root, "b")]]) expect(await run(...argv)).toBe(1);
    expect(io.notes.join()).toMatch(/There is no workshop in/u);
    expect(existsSync(data)).toBe(false);
  });
});

describe("tokens", () => {
  it("are created, listed and revoked", async () => {
    await makeWorkshop();
    expect(await run("token", "list")).toBe(0);
    expect(io.notes[0]).toMatch(/Nothing is connected yet/u);
    expect(await run("token", "create", "Claude Code", "--client", "claude-code")).toBe(0);
    // Only the secret is on the output, so a script can use it directly.
    expect(io.output).toEqual([expect.stringMatching(/^bl_[\w-]{43}$/u)]);
    expect(await run("token", "create", "Watcher", "--read-only", "--days", "30")).toBe(0);
    expect(io.notes.at(-1)).toMatch(/^Watcher \(K-2\) can read until \d{4}-\d{2}-\d{2}\. This is shown only once:$/u);

    const store = new Store(join(data, "benchledger.db"));
    expect(createTokenService(store).verifyBearer(`Bearer ${io.output[0]}`)).toMatchObject({ actor: { kind: "agent", name: "Claude Code" }, scope: "write" });
    store.close();

    io.output.length = 0;
    await run("token", "list");
    expect(io.output).toEqual(["K-2  Watcher      read            never used", expect.stringMatching(/^K-1  Claude Code  read and write  last used \d{4}/u)]);
    expect(await run("token", "revoke", "claude code")).toBe(0);
    expect(io.output.at(-1)).toBe("Claude Code (K-1) can no longer connect.");
    expect(await run("token", "revoke", "K-1")).toBe(1);
    await run("token", "create", "Watcher");
    expect(await run("token", "revoke", "Watcher")).toBe(1);
    expect(io.notes.at(-1)).toMatch(/Use a code instead: K-3, K-2/u);
  });

  it("include apps that were connected by signing in", async () => {
    await makeWorkshop();
    connectApp("Claude", 2);
    expect(await run("token", "list")).toBe(0);
    expect(io.output).toEqual([expect.stringMatching(/^[0-9a-f]{12}  Claude  read and write  last used \d{4}-\d{2}-\d{2}$/u)]);
    expect(await run("token", "revoke", io.output[0]!.slice(0, 12))).toBe(0);
    expect(io.output.at(-1)).toMatch(/^Claude \([0-9a-f]{12}\) can no longer connect\.$/u);
    await run("token", "list");
    expect(io.notes.at(-1)).toMatch(/Nothing is connected yet/u);
  });
});

describe("password reset", () => {
  it("changes the password of a running workshop", async () => {
    const server = await start();
    answers = ["three quiet spools", "three quiet spools"];
    expect(await run("password", "reset")).toBe(0);
    const post = (path: string, body: unknown) => fetch(`${server.url.replace("localhost", "127.0.0.1")}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-benchledger": "1" }, body: JSON.stringify(body) });
    expect((await post("/api/ops/workshop_overview", {})).status).toBe(401);
    expect((await post("/api/session", { password: "three quiet spools" })).status).toBe(200);
  });

  it("says who can still connect, and ends that when asked", async () => {
    await makeWorkshop();
    answers = Array.from({ length: 6 }, () => "three quiet spools");
    await run("password", "reset");
    expect(io.output).toEqual(["The password has been changed. Sign in again on every device."]);
    io.output.length = 0;
    await run("token", "create", "Watcher", "--read-only");
    connectApp("Claude", 2);
    io.output.length = 0;
    expect(await run("password", "reset")).toBe(0);
    const said = io.output.join("\n");
    expect(said).toContain("1 key and 1 app can still connect without the password:");
    expect(said).toMatch(/K-1 +Watcher +read +never used/u);
    expect(said).toMatch(/Claude +read and write +last used/u);
    expect(said).toContain("benchledger password reset --disconnect-all");
    io.output.length = 0;
    expect(await run("password", "reset", "--disconnect-all")).toBe(0);
    expect(io.output.join("\n")).toContain("1 key and 1 app were disconnected.");
    await run("token", "list");
    expect(io.notes.at(-1)).toMatch(/Nothing is connected yet/u);
  });

  it("changes nothing when it was not typed well", async () => {
    await makeWorkshop();
    answers = ["short"];
    expect(await run("password", "reset")).toBe(1);
    answers = ["three quiet spools", "three quiet spool"];
    expect(await run("password", "reset")).toBe(1);
    expect(io.notes).toEqual([expect.stringMatching(/at least 10/u), expect.stringMatching(/not the same/u)]);
  });
});

describe("backup and restore", () => {
  it("bring a workshop to a new folder", async () => {
    await makeWorkshop();
    expect(await run("backup", join(root, "copy"))).toBe(0);
    expect(io.output[0]).toMatch(/^Backed up to .+copy: the database and 0 files, \d+ KB, all checked\.$/u);
    expect(await run("restore", join(root, "copy"), join(root, "new"))).toBe(0);
    expect(existsSync(join(root, "new", "benchledger.db"))).toBe(true);
    expect(await run("restore", join(root, "copy"), join(root, "new"))).toBe(1);
  });
});

describe("serving", () => {
  it("starts with nothing set up, remembers its data, and stops cleanly", async () => {
    const server = await start();
    expect(server.setupCode).toBeNull();
    const base = server.url.replace("localhost", "127.0.0.1");
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true, app: "BenchLedger" });
    const stream = await fetch(`${base}/api/events`);
    const started = performance.now();
    await running.pop()!.close();
    expect(performance.now() - started).toBeLessThan(2500);
    await stream.text().catch(() => "");
    await expect(fetch(`${base}/health`)).rejects.toThrow();
    expect(readdirSync(data).sort()).toEqual(["backups", "benchledger.db", "files", "session.key"]);
    expect(readdirSync(join(data, "backups"))).toHaveLength(1);
  });

  it("prints a setup code when others can reach it", async () => {
    const config = loadConfig({ BENCHLEDGER_DATA_DIR: data, BENCHLEDGER_PORT: "0", BENCHLEDGER_HOST: "0.0.0.0" });
    const server = await startServer(config, io);
    running.push(server);
    const text = welcome(config, server);
    expect(text).toContain(`On this computer  http://localhost:${config.port}`);
    expect(text).toContain(`Setup code        ${server.setupCode}`);
    expect(config.port).toBeGreaterThan(0);
  });

  it("says how to open it from a phone when only this computer can", () => {
    const said = (env: Record<string, string>): string => welcome(loadConfig(env), { url: "http://localhost:8792", setupCode: null });
    expect(said({})).toContain("To let your phone and other computers in, go to Settings.");
    expect(said({ BENCHLEDGER_HOST: "127.0.0.1" })).toMatch(/--host 0\.0\.0\.0/u);
  });

  describe("after other computers were let in from the app", () => {
    const PASSWORD = "three quiet spools";
    const post = (server: RunningServer, path: string, body: unknown, cookie = "") => fetch(`${server.url.replace("localhost", "127.0.0.1")}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-benchledger": "1", cookie }, body: JSON.stringify(body) });
    const signIn = async (server: RunningServer): Promise<string> => (await post(server, "/api/session", { password: PASSWORD })).headers.getSetCookie()[0]!.split(";", 1)[0]!;
    /** Starts the same folder again, and says where it listens then. */
    async function again(env: Record<string, string> = {}): Promise<{ server: RunningServer; host: string }> {
      const config = loadConfig({ BENCHLEDGER_DATA_DIR: data, BENCHLEDGER_PORT: "0", ...env });
      const server = await startServer(config, io);
      running.push(server);
      return { server, host: config.host };
    }
    const stop = (): Promise<void> => running.pop()!.close();
    async function letIn(): Promise<void> {
      const { server } = await again();
      expect((await post(server, "/api/network", { open: true, password: PASSWORD })).status).toBe(200);
      await stop();
    }

    it("holds after a restart, until somebody switches it off", async () => {
      await letIn();
      const { server, host } = await again();
      expect(host).toBe("0.0.0.0");
      expect((await post(server, "/api/ops/workshop_overview", {})).status).toBe(401);
      expect((await post(server, "/api/network", { open: false }, await signIn(server))).status).toBe(200);
      await stop();
      expect((await again()).host).toBe("127.0.0.1");
    });

    it("gives way to an address on the command line", async () => {
      await letIn();
      expect((await again({ BENCHLEDGER_HOST: "127.0.0.1" })).host).toBe("127.0.0.1");
      await stop();
      expect((await again()).host).toBe("0.0.0.0");
    });

    it("is over when the password is gone, and a new password does not open it again", async () => {
      await letIn();
      const store = new Store(join(data, "benchledger.db"));
      store.db.run("DELETE FROM settings WHERE key = 'access'");
      store.close();
      const { server, host } = await again();
      expect(host).toBe("127.0.0.1");
      await post(server, "/api/access", { mode: "password", password: PASSWORD });
      await stop();
      expect((await again()).host).toBe("127.0.0.1");
    });

    it("is over when the password was removed while nobody else could get in, also with a new password", async () => {
      await letIn();
      const { server } = await again({ BENCHLEDGER_HOST: "127.0.0.1" });
      expect((await post(server, "/api/access", { mode: "open", currentPassword: PASSWORD }, await signIn(server))).status).toBe(200);
      expect((await post(server, "/api/access", { mode: "password", password: "another long one" })).status).toBe(200);
      await stop();
      expect((await again()).host).toBe("127.0.0.1");
    });

    it("does not travel with a backup from the app", async () => {
      await letIn();
      const { server } = await again();
      const zip = join(root, "backup.zip");
      writeFileSync(zip, Buffer.from(await (await fetch(`${server.url.replace("localhost", "127.0.0.1")}/api/export`, { headers: { cookie: await signIn(server) } })).arrayBuffer()));
      await stop();
      data = join(root, "restored");
      expect(await run("restore", zip, data)).toBe(0);
      expect((await again()).host).toBe("127.0.0.1");
    });
  });

  it("keeps nothing of a demo", async () => {
    const server = await startServer({ ...loadConfig({ BENCHLEDGER_DATA_DIR: data }, { demo: true, port: "0" }) }, io);
    running.push(server);
    const status = await (await fetch(`${server.url.replace("localhost", "127.0.0.1")}/api/status`)).json();
    expect(status).toMatchObject({ demo: true, access: { mode: "open" } });
    expect(existsSync(data)).toBe(false);
    // It draws and reads two dozen files, which takes a busy small computer more than a minute.
  }, 300_000);

  it("does not share a port with a program that answers the whole network", async () => {
    const taken = createNetServer().listen(0, "0.0.0.0");
    await new Promise((resolve) => taken.once("listening", resolve));
    const { port } = taken.address() as AddressInfo;
    await expect(start({ BENCHLEDGER_PORT: String(port) })).rejects.toThrow(`Port ${port} is already in use`);
    taken.close();
  });

  it("explains a port that is taken and an address that is not here", async () => {
    const taken = createNetServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => taken.once("listening", resolve));
    const { port } = taken.address() as AddressInfo;
    await expect(start({ BENCHLEDGER_PORT: String(port) })).rejects.toThrow(`Port ${port} is already in use`);
    taken.close();
    await expect(start({ BENCHLEDGER_HOST: "192.0.2.1" })).rejects.toThrow(/is not an address of this computer/u);
  });

  it("does not start an empty workshop on top of an old one", async () => {
    mkdirSync(data);
    writeFileSync(join(data, "benchledger.sqlite"), "old");
    await expect(start()).rejects.toThrow(/benchledger migrate/u);
    expect(readdirSync(data)).toEqual(["benchledger.sqlite"]);
  });

  it("explains a data folder it cannot open", async () => {
    mkdirSync(data);
    writeFileSync(join(data, "benchledger.db"), "this is not a database, but it is long enough to be read as one".repeat(20));
    await expect(start()).rejects.toThrow(/Could not open the workshop in .+not a database/u);
  });
});
