/** Every setting, read once at start. Nothing here is required. */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isIP } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isPrivateHost } from "./http/network.js";
import { isPasswordHash } from "./access/password.js";

export interface ServerConfig {
  /** Address it listens on now. Loopback, unless it was started otherwise or somebody lets other computers in with the switch in the app. */
  host: string;
  /** True when it was started with an address, which the app then leaves alone. */
  hostGiven: boolean;
  port: number;
  /** Folder with benchledger.db and files/. In a demo, a temporary folder is used instead. */
  dataDir: string;
  demo: boolean;
  version: string;
  /** Origin people and assistants use from outside, such as https://bench.example. No trailing slash. */
  publicBaseUrl: string | null;
  /** True when `publicBaseUrl` is reachable by strangers, so a password is a must. */
  publicIsOnInternet: boolean;
  /** Extra Host names to answer to, lower case, without scheme or port. */
  allowedHosts: readonly string[];
  maxUploadBytes: number;
  maxStorageBytes: number;
  /** Reverse proxies whose forwarded client addresses are believed. */
  trustProxy: false | number | readonly string[];
  /** Null means: Secure when reached through an https public address. */
  secureCookies: boolean | null;
  adminPasswordHash: string | null;
  /** Null means: one is made and kept in the data folder. */
  sessionSecret: string | null;
  /** Folder with the built web app, or null when it has not been built. */
  webDir: string | null;
}

/** Command-line options win over the environment. */
export interface ConfigFlags {
  host?: string | undefined;
  port?: string | undefined;
  data?: string | undefined;
  demo?: boolean | undefined;
}

/** A setting that cannot be used. The message says which one and what it should look like. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export const DEFAULT_PORT = 8792;
export const DEFAULT_DATA_DIR = join(homedir(), ".benchledger");
const DEFAULT_MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const DEFAULT_MAX_STORAGE_BYTES = 20 * 1024 ** 3;

type Environment = Readonly<Record<string, string | undefined>>;

export function loadConfig(env: Environment = process.env, flags: ConfigFlags = {}): ServerConfig {
  const publicBaseUrl = readPublicBaseUrl(env);
  const host = flags.host ?? env.BENCHLEDGER_HOST;
  return {
    host: readHost(host, flags.host === undefined ? "BENCHLEDGER_HOST" : "--host"),
    hostGiven: Boolean(host?.trim()),
    port: readPort(flags.port ?? env.BENCHLEDGER_PORT, flags.port === undefined ? "BENCHLEDGER_PORT" : "--port"),
    dataDir: readFolder(flags.data ?? env.BENCHLEDGER_DATA_DIR),
    demo: flags.demo ?? false,
    version: packageVersion(),
    publicBaseUrl,
    publicIsOnInternet: publicBaseUrl !== null && !isPrivateHost(new URL(publicBaseUrl).hostname),
    allowedHosts: readAllowedHosts(env),
    maxUploadBytes: readBytes(env, "BENCHLEDGER_MAX_UPLOAD_BYTES") ?? DEFAULT_MAX_UPLOAD_BYTES,
    maxStorageBytes: readBytes(env, "BENCHLEDGER_MAX_STORAGE_BYTES") ?? DEFAULT_MAX_STORAGE_BYTES,
    trustProxy: readTrustProxy(env),
    secureCookies: readSecureCookies(env),
    adminPasswordHash: readPasswordHash(env),
    sessionSecret: readSessionSecret(env),
    webDir: findWebDir()
  };
}

function setting(env: Environment, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === "" ? undefined : value;
}

function readHost(raw: string | undefined, source: string): string {
  const value = raw?.trim();
  if (!value) return "127.0.0.1";
  const host = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
  if (isIP(host) === 0 && !/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/iu.test(host)) {
    throw new ConfigError(`${source} should be an address such as 127.0.0.1 or 0.0.0.0, without http:// or a port. It is "${value}".`);
  }
  return host;
}

function readPort(raw: string | undefined, source: string): number {
  const value = raw?.trim();
  if (!value) return DEFAULT_PORT;
  const port = Number(value);
  if (!/^\d{1,5}$/u.test(value) || port > 65_535) throw new ConfigError(`${source} should be a number from 0 to 65535. It is "${value}".`);
  return port;
}

function readFolder(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return DEFAULT_DATA_DIR;
  return resolve(value === "~" || value.startsWith("~/") ? join(homedir(), value.slice(1)) : value);
}

function readBytes(env: Environment, name: string): number | undefined {
  const value = setting(env, name);
  if (value === undefined) return undefined;
  if (!/^[1-9]\d*$/u.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new ConfigError(`${name} should be a whole number of bytes, such as 104857600 for 100 MB. It is "${value}".`);
  }
  return Number(value);
}

function readPublicBaseUrl(env: Environment): string | null {
  const value = setting(env, "BENCHLEDGER_PUBLIC_BASE_URL");
  if (value === undefined) return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  const originOnly = url !== null && url.pathname === "/" && !/[?#@]/u.test(value) && url.hostname !== "";
  if (!url || !["http:", "https:"].includes(url.protocol) || !originOnly) {
    throw new ConfigError(`BENCHLEDGER_PUBLIC_BASE_URL should be just the address people open, such as https://bench.example, with no path. It is "${value}".`);
  }
  return url.origin;
}

const HOST_NAME = /^(?:\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)$/u;

function readAllowedHosts(env: Environment): string[] {
  const value = setting(env, "BENCHLEDGER_ALLOWED_HOSTS");
  if (value === undefined) return [];
  const hosts = value.split(",").map((entry) => entry.trim().toLowerCase()).filter((entry) => entry !== "");
  const wrong = hosts.find((entry) => !HOST_NAME.test(entry));
  if (wrong !== undefined) {
    throw new ConfigError(`BENCHLEDGER_ALLOWED_HOSTS should be names or addresses separated by commas, without http://, a port or a path. "${wrong}" is not one.`);
  }
  return hosts;
}

const PROXY_RANGES = new Set(["loopback", "linklocal", "uniquelocal"]);

function isProxyAddress(entry: string): boolean {
  if (PROXY_RANGES.has(entry)) return true;
  const [address = "", prefix, ...rest] = entry.split("/");
  const family = isIP(address);
  if (family === 0 || rest.length > 0) return false;
  return prefix === undefined || (/^\d{1,3}$/u.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128));
}

/** Anyone can send a forwarded address, so none is believed unless its proxy is named here. */
function readTrustProxy(env: Environment): ServerConfig["trustProxy"] {
  const value = setting(env, "BENCHLEDGER_TRUST_PROXY")?.toLowerCase();
  if (value === undefined || value === "false" || value === "0") return false;
  if (value === "true") return 1;
  if (/^[1-9]\d?$/u.test(value)) return Number(value);
  const entries = value.split(",").map((entry) => entry.trim());
  const wrong = entries.find((entry) => !isProxyAddress(entry));
  if (wrong !== undefined) {
    throw new ConfigError(`BENCHLEDGER_TRUST_PROXY should be false, the number of proxies in front of BenchLedger, or their addresses separated by commas. "${wrong}" is none of these.`);
  }
  return entries;
}

