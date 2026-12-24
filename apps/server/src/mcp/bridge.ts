/**
 * Connects an app that can only start a local command to BenchLedger.
 *
 *   BENCHLEDGER_URL=http://127.0.0.1:8793 BENCHLEDGER_TOKEN=bl_... node bridge.mjs --folders ~/Projects
 *
 * It passes messages between the app (one JSON message per line) and the
 * server's /mcp address, unchanged, so it works with every version of the
 * protocol. It adds one ability a distant server cannot have: add_file takes
 * the `path` of a file on this computer, if it is in a folder the person chose.
 *
 * One file, no dependencies, Node 18 or newer. Only protocol messages go to
 * standard output. The server appends the line that starts it; see download.ts.
 */
import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";

type Json = Record<string, unknown>;
type Id = string | number;
interface Call extends Json {
  id: Id;
  method: string;
  params?: Json;
}

const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const UPLOAD_KEY = "benchledger/upload";
/** Long enough for the server to restart, short enough that the app does not give up first. */
const RETRY_DELAYS_MS = [250, 500, 1000, 2000, 3000, 4000, 4000];
const pathProperty = (folders: readonly string[]): Json => ({
  type: "string",
  description: `Full path of a file on this computer, in ${folders.join(" or ")}. Use it instead of \`text\` and \`base64\`, for a file of any size. \`name\` is then optional. Hidden files, program data, keys and logins are not sent`
});

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const objectOf = (value: unknown): Json => (isObject(value) ? value : {});
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Something the assistant or the person can act on. The message says what to do. */
class Refusal extends Error {}

// ---------------------------------------------------------------- settings

export interface Target {
  origin: string;
  token: string;
  /** Where files may be taken from. The person chooses them, and an assistant cannot. */
  folders: readonly string[];
}

