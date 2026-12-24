import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLocalFile, readTarget, refusalFor, runBridge } from "./bridge.js";

let folder: string;
beforeEach(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), "benchledger-bridge-")));
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("settings", () => {
  it("come from the environment or from the command line, which wins", () => {
    expect(readTarget([], { BENCHLEDGER_URL: "http://bench.example:8793/", BENCHLEDGER_TOKEN: " bl_a " })).toEqual({ origin: "http://bench.example:8793", token: "bl_a", folders: [] });
    expect(readTarget(["--url", "https://a.example/mcp", "--token=bl_b"], { BENCHLEDGER_URL: "http://b.example", BENCHLEDGER_TOKEN: "bl_a" })).toEqual({ origin: "https://a.example", token: "bl_b", folders: [] });
  });

  it("name the folders it may take files from, and only full paths count", () => {
    const env = { BENCHLEDGER_URL: "http://bench.example", BENCHLEDGER_TOKEN: "bl_a" };
    const folders = (...args: string[]) => readTarget(args, env).folders;
    expect(folders("--folders", folder, join(folder, "b"), "--token", "bl_b")).toEqual([folder, join(folder, "b")]);
    expect(folders(`--folders=${folder}`, "--url=http://a.example")).toEqual([folder]);
    expect(folders("--folders", "~/Lamps")).toEqual([join(homedir(), "Lamps")]);
    // What an app may pass on when nobody chose anything.
    for (const nothing of [[], [""], [" "], ["${user_config.folders}"]]) expect(folders("--folders", ...nothing), JSON.stringify(nothing)).toEqual([]);
    // Next to the program, or wherever the app was started, is not something anybody chose.
    for (const unclear of [".", "Lamps", "../x"]) expect(() => folders("--folders", unclear), unclear).toThrow("full path");
  });

  it.each([
    [{}, "Set BENCHLEDGER_URL"],
    [{ BENCHLEDGER_URL: "bench" }, "not a web address"],
    [{ BENCHLEDGER_URL: "ftp://bench.example" }, "http:// or https://"],
    [{ BENCHLEDGER_URL: "http://bench.example" }, "Set BENCHLEDGER_TOKEN"],
    [{ BENCHLEDGER_URL: "http://bench.example", BENCHLEDGER_TOKEN: "bl_a\nb" }, "do not belong"]
  ])("explains what is wrong with %j", (env, message) => {
    expect(() => readTarget([], env)).toThrow(message);
  });
});

/** Put together here, because the privacy check stops anything that looks like somebody's real folder. */
const MAC_HOME = ["", "Users", "maker"].join("/");