function readSecureCookies(env: Environment): boolean | null {
  const value = setting(env, "BENCHLEDGER_SECURE_COOKIES")?.toLowerCase();
  if (value === undefined) return null;
  if (value !== "true" && value !== "false") throw new ConfigError(`BENCHLEDGER_SECURE_COOKIES should be true or false. It is "${value}".`);
  return value === "true";
}

function readPasswordHash(env: Environment): string | null {
  const value = setting(env, "BENCHLEDGER_ADMIN_PASSWORD_HASH");
  if (value === undefined) return null;
  if (!isPasswordHash(value)) {
    throw new ConfigError("BENCHLEDGER_ADMIN_PASSWORD_HASH is not a password hash BenchLedger can check. Remove it, start BenchLedger, and choose a password in the app.");
  }
  return value;
}

/** Whoever knows this secret can sign in as the owner, so a guessable one is refused. */
function readSessionSecret(env: Environment): string | null {
  const value = setting(env, "BENCHLEDGER_SESSION_SECRET");
  if (value === undefined) return null;
  if (value.length < 32 || new Set(value).size < 12 || /replace[-_ ]?with|change[-_ ]?me|placeholder|example/iu.test(value)) {
    throw new ConfigError("BENCHLEDGER_SESSION_SECRET is too easy to guess. Remove it and BenchLedger makes its own, or create one with: openssl rand -base64 48");
  }
  return value;
}

function packageVersion(): string {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  return manifest.version;
}

/** Beside this package, both in the repository and when installed as a dependency. */
function findWebDir(): string | null {
  const folder = fileURLToPath(new URL("../../web/dist/", import.meta.url));
  return existsSync(join(folder, "index.html")) ? folder : null;
}