/** Reads --url and --token, or BENCHLEDGER_URL and BENCHLEDGER_TOKEN, and the folders after --folders. */
export function readTarget(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Target {
  const flag = (name: string): string | undefined => {
    const at = args.findIndex((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`));
    if (at === -1) return undefined;
    return args[at]!.includes("=") ? args[at]!.slice(name.length + 3) : args[at + 1];
  };
  const address = (flag("url") ?? env.BENCHLEDGER_URL ?? "").trim();
  const token = (flag("token") ?? env.BENCHLEDGER_TOKEN ?? "").trim();
  if (!address) throw new Refusal("Set BENCHLEDGER_URL to the address of your BenchLedger, such as http://127.0.0.1:8793.");
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Refusal(`"${address}" is not a web address. BENCHLEDGER_URL should look like http://127.0.0.1:8793.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Refusal("BENCHLEDGER_URL should start with http:// or https://.");
  if (!token) throw new Refusal("Set BENCHLEDGER_TOKEN to a key from the Connect page in BenchLedger.");
  if (!/^[\x21-\x7e]+$/u.test(token)) throw new Refusal("BENCHLEDGER_TOKEN has characters that do not belong in it. Copy it again from the Connect page.");
  return { origin: url.origin, token, folders: foldersIn(args) };
}

function foldersIn(args: readonly string[]): string[] {
  const named: string[] = [];
  let listed = false;
  for (const arg of args) {
    if (arg.startsWith("--")) {
      listed = arg === "--folders";
      if (arg.startsWith("--folders=")) named.push(arg.slice("--folders=".length));
    } else if (listed) named.push(arg);
  }
  // Where nobody chose a folder, an app may pass on the name of its setting instead.
  return named.map((folder) => folder.trim()).filter((folder) => folder !== "" && !folder.startsWith("${")).map((folder) => {
    if (!isAbsolute(folder) && !HOME.test(folder)) throw new Refusal(`"${folder}" is not a full path. Give the full path of each folder after --folders.`);
    return toPath(folder);
  });
}

// ---------------------------------------------------------------- local files

const SECRET_FOLDERS = new Set([".ssh", ".aws", ".gnupg", ".kube", ".docker", ".azure", ".password-store", "gcloud", "keychains", "keyrings"]);
/** Browsers and other programs keep logins here. The synced folders in a Mac's Library and the temporary folder on Windows hold ordinary files. */
const PROGRAM_FOLDERS = [
  /\/(?:application support|application data|local settings|programdata|appdata(?!\/local\/temp\/))\//u,
  /\/users\/[^/]+\/library\/(?!cloudstorage\/|mobile documents\/)/u,
  /\/snap\/[^/]+\/(?:common|current|x?\d+)\//u,
  /^(?:\/private)?\/(?:etc|var\/lib|var\/db)\//u,
  /^\/run\/secrets\//u
];
const SECRET_NAMES = [
  /^id_[^.]*(?:\.pub)?$/u, // SSH keys
  /^id_(?:rsa|dsa|ecdsa|ed25519)/u,
  /^(?:known_hosts|authorized_keys)$/u,
  /\.env(?:\..*)?$/u,
  /^(?:credentials?|secrets?|passwords?|passwd|shadow)(?:\.[a-z0-9]+)?$/u,
  // Longer names count when the file can hold text: arduino_secrets.h, but not game_tokens.stl.
  /(?:^|[-_ .])(?:credentials?|secrets?|passwords?|tokens?)(?:\.(?:json|ya?ml|toml|ini|conf|cfg|csv|txt|xml|h|py))?$/u,
  /^client_secret/u,
  /^(?:auth\.json|hosts\.ya?ml|rclone\.conf|kubeconfig|_netrc|pgpass\.conf|wallet\.dat)$/u,
  /^(?:logins\.json|login data.*|web data|cookies|local state)$/u, // browsers
  /\.(?:key|pem|p8|p12|pfx|ppk|jks|gpg|ovpn|keytab|keystore|kdbx?|keychain|keychain-db)$/u,
  /\.(?:db|sqlite3?)(?:-wal|-shm|-journal)?$/u,
  /\.(?:tfstate|tfvars)(?:\..*)?$/u
];
const NOT_REAL_FILES = /^\/(?:proc|sys|dev)\//u;
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/u;
const BY_HAND = "the person can open the project in BenchLedger and choose Add files.";
const NOT_UPLOADED = `so it was not uploaded. If it should be there all the same, ${BY_HAND}`;
const HOME = /^~[\\/]/u;
/** Keys are short, and where one is tucked into something longer, it is mostly near the top. */
const LOOKED_THROUGH = 1_000_000;

/** Why a path must not be sent, or null. Checked for the path as given and for where it really leads. */
export function refusalFor(path: string): string | null {
  const parts = path.split(/[\\/]+/u).filter(Boolean);
  const name = parts.at(-1) ?? "";
  // Capitals do not count: most computers find the file either way.
  const folders = parts.slice(0, -1).map((part) => part.toLowerCase());
  if (NOT_REAL_FILES.test(path)) return `${path} is part of the system, not a file to upload.`;
  if (folders.some((folder) => SECRET_FOLDERS.has(folder))) return `${name} is in a folder that holds keys or passwords, ${NOT_UPLOADED}`;
  if (folders.some((folder) => folder.startsWith("."))) return `${name} is in a hidden folder, and those often hold passwords or settings, ${NOT_UPLOADED}`;
  if (PROGRAM_FOLDERS.some((pattern) => pattern.test(`/${folders.join("/")}/`))) return `${name} is in a folder where programs keep their data, ${NOT_UPLOADED}`;
  if (name.startsWith(".")) return `${name} is a hidden file, and those often hold passwords or settings, ${NOT_UPLOADED}`;
  if (SECRET_NAMES.some((pattern) => pattern.test(name.toLowerCase()))) return `${name} looks like a key, a login or a database, ${NOT_UPLOADED}`;
  return null;
}

export interface LocalFile {
  handle: FileHandle;
  name: string;
  size: number;
}

const isIn = (folder: string, path: string): boolean => {
  const way = relative(folder, path);
  return way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
};

/** Opens a file that is safe to send, from one of the folders the person chose. The caller closes it. */
export async function openLocalFile(given: string, folders: readonly string[]): Promise<LocalFile> {
  const path = toPath(given);
  if (folders.length === 0) throw new Refusal(`BenchLedger may not take files from this computer, because nobody has chosen a folder for it. The person can do that where this connection is set up. Or ${BY_HAND}`);
  const outside = `${path} is not in a folder that BenchLedger may take files from. It may take them from ${folders.join(" and ")}. The person can put a copy there. Or ${BY_HAND}`;
  // A chosen folder may be a link itself, or be on a disk that is not there now.
  const chosen = (await Promise.all(folders.map((folder) => realpath(folder).catch(() => null)))).filter((folder) => folder !== null);
  // Before anything is looked up, so that the answer does not tell what there is elsewhere.
  if (![...folders, ...chosen].some((folder) => isIn(folder, path))) throw new Refusal(outside);
  let real: string;
  let isFile: boolean;
  let info: Stats;
  try {
    real = await realpath(path);
    if (!chosen.some((folder) => isIn(folder, real))) throw new Refusal(outside);
    info = await stat(real);
    if (info.isDirectory()) throw new Refusal(`${path} is a folder. Send one file at a time, or zip it first.`);
    isFile = info.isFile();
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal(unreadable(path, error));
  }
  const refusal = refusalFor(path) ?? refusalFor(real) ?? (isFile ? null : `${path} is not an ordinary file.`);
  if (refusal) throw new Refusal(refusal);

  const handle = await open(real, "r").catch((error: unknown) => {
    throw new Refusal(unreadable(path, error));
  });
  try {
    // Asked of the open file. One that took its place in between was never checked.
    const { size, dev, ino } = await handle.stat();
    if (dev !== info.dev || ino !== info.ino) throw new Refusal(`${path} was replaced while it was being opened. Try again.`);
    if (size === 0) throw new Refusal(`${path} is empty.`);
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(Math.min(size, LOOKED_THROUGH)), 0, Math.min(size, LOOKED_THROUGH), 0);
    if (PRIVATE_KEY.test(buffer.toString("latin1", 0, bytesRead))) throw new Refusal(`${basename(path)} holds a private key, ${NOT_UPLOADED}`);
    return { handle, name: basename(path), size };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

function toPath(given: string): string {
  if (given.startsWith("file://")) {
    try {
      return fileURLToPath(given);
    } catch {
      throw new Refusal(`${given} does not name a file on this computer.`);
    }
  }
  return HOME.test(given) ? join(homedir(), given.slice(2)) : resolve(given);
}

function unreadable(path: string, error: unknown): string {
  const code = codeOf(error);
  if (code === "ENOENT" || code === "ENOTDIR") return `There is no file at ${path}. Give its full path.`;
  if (code === "EACCES" || code === "EPERM") return `This app may not read ${path}. Ask the person to move it or allow access.`;
  return `${path} could not be read${code ? ` (${code})` : ""}.`;
}

function codeOf(error: unknown): string {
  const { code, cause } = objectOf(error) as { code?: unknown; cause?: unknown };
  if (typeof code === "string") return code;
  return cause === undefined ? "" : codeOf(cause);
}

const megabytes = (bytes: number): string => `${Math.max(0.1, Math.round(bytes / 100_000) / 10)} MB`;

// ---------------------------------------------------------------- the bridge

export interface BridgeOptions {
  target: Target;
  input: Readable;
  output: Writable;
  /** Waits between tries while the server is away. */
  retryDelays?: readonly number[];
}

/** Passes messages until the app closes the input. */
export async function runBridge({ target, input, output, retryDelays = RETRY_DELAYS_MS }: BridgeOptions): Promise<void> {
  const running = new Map<Id, AbortController>();
  const work = new Set<Promise<void>>();
  /** What an older app and the server agreed on when they connected. Newer ones say it in every message. */
  let agreedVersion: string | undefined;

  const say = (message: unknown): void => {
    output.write(`${JSON.stringify(message)}\n`);
  };

  // -------------------------------------------------------------- talking to the server

  /** The server compares these with the message itself. */
  function headersFor(message: unknown): Record<string, string> {
    const { method, params } = objectOf(message);
    const { name, uri, taskId, _meta } = objectOf(params);
    const version = objectOf(_meta)[VERSION_KEY];
    const headers: Record<string, string> = {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      authorization: `Bearer ${target.token}`,
      "user-agent": "benchledger-bridge"
    };
    if (typeof version === "string") {
      headers["mcp-protocol-version"] = headerText(version);
      if (typeof method === "string") headers["mcp-method"] = headerText(method);
      const subject = [name, uri, taskId].find((value) => typeof value === "string");
      if (typeof subject === "string") headers["mcp-name"] = headerText(subject);
    } else if (agreedVersion !== undefined && method !== "initialize") {
      headers["mcp-protocol-version"] = agreedVersion;
    }
    // Lets the server recognise a repeated change, so trying again is always safe.
    if (method === "tools/call") headers["idempotency-key"] = randomUUID();
    return headers;
  }

  async function post(message: unknown, signal: AbortSignal): Promise<Response> {
    const init = { method: "POST", headers: headersFor(message), body: JSON.stringify(message), signal, redirect: "manual" as const };
    return patiently(signal, async () => {
      const response = await fetch(`${target.origin}/mcp`, init);
      // What a proxy in front answers while the server starts again.
      if (response.status === 502 || response.status === 503 || response.status === 504) throw new Refusal(unreachable());
      return response;
    });
  }

  /** Tries again for a while when nothing answers. */
  async function patiently<T>(signal: AbortSignal, attempt: () => Promise<T>): Promise<T> {
    for (let tries = 0; ; tries += 1) {
      try {
        return await attempt();
      } catch (error) {
        const wait = retryDelays[tries];
        if (signal.aborted) throw error;
        if (wait === undefined) throw error instanceof Refusal ? error : new Refusal(unreachable(codeOf(error)));
        await pause(wait);
      }
    }
  }

  const unreachable = (code = ""): string =>
    `BenchLedger does not answer at ${target.origin}${code ? ` (${code})` : ""}. Ask the person to check that it is running and that this computer can reach it, then try again.`;

  /** Every message in a response, whether it came as one body or as a stream. */
  async function* messagesIn(response: Response): AsyncGenerator<unknown> {
    if (response.status === 202 || response.status === 204 || !response.body) return;
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && type.includes("text/event-stream")) {
      yield* eventsIn(response.body);
      return;
    }
    const body = await response.json().catch(() => undefined) as unknown;
    // Not being let in is something the assistant should read, so it does not stay a protocol error.
    const letIn = response.status !== 401 && response.status !== 403;
    const isMessage = letIn && (Array.isArray(body) || objectOf(body).jsonrpc === "2.0");
    if (!isMessage) throw new Refusal(httpProblem(response, objectOf(objectOf(body).error).message));
    yield body;
  }

  function httpProblem(response: Response, message: unknown): string {
    if (response.status === 401) return "BenchLedger did not accept the token. Ask the person to make a new one on the Connect page and put it in this app's settings.";
    if (typeof message === "string") return message;
    if (response.status >= 300 && response.status < 400) return `The address ${target.origin} sends visitors to ${response.headers.get("location") ?? "another address"}. Use that address for BENCHLEDGER_URL.`;
    if (response.status === 404) return `There is no BenchLedger at ${target.origin}. Check BENCHLEDGER_URL.`;
    return `BenchLedger answered with an error (${response.status}). Try again in a moment.`;
  }

  // -------------------------------------------------------------- handling messages

  async function forward(request: Call, signal: AbortSignal): Promise<void> {
    let answered = false;
    for await (const message of messagesIn(await post(request, signal))) {
      const { id, method } = objectOf(message);
      const isAnswer = method === undefined;
      if (isAnswer) answered = true;
      if (isAnswer && request.method === "initialize") agreedVersion = versionIn(message) ?? agreedVersion;
      const complete = isAnswer && id === null ? { ...objectOf(message), id: request.id } : message;
      say(isAnswer && request.method === "tools/list" && target.folders.length > 0 ? withPath(complete, target.folders) : complete);
    }
    if (!answered && !signal.aborted) throw new Refusal("The connection to BenchLedger was cut off before it answered. Read the record again before you retry.");
  }

  /** Sends one tool call and returns its answer without passing it on. */
  async function ask(request: Call, name: string, args: Json, signal: AbortSignal): Promise<Json> {
    const message = { ...request, params: { ...request.params, name, arguments: args } };
    for await (const answer of messagesIn(await post(message, signal))) {
      if (objectOf(answer).method === undefined) return objectOf(answer);
    }
    throw new Refusal("BenchLedger did not answer. Try again.");
  }

  async function uploadPath(request: Call, args: Json, signal: AbortSignal): Promise<void> {
    const { path, ...rest } = args;
    if (typeof path !== "string" || path.trim() === "") throw new Refusal("Give `path` as the full path of one file.");
    if (rest.text !== undefined || rest.base64 !== undefined) throw new Refusal("Give either `path` or the content in `text` or `base64`, not both.");
    const file = await openLocalFile(path.trim(), target.folders);
    try {
      const ticket = await ask(request, "add_file", { ...rest, name: rest.name ?? file.name }, signal);
      const result = objectOf(ticket.result);
      const { url, maxBytes } = objectOf(objectOf(result._meta)[UPLOAD_KEY]);
      if (ticket.error !== undefined || result.isError === true) return say({ ...ticket, id: request.id });
      if (typeof url !== "string") throw new Refusal("This BenchLedger did not give an upload link. Update BenchLedger, then try again.");
      if (typeof maxBytes === "number" && file.size > maxBytes) {
        throw new Refusal(`${file.name} is ${megabytes(file.size)}. The most this BenchLedger takes is ${megabytes(maxBytes)}.`);
      }
      const stored = await patiently(signal, () => send(file, new URL(url), signal));
      say(await describeStored(request, file.name, stored, signal));
    } finally {
      await file.handle.close();
    }
  }

  /** Streams the bytes. The address comes from the server but the host is always the one we were given. */
  function send(file: LocalFile, link: URL, signal: AbortSignal): Promise<Json> {
    const address = new URL(link.pathname + link.search, target.origin);
    const start = address.protocol === "https:" ? httpsRequest : httpRequest;
    return new Promise((done, fail) => {
      const headers = { "content-type": "application/octet-stream", "content-length": file.size, "user-agent": "benchledger-bridge" };
      const upload = start(address, { method: "PUT", headers, signal }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", fail);
        response.on("end", () => {
          const body = parse(Buffer.concat(chunks).toString("utf8"));
          const { statusCode = 0 } = response;
          if (statusCode >= 200 && statusCode < 300) done(objectOf(objectOf(body).result));
          else done({ refused: objectOf(objectOf(body).error).message ?? `BenchLedger refused the upload (${statusCode}).` });
        });
      });
      const bytes = file.handle.createReadStream({ start: 0, end: file.size - 1, autoClose: false });
      upload.on("error", (error) => {
        bytes.destroy();
        fail(error);
      });
      bytes.on("error", (error) => upload.destroy(error));
      bytes.pipe(upload);
    });
  }

  /** The server describes the file best: by now it has read the size, print time and so on. */
  async function describeStored(request: Call, name: string, stored: Json, signal: AbortSignal): Promise<Json> {
    if (typeof stored.refused === "string") throw new Refusal(stored.refused);
    const id = String(stored.id ?? "");
    const read = id ? await ask(request, "read_file", { file: id, image: false }, signal).catch(() => undefined) : undefined;
    const [first] = (objectOf(read?.result).content ?? []) as Json[];
    const details = objectOf(read?.result).isError === true || typeof first?.text !== "string" ? "" : `\n\n${first.text}`;
    return toolAnswer(request, `Stored ${name}${id ? ` as ${id}` : ""}.${details}`, false);
  }

  function refuse(request: Call, error: unknown): void {
    const message = error instanceof Refusal ? error.message : `The BenchLedger bridge had a problem: ${error instanceof Error ? error.message : String(error)}`;
    // An assistant reads the result of a tool, but often never sees a protocol error.
    if (request.method === "tools/call") say(toolAnswer(request, message, true));
    else say({ jsonrpc: "2.0", id: request.id, error: { code: -32000, message } });
  }

  async function answer(request: Call): Promise<void> {
    const stop = new AbortController();
    running.set(request.id, stop);
    try {
      const { name, arguments: args } = objectOf(request.params);
      const local = request.method === "tools/call" && name === "add_file" && objectOf(args).path !== undefined;
      await (local ? uploadPath(request, objectOf(args), stop.signal) : forward(request, stop.signal));
    } catch (error) {
      if (!stop.signal.aborted) refuse(request, error);
    } finally {
      running.delete(request.id);
    }
  }

  async function pass(message: unknown): Promise<void> {
    // Nobody waits for an answer to these, so there is nobody to tell when they fail.
    try {
      for await (const reply of messagesIn(await post(message, new AbortController().signal))) say(reply);
    } catch {
      return;
    }
  }

  function receive(line: string): void {
    const message = parse(line);
    if (message === undefined) return say({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "That line is not valid JSON." } });
    const { id, method, params } = objectOf(message);
    // Over HTTP a call is cancelled by hanging up, so that is what this becomes.
    if (method === "notifications/cancelled" && id === undefined) return running.get(objectOf(params).requestId as Id)?.abort();
    const isRequest = typeof method === "string" && (typeof id === "string" || typeof id === "number");
    const job = (isRequest ? answer(message as Call) : pass(message)).finally(() => work.delete(job));
    work.add(job);
  }

  for await (const line of linesOf(input)) if (line.trim() !== "") receive(line);
  // The app has closed. Let what it already asked for finish, but do not wait for open subscriptions.
  await Promise.race([Promise.allSettled(work), pause(5000)]);
  for (const stop of running.values()) stop.abort();
}

function toolAnswer(request: Call, text: string, isError: boolean): Json {
  const modern = objectOf(request.params?._meta)[VERSION_KEY] !== undefined;
  return { jsonrpc: "2.0", id: request.id, result: { ...(modern ? { resultType: "complete" } : {}), content: [{ type: "text", text }], ...(isError ? { isError } : {}) } };
}

const versionIn = (message: unknown): string | undefined => {
  const { protocolVersion } = objectOf(objectOf(message).result);
  return typeof protocolVersion === "string" ? headerText(protocolVersion) : undefined;
};

/** Offers `path` on add_file. */
function withPath(message: unknown, folders: readonly string[]): unknown {
  const answer = objectOf(message);
  const result = objectOf(answer.result);
  if (!Array.isArray(result.tools)) return message;
  const tools = result.tools.map((tool: unknown) => {
    const { name, inputSchema } = objectOf(tool);
    if (name !== "add_file") return tool;
    const schema = objectOf(inputSchema);
    const required = Array.isArray(schema.required) ? schema.required.filter((field) => field !== "name") : [];
    return { ...objectOf(tool), inputSchema: { ...schema, properties: { path: pathProperty(folders), ...objectOf(schema.properties) }, required } };
  });
  return { ...answer, result: { ...result, tools } };
}

/** Header values are plain ASCII. Anything else travels the way the protocol prescribes. */
function headerText(value: string): string {
  const plain = /^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/u.test(value) && !value.startsWith("=?base64?");
  return plain ? value : `=?base64?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Splits at line feeds only. Other line separators may appear inside a message. */
async function* linesOf(input: Readable): AsyncGenerator<string> {
  input.setEncoding("utf8");
  let rest = "";
  for await (const chunk of input) {
    const lines = (rest + String(chunk)).split("\n");
    rest = lines.pop() ?? "";
    yield* lines;
  }
  yield rest;
}

/** The messages of a server-sent event stream. */
async function* eventsIn(body: AsyncIterable<Uint8Array>): AsyncGenerator<unknown> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of body) {
    const events = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n\r?\n/u);
    rest = events.pop() ?? "";
    for (const event of events) {
      const data = event.split(/\r?\n/u).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /u, "")).join("\n");
      const message = data ? parse(data) : undefined;
      if (message !== undefined) yield message;
    }
  }
}

/** Starts the bridge for this process. Problems go to standard error, where apps keep their logs. */
export async function main(): Promise<void> {
  process.stdout.on("error", () => process.exit(0));
  let target: Target;
  try {
    target = readTarget(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`BenchLedger bridge: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
    return;
  }
  await runBridge({ target, input: process.stdin, output: process.stdout });
  process.stdout.write("", () => process.exit(0));
}