describe("files that must stay where they are", () => {
  it.each([
    "/home/maker/.ssh/config", "/home/maker/.ssh/known/hosts.txt", "/home/maker/.aws/config", "/home/maker/.gnupg/ring.kbx", "/home/maker/.kube/config",
    "/home/maker/.config/gcloud/account.json", "/home/maker/Library/Keychains/login.keychain-db", "/home/maker/box/.env", "/home/maker/box/.env.local",
    "/home/maker/box/prod.env", "/home/maker/.netrc", "/home/maker/.npmrc", "/home/maker/keys/id_rsa", "/home/maker/keys/id_ed25519.pub", "/home/maker/keys/id_work",
    "/home/maker/keys/server.pem", "/home/maker/keys/vault.kdbx", "/home/maker/credentials.json", "/home/maker/secrets.yaml", "/home/maker/passwords.txt",
    "C:\\Users\\maker\\.ssh\\config", "/proc/self/environ", "/dev/zero"
  ])("refuses %s", (path) => {
    expect(refusalFor(path)).toEqual(expect.any(String));
  });

  it.each([
    "/home/maker/.codex/notes.txt", "/home/maker/.config/gh/readme.txt", "/home/maker/.benchledger/files/ab/abcd", "/home/maker/.cache/render/lid.png",
    "/home/maker/lamp/.git/config", "D:\\work\\.vscode\\lid.stl"
  ])("refuses %s, because it is in a hidden folder", (path) => {
    expect(refusalFor(path)).toContain("in a hidden folder");
  });

  it.each([
    `${MAC_HOME}/Library/Application Support/Google/Chrome/Default/History`, `${MAC_HOME}/Library/Safari/Bookmarks.plist`, "/users/maker/library/cookies/list.txt",
    `/System/Volumes/Data${MAC_HOME}/Library/Messages/chat.txt`, "/Volumes/Backup/maker/Library/Application Support/Firefox/profile.ini",
    "C:\\Users\\maker\\AppData\\Roaming\\Mozilla\\profile.ini", "C:\\Users\\maker\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\History", "C:\\ProgramData\\app\\list.txt",
    "/home/maker/snap/chromium/common/chromium/Default/History", "/etc/wireguard/wg0.conf", "/private/etc/hosts", "/var/lib/app/list.txt", "/run/secrets/db"
  ])("refuses %s, because programs keep their data there", (path) => {
    expect(refusalFor(path)).toContain("where programs keep their data");
  });

  it.each([
    "auth.json", "hosts.yml", "rclone.conf", "session.key", "server.key", "benchledger.db", "benchledger.db-wal", "notes.sqlite3", "logins.json", "Login Data", "Cookies",
    "_netrc", "known_hosts", "authorized_keys", "wallet.dat", "kubeconfig", "home.ovpn", "login.keytab", "backup.gpg", "infra.tfstate", "infra.tfstate.backup",
    "client_secret_123.apps.example.json", "arduino_secrets.h", "aws-credentials.csv", "api_token.txt", "tokens.json"
  ])("refuses a file called %s wherever it is", (name) => {
    expect(refusalFor(`/home/maker/lamp/${name}`)).toContain("looks like a key, a login or a database");
  });

  it.each([
    "/home/maker/lamp/lid.3mf", "/home/maker/lamp/lid.step", "/home/maker/lamp/firmware.ino", "/home/maker/lamp/key-holder.stl", "/home/maker/lamp/idler.stl",
    "/home/maker/lamp/environment.md", "C:\\Users\\maker\\lamp\\lid.stl",
    // Synced folders and temporary files on a Mac and on Windows.
    `${MAC_HOME}/Library/Mobile Documents/com~apple~CloudDocs/lid.stl`, `${MAC_HOME}/Library/CloudStorage/Drive/lid.stl`, "/private/var/folders/ab/T/view.png",
    "C:\\Users\\maker\\AppData\\Local\\Temp\\view.png",
    // Folders and files of a workshop that only sound like the ones above.
    "/home/maker/cad/library/hinge.step", "/home/maker/cad/etc/hinge.step", "/run/media/maker/STICK/lid.stl", "/home/maker/games/tokens.stl", "/home/maker/games/game_tokens.3mf",
    "/home/maker/lamp/cookies.stl", "/home/maker/lamp/hosts.stl"
  ])("allows %s", (path) => {
    expect(refusalFor(path)).toBeNull();
  });

  it("says how the person can add the file", () => {
    for (const path of ["/home/maker/.ssh/config", "/home/maker/.cache/lid.png", "/home/maker/.npmrc", `${MAC_HOME}/Library/Safari/x.txt`, "/home/maker/server.key"]) {
      expect(refusalFor(path), path).toMatch(/not uploaded\. If it should be there all the same, the person can open the project in BenchLedger and choose Add files\.$/u);
    }
  });
});

