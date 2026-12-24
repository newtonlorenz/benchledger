/** Which names and addresses count as "this computer" and "my own network". */
import { existsSync } from "node:fs";
import { BlockList, isIP, isIPv4 } from "node:net";
import { hostname, networkInterfaces } from "node:os";
import type { ServerConfig } from "../config.js";

const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8, "ipv4");
loopback.addAddress("::1", "ipv6");

const privateRanges = new BlockList();
privateRanges.addSubnet("127.0.0.0", 8, "ipv4");
privateRanges.addSubnet("10.0.0.0", 8, "ipv4");
privateRanges.addSubnet("172.16.0.0", 12, "ipv4");
privateRanges.addSubnet("192.168.0.0", 16, "ipv4");
privateRanges.addSubnet("169.254.0.0", 16, "ipv4");
// Carrier-grade NAT, which private overlay networks such as WireGuard meshes use.
privateRanges.addSubnet("100.64.0.0", 10, "ipv4");
privateRanges.addAddress("::1", "ipv6");
privateRanges.addSubnet("fc00::", 7, "ipv6");
privateRanges.addSubnet("fe80::", 10, "ipv6");

const LOCAL_SUFFIXES = [".local", ".localhost", ".lan", ".home", ".home.arpa", ".internal"];

/** "[::1]" and "::1" are the same address. */
export function withoutBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function within(list: BlockList, address: string): boolean {
  const family = isIP(address);
  return family !== 0 && list.check(address, family === 4 ? "ipv4" : "ipv6");
}

/** The name from a Host header, lower case and without its port. Undefined when it is not a valid host. */
export function hostNameOf(header: string | undefined): string | undefined {
  const match = /^(\[[0-9a-f:.]+\]|[a-z0-9._-]+?)\.?(?::\d{1,5})?$/iu.exec(header ?? "");
  return match?.[1]?.toLowerCase();
}

export function isLoopbackHost(host: string): boolean {
  const name = withoutBrackets(host.toLowerCase());
  return name === "localhost" || within(loopback, name);
}

export function isPrivateAddress(host: string): boolean {
  return within(privateRanges, withoutBrackets(host));
}

/** True for addresses and names that only exist on somebody's own network. */
export function isPrivateHost(host: string): boolean {
  const name = withoutBrackets(host.toLowerCase());
  if (isIP(name) !== 0) return isPrivateAddress(name);
  return !name.includes(".") || LOCAL_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

/**
 * What to count a visitor by. With IPv6 one person has at least a whole /64 of
 * addresses, and often a /48. IPv4 addresses count one by one.
 */
export function networkOf(address: string, bits: 64 | 48 = 64): string {
  const plain = address.replace(/%.*$/u, "").replace(/^::ffff:(?=\d+\.)/iu, "");
  if (isIP(plain) !== 6) return plain;
  const [start = [], end] = plain.split("::").map((part) => part.split(":").filter((group) => group !== ""));
  const groups = end === undefined ? start : [...start, ...Array<string>(8 - start.length - end.length).fill("0"), ...end];
  return `${groups.slice(0, bits / 16).map((group) => Number.parseInt(group, 16).toString(16)).join(":")}::/${bits}`;
}

/** The names this computer goes by on its own network. */
export function machineNames(own = hostname()): string[] {
  const full = own.trim().toLowerCase().replace(/\.$/u, "");
  const short = full.split(".")[0] ?? "";
  return short === "" ? [] : [...new Set([full, short, `${short}.local`])];
}

export interface HostRules {
  /** The address the server listens on. Looked at for every request, because it can change while the server runs. */
  host: string;
  publicBaseUrl: string | null;
  allowedHosts: readonly string[];
}

/**
 * Decides whether a request was addressed to this server.
 *
 * A web page can point its own domain at a private address and so reach this
 * server from a visitor's browser (DNS rebinding). The browser still sends the
 * page's domain as Host, so only names that are really ours are answered. An IP
 * address cannot be rebound, which is why private ones are safe to accept.
 */
export function hostGate(rules: HostRules, names: readonly string[] = machineNames()): (header: string | undefined) => boolean {
  const always = new Set(["localhost", "127.0.0.1", "[::1]", ...rules.allowedHosts]);
  if (rules.publicBaseUrl) always.add(new URL(rules.publicBaseUrl).hostname);
  return (header) => {
    const name = hostNameOf(header);
    if (name === undefined) return false;
    if (always.has(name)) return true;
    if (isLoopbackHost(rules.host)) return false;
    // "Every address" is where it listens, and no name for this computer.
    const own = ["0.0.0.0", "::"].includes(rules.host) ? null : rules.host.toLowerCase();
    return isPrivateAddress(name) || names.includes(name) || withoutBrackets(name) === own;
  };
}

type Reach = Pick<ServerConfig, "host" | "hostGiven" | "publicBaseUrl" | "trustProxy">;

/** Whether letting others in is a matter of one switch. Not when it was started with an address, sits in a container or is reached through a proxy. */
export const appMaySwitch = (config: Reach, contained = insideContainer()): boolean => !config.hostGiven && !contained && config.publicBaseUrl === null && config.trustProxy === false;

/** Where the choice made with that switch is kept: `{ open: boolean }`. */
export const NETWORK_SETTING = "network";

/** Others can reach it because somebody pressed that switch. */
export const openedInApp = (config: Pick<Reach, "host" | "hostGiven">): boolean => !config.hostGiven && !isLoopbackHost(config.host);

/** Interfaces that lead to containers and virtual machines on this computer, not to other devices. */
const VIRTUAL = /^(?:docker|br-|veth|virbr|vmnet|vboxnet|bridge\d)/iu;

/** In a container, the addresses it sees are not ones anybody else can open. */
export const insideContainer = (): boolean => existsSync("/.dockerenv") || existsSync("/run/.containerenv");

/** Addresses other devices can use, home-network ones first. Not one from the internet, because that is not answered to. */
export function lanUrls(rules: { host: string; port: number }, interfaces = networkInterfaces(), contained = insideContainer()): string[] {
  if (isLoopbackHost(rules.host) || contained) return [];
  if (!["0.0.0.0", "::"].includes(rules.host)) return [`http://${isIP(rules.host) === 6 ? `[${rules.host}]` : rules.host}:${rules.port}`];
  const addresses = Object.entries(interfaces)
    .flatMap(([name, entries]) => (VIRTUAL.test(name) ? [] : (entries ?? [])))
    .filter((entry) => !entry.internal && isIPv4(entry.address) && isPrivateAddress(entry.address) && !entry.address.startsWith("169.254."))
    .map((entry) => entry.address);
  const rank = (address: string): number => (address.startsWith("192.168.") ? 0 : address.startsWith("10.") ? 1 : 2);
  return [...new Set(addresses)].sort((a, b) => rank(a) - rank(b)).map((address) => `http://${address}:${rules.port}`);
}