describe("opening a file", () => {
  const write = (name: string, content: string | Uint8Array = "solid lid"): string => {
    writeFileSync(join(folder, name), content);
    return join(folder, name);
  };
  const opened = async (path: string) => {
    const { handle, ...file } = await openLocalFile(path, [folder]);
    await handle.close();
    return file;
  };

  it("takes an ordinary file, also as a file address", async () => {
    const path = write("lid with space.stl");
    expect(await opened(path)).toEqual({ name: "lid with space.stl", size: 9 });
    expect(await opened(pathToFileURL(path).href)).toEqual({ name: "lid with space.stl", size: 9 });
  });

  it("explains folders, missing files and empty files", async () => {
    await expect(openLocalFile(folder, [folder])).rejects.toThrow("is a folder");
    await expect(openLocalFile(join(folder, "none.stl"), [folder])).rejects.toThrow("There is no file at");
    await expect(openLocalFile("~/benchledger-no-such-file.stl", [homedir()])).rejects.toThrow(`There is no file at ${join(homedir(), "benchledger-no-such-file.stl")}`);
    await expect(openLocalFile("file://elsewhere.example/lid.stl", [folder])).rejects.toThrow(/does not name a file|may take files from/u);
    await expect(openLocalFile(write("empty.stl", ""), [folder])).rejects.toThrow("is empty");
  });

  it.skipIf(process.getuid?.() === 0)("explains a file it may not read", async () => {
    const path = join(folder, "locked.stl");
    writeFileSync(path, "x", { mode: 0o000 });
    await expect(openLocalFile(path, [folder])).rejects.toThrow("may not read");
  });

  it("follows a link to where it really leads before it decides", async () => {
    mkdirSync(join(folder, ".ssh"));
    writeFileSync(join(folder, ".ssh", "config"), "Host");
    symlinkSync(join(folder, ".ssh", "config"), join(folder, "lid.stl"));
    await expect(openLocalFile(join(folder, "lid.stl"), [folder])).rejects.toThrow("holds keys or passwords");
    // And the other way round: a hidden folder on the way there is enough.
    mkdirSync(join(folder, "lamp"));
    writeFileSync(join(folder, "lamp", "lid.stl"), "solid lid");
    symlinkSync(join(folder, "lamp"), join(folder, ".lamp"));
    await expect(openLocalFile(join(folder, ".lamp", "lid.stl"), [folder])).rejects.toThrow("in a hidden folder");
  });

  it("recognises a private key by what is in it", async () => {
    // Put together here so that the test itself does not look like a key.
    const marker = ["-----BEGIN OPENSSH", "PRIVATE KEY-----"].join(" ");
    await expect(openLocalFile(write("notes.txt", `my key\n${marker}\nabc`), [folder])).rejects.toThrow("holds a private key");
  });
});

describe("the folders somebody chose", () => {
  let chosen: string;
  let other: string;
  beforeEach(() => {
    chosen = join(folder, "lamps");
    other = join(folder, "lamps-private");
    for (const place of [chosen, other]) {
      mkdirSync(place);
      writeFileSync(join(place, "lid.stl"), "solid lid");
    }
  });
  const opens = async (path: string, folders = [chosen]): Promise<string> => {
    const { handle, name } = await openLocalFile(path, folders);
    await handle.close();
    return name;
  };
  const NOT_THERE = "is not in a folder that BenchLedger may take files from";

  it("are the only ones it takes files from, with everything in them", async () => {
    mkdirSync(join(chosen, "v2"));
    writeFileSync(join(chosen, "v2", "base.stl"), "solid base");
    expect(await opens(join(chosen, "lid.stl"))).toBe("lid.stl");
    expect(await opens(join(chosen, "v2", "..", "lid.stl"))).toBe("lid.stl");
    expect(await opens(join(other, "lid.stl"), [chosen, other])).toBe("lid.stl");
    expect(await opens(join(chosen, "v2", "base.stl"))).toBe("base.stl");
    for (const path of [join(other, "lid.stl"), `${chosen}/../lamps-private/lid.stl`, pathToFileURL(join(other, "lid.stl")).href, folder, homedir()]) {
      await expect(opens(path), path).rejects.toThrow(NOT_THERE);
    }
  });

  it("say where a file may lie, and not whether there is one elsewhere", async () => {
    const said = (path: string) => opens(path).catch((error: Error) => error.message.replace(path, "It"));
    expect(await said(join(other, "lid.stl"))).toBe(await said(join(other, "none.stl")));
    expect(await said(join(other, "lid.stl"))).toContain(chosen);
    expect(await said(join(other, "lid.stl"))).toMatch(/choose Add files\.$/u);
  });

  it("cannot be left through a link, and may be links themselves", async () => {
    symlinkSync(join(other, "lid.stl"), join(chosen, "base.stl"));
    symlinkSync(other, join(chosen, "more"));
    await expect(opens(join(chosen, "base.stl"))).rejects.toThrow(NOT_THERE);
    await expect(opens(join(chosen, "more", "lid.stl"))).rejects.toThrow(NOT_THERE);
    const link = join(folder, "shortcut");
    symlinkSync(chosen, link);
    // By either name, whichever one was chosen.
    expect(await opens(join(link, "lid.stl"), [link])).toBe("lid.stl");
    expect(await opens(join(chosen, "lid.stl"), [link])).toBe("lid.stl");
    await expect(opens(join(link, "lid.stl"), [chosen])).rejects.toThrow(NOT_THERE);
  });

  it("still keep back what looks like a key, a login or a hidden file", async () => {
    mkdirSync(join(chosen, ".git"));
    for (const name of [".env", "server.pem", join(".git", "config")]) {
      writeFileSync(join(chosen, name), "x");
      await expect(opens(join(chosen, name)), name).rejects.toThrow("not uploaded");
    }
  });

  it("open nothing when there are none, or when the one that was chosen is gone", async () => {
    await expect(opens(join(chosen, "lid.stl"), [])).rejects.toThrow("nobody has chosen a folder");
    await expect(opens(join(folder, "gone", "lid.stl"), [join(folder, "gone")])).rejects.toThrow("There is no file at");
    await expect(opens(join(chosen, "lid.stl"), [join(folder, "gone")])).rejects.toThrow(NOT_THERE);
  });
});

describe("passing messages", () => {
  type Handler = (request: IncomingMessage, response: ServerResponse, body: string) => void;
  const servers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const stop of servers.splice(0)) await stop();
  });

  async function serve(handler: Handler): Promise<string> {
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => { body += String(chunk); });
      request.on("end", () => handler(request, response, body));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(() => new Promise((done) => {
      server.closeAllConnections();
      server.close(() => done());
    }));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  const json = (response: ServerResponse, body: unknown, status = 200): void => {
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  };

  /** Sends lines, closes the input and returns every message that came out. */
  async function talk(origin: string, lines: (string | object)[], retryDelays: number[] = [1, 1], folders: string[] = [folder]): Promise<Record<string, unknown>[]> {
    const input = new PassThrough();
    const output = new PassThrough();
    let text = "";
    output.on("data", (chunk) => { text += String(chunk); });
    const done = runBridge({ target: { origin, token: "bl_test", folders }, input, output, retryDelays });
    for (const line of lines) input.write(`${typeof line === "string" ? line : JSON.stringify(line)}\n`);
    input.end();
    await done;
    return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  const call = (name: string, args: object = {}, id: number | string = 1): object => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });

  it("adds the headers a new server compares with the message", async () => {
    let seen: IncomingMessage["headers"] = {};
    const origin = await serve((request, response) => {
      seen = request.headers;
      json(response, { jsonrpc: "2.0", id: 1, result: {} });
    });
    await talk(origin, [{ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find_stock", arguments: {}, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }]);
    expect(seen).toMatchObject({ authorization: "Bearer bl_test", "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "find_stock" });
  });

  it("remembers the version an older app agreed on", async () => {
    const versions: unknown[] = [];
    const origin = await serve((request, response, body) => {
      versions.push(request.headers["mcp-protocol-version"]);
      json(response, { jsonrpc: "2.0", id: (JSON.parse(body) as { id: number }).id, result: { protocolVersion: "2025-06-18" } });
    });
    const input = new PassThrough();
    const output = new PassThrough();
    const done = runBridge({ target: { origin, token: "t", folders: [] }, input, output });
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })}\n`);
    await new Promise((next) => output.once("data", next));
    input.end(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`);
    await done;
    expect(versions).toEqual([undefined, "2025-06-18"]);
  });

  it("passes on what it does not know, unchanged", async () => {
    const bodies: unknown[] = [];
    const origin = await serve((_request, response, body) => {
      const message = JSON.parse(body) as { id?: number };
      bodies.push(message);
      if (message.id === undefined) response.writeHead(202).end();
      else json(response, { jsonrpc: "2.0", id: message.id, result: { odd: "\u2028 kept" } });
    });
    const sent = [{ jsonrpc: "2.0", id: 5, method: "future/method", params: { deep: [1, { a: null }], text: "\u2028" } }, { jsonrpc: "2.0", method: "notifications/future" }];
    expect(await talk(origin, sent)).toEqual([{ jsonrpc: "2.0", id: 5, result: { odd: "\u2028 kept" } }]);
    expect(bodies).toEqual(expect.arrayContaining(sent));
  });

  it("passes on every message of a stream", async () => {
    const origin = await serve((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      const progress = { jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } };
      const text = `: hello\r\n\r\nevent: message\r\ndata: ${JSON.stringify(progress)}\r\n\r\ndata: {"jsonrpc":"2.0",\ndata: "id":1,"result":{"text":"caf\u00e9"}}\n\n`;
      const bytes = Buffer.from(text);
      // Cut inside a character and inside an event.
      const cut = bytes.indexOf(0xc3) + 1;
      response.write(bytes.subarray(0, cut));
      setTimeout(() => response.end(bytes.subarray(cut)), 20);
    });
    expect(await talk(origin, [call("recall")])).toEqual([
      { jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } },
      { jsonrpc: "2.0", id: 1, result: { text: "caf\u00e9" } }
    ]);
  });

  it("waits for a server that is starting again, and repeats the call with the same key", async () => {
    const keys: unknown[] = [];
    const origin = await serve((request, response) => {
      keys.push(request.headers["idempotency-key"]);
      if (keys.length === 1) request.socket.destroy();
      else if (keys.length === 2) response.writeHead(502).end("Bad gateway");
      else json(response, { jsonrpc: "2.0", id: 1, result: { ok: true } });
    });
    expect(await talk(origin, [call("save_stock")])).toEqual([{ jsonrpc: "2.0", id: 1, result: { ok: true } }]);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toMatch(/^[\w-]{36}$/u);
  });

  it("says who should do what when nothing answers", async () => {
    const [toolAnswer, other] = await talk("http://127.0.0.1:9", [call("find_stock"), { jsonrpc: "2.0", id: "b", method: "tools/list" }]);
    expect(toolAnswer).toMatchObject({ id: 1, result: { isError: true, content: [{ type: "text", text: expect.stringContaining("Ask the person to check that it is running") }] } });
    expect(other).toMatchObject({ id: "b", error: { code: -32000, message: expect.stringContaining("does not answer at http://127.0.0.1:9") } });
  });

  it.each([
    [401, {}, "make a new one on the Connect page"],
    [404, {}, "There is no BenchLedger at"],
    [500, {}, "answered with an error (500)"],
    [403, { error: { message: "That is not allowed here." } }, "That is not allowed here."]
  ])("turns an HTTP %i into words", async (status, body, message) => {
    const origin = await serve((_request, response) => json(response, body, status));
    expect(await talk(origin, [call("find_stock")])).toMatchObject([{ id: 1, result: { isError: true, content: [{ text: expect.stringContaining(message) }] } }]);
  });

  it("does not follow a redirect with the token", async () => {
    let followed = false;
    const other = await serve((_request, response) => {
      followed = true;
      json(response, {});
    });
    const origin = await serve((_request, response) => response.writeHead(301, { location: `${other}/mcp` }).end());
    expect(JSON.stringify(await talk(origin, [call("find_stock")]))).toContain("Use that address for BENCHLEDGER_URL");
    expect(followed).toBe(false);
  });

  it("answers a line that is not JSON and goes on", async () => {
    const origin = await serve((_request, response) => json(response, { jsonrpc: "2.0", id: 1, result: {} }));
    const answers = await talk(origin, ["{oops", "", call("find_stock")]);
    expect(answers).toContainEqual({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "That line is not valid JSON." } });
    expect(answers).toContainEqual({ jsonrpc: "2.0", id: 1, result: {} });
  });

  it("hangs up when the app cancels, and says nothing more about that call", async () => {
    let hungUp: () => void = () => undefined;
    const gone = new Promise<void>((done) => { hungUp = done; });
    let arrived: () => void = () => undefined;
    const started = new Promise<void>((done) => { arrived = done; });
    const origin = await serve((_request, response) => {
      response.on("close", hungUp);
      arrived();
    });
    const input = new PassThrough();
    const output = new PassThrough();
    const done = runBridge({ target: { origin, token: "t", folders: [] }, input, output });
    input.write(`${JSON.stringify(call("find_stock", {}, 7))}\n`);
    await started;
    input.end(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } })}\n`);
    await gone;
    await done;
    expect(output.read()).toBeNull();
  });

  it("offers `path` on add_file only, and only when there is a folder to take files from", async () => {
    const tool = (name: string) => ({ name, inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } });
    const origin = await serve((_request, response) => json(response, { jsonrpc: "2.0", id: 1, result: { tools: [tool("add_file"), tool("remove")], ttlMs: 5 } }));
    const [answer] = await talk(origin, [{ jsonrpc: "2.0", id: 1, method: "tools/list" }]);
    expect(answer).toMatchObject({ result: { ttlMs: 5, tools: [{ name: "add_file", inputSchema: { properties: { path: { type: "string" } }, required: [] } }, tool("remove")] } });
    expect(JSON.stringify(answer)).toContain(folder);
    const [without] = await talk(origin, [{ jsonrpc: "2.0", id: 1, method: "tools/list" }], [1], []);
    expect(without).toMatchObject({ result: { tools: [tool("add_file"), tool("remove")] } });
    expect(JSON.stringify(without)).not.toContain("path");
  });

  it("sends the file only to the server it was given, whatever address comes back", async () => {
    writeFileSync(join(folder, "lid.stl"), "solid lid");
    let elsewhere = false;
    const other = await serve((_request, response) => {
      elsewhere = true;
      json(response, {});
    });
    const requests: string[] = [];
    const origin = await serve((request, response, body) => {
      requests.push(`${request.method} ${request.url} ${request.method === "PUT" ? `${body} ${String(request.headers.authorization)}` : (JSON.parse(body) as { params: { name: string } }).params.name}`);
      if (request.method === "PUT") return json(response, { ok: true, result: { id: "F-1" } });
      const isTicket = body.includes("add_file");
      return json(response, { jsonrpc: "2.0", id: 1, result: isTicket ? { content: [], _meta: { "benchledger/upload": { url: `${other}/u/abc`, maxBytes: 100 } } } : { content: [{ type: "text", text: "# lid.stl (F-1)" }] } });
    });
    expect(await talk(origin, [call("add_file", { path: join(folder, "lid.stl"), project: "P-1" })])).toEqual([
      { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "Stored lid.stl as F-1.\n\n# lid.stl (F-1)" }] } }
    ]);
    expect(requests).toEqual(["POST /mcp add_file", "PUT /u/abc solid lid undefined", "POST /mcp read_file"]);
    expect(elsewhere).toBe(false);
  });

  it("checks the size and the arguments before it sends anything", async () => {
    writeFileSync(join(folder, "lid.stl"), new Uint8Array(3_000_000));
    let uploads = 0;
    const origin = await serve((request, response) => {
      if (request.method === "PUT") uploads += 1;
      json(response, { jsonrpc: "2.0", id: 1, result: { content: [], _meta: { "benchledger/upload": { url: "http://x.example/u/a", maxBytes: 1_000_000 } } } });
    });
    const path = join(folder, "lid.stl");
    const messages = await Promise.all([{ path }, { path, text: "x" }, { path: "" }, { path: folder }].map(async (args) => JSON.stringify(await talk(origin, [call("add_file", args)]))));
    expect(messages[0]).toContain("lid.stl is 3 MB. The most this BenchLedger takes is 1 MB.");
    expect(messages[1]).toContain("not both");
    expect(messages[2]).toContain("full path of one file");
    expect(messages[3]).toContain("is a folder");
    expect(uploads).toBe(0);
  });

  it("passes on why the server refused the file or its place", async () => {
    writeFileSync(join(folder, "lid.stl"), "solid lid");
    const refused = await serve((request, response) => request.method === "PUT"
      ? json(response, { ok: false, error: { code: "conflict", message: "This upload link has already been used." } }, 409)
      : json(response, { jsonrpc: "2.0", id: 1, result: { content: [], _meta: { "benchledger/upload": { url: "http://x.example/u/a", maxBytes: 100 } } } }));
    expect(JSON.stringify(await talk(refused, [call("add_file", { path: join(folder, "lid.stl") })]))).toContain("already been used");
    const noPlace = await serve((_request, response) => json(response, { jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "There is no project called Boat." }] } }));
    expect(await talk(noPlace, [call("add_file", { path: join(folder, "lid.stl"), project: "Boat" })])).toEqual([{ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "There is no project called Boat." }] } }]);
  });
});
