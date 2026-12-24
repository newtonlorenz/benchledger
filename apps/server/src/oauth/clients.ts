/** The apps that may ask to connect: registered with us, or described by a document on their own site. */
import { randomBytes } from "node:crypto";
import type { Store } from "@benchledger/core";
import { networkOf } from "../http/network.js";
import { fetchDocument } from "./fetch-document.js";
import { isAllowedRedirect, matchesRedirect } from "./redirects.js";
import { createOauthTables } from "./tables.js";

export interface Client {
  id: string;
  name: string;
  redirectUris: string[];
  /** The site that vouches for the app. Null when the app only told us its own name. */
  verifiedHost: string | null;
}

/** A problem with the request, in the words OAuth uses plus a sentence for people. */
export class OauthProblem extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const MAX_CLIENTS = 200;
const MAX_REDIRECTS = 10;
const HOUR_MS = 3_600_000;
const PER_ADDRESS_AN_HOUR = 10;
/** For a whole IPv6 /48. Well below MAX_CLIENTS, so one person cannot push out an app that is about to connect. */
const AROUND_AN_HOUR = 40;
const MAX_REMEMBERED = 5000;
const DOCUMENT_FRESH_MS = HOUR_MS;
const FAILURE_FRESH_MS = 60_000;
const MAX_DOCUMENTS = 100;

export interface ClientsOptions {
  store: Store;
  fetchClientDocument?: (address: string) => Promise<unknown>;
}

export class Clients {
  readonly #store: Store;
  readonly #fetch: (address: string) => Promise<unknown>;
  readonly #documents = new Map<string, { until: number; client: Client | null; problem: string }>();
  #recent: { networks: string[]; at: number }[] = [];

  constructor({ store, fetchClientDocument = fetchDocument }: ClientsOptions) {
    this.#store = store;
    this.#fetch = fetchClientDocument;
    createOauthTables(store);
  }

  #now(): number {
    return Date.parse(this.#store.now());
  }

  async find(id: string): Promise<Client> {
    if (isDocumentAddress(id)) return this.#described(id);
    const row = this.#store.db.get<{ id: string; name: string; redirectUris: string }>("SELECT id, name, redirectUris FROM oauth_clients WHERE id = ?", [id]);
    if (!row) throw new OauthProblem("invalid_client", "BenchLedger does not know this app. Remove the connection in the app, then add it again.", 401);
    return { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirectUris) as string[], verifiedHost: null };
  }

  /** Dynamic registration (RFC 7591). Anyone may call it, so it is limited and proves nothing about the app. */
  register(body: unknown, address: string): Client & { createdAt: string } {
    this.#slowDown(address);
    const { redirect_uris: uris, client_name: name, grant_types: grants, response_types: responses } = record(body);
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECTS || !uris.every(isAllowedRedirect)) {
      throw new OauthProblem("invalid_redirect_uri", `Give 1 to ${MAX_REDIRECTS} redirect_uris. Each has to be https, or http on 127.0.0.1, [::1] or localhost, without a fragment.`);
    }
    if (!offers(grants, "authorization_code") || !offers(responses, "code")) {
      throw new OauthProblem("invalid_client_metadata", "Only the authorization_code grant with response type code is offered.");
    }
    const redirectUris = [...new Set(uris)];
    const client = { id: `app_${randomBytes(16).toString("base64url")}`, name: label(name) ?? new URL(redirectUris[0]!).hostname, redirectUris, verifiedHost: null, createdAt: this.#store.now() };
    const { db } = this.#store;
    db.transaction(() => {
      // The oldest apps that never connected make room for new ones.
      const { total } = db.get<{ total: number }>("SELECT COUNT(*) AS total FROM oauth_clients")!;
      db.run(
        "DELETE FROM oauth_clients WHERE id IN (SELECT id FROM oauth_clients WHERE id NOT IN (SELECT clientId FROM oauth_grants) ORDER BY createdAt, rowid LIMIT ?)",
        [Math.max(0, total + 1 - MAX_CLIENTS)]
      );
      db.run("INSERT INTO oauth_clients (id, name, redirectUris, createdAt) VALUES (?, ?, ?, ?)", [client.id, client.name, JSON.stringify(redirectUris), client.createdAt]);
    });
    return client;
  }

  #slowDown(address: string): void {
    const now = this.#now();
    const [own, around] = [networkOf(address), networkOf(address, 48)];
    this.#recent = this.#recent.filter(({ at }) => at > now - HOUR_MS).slice(-MAX_REMEMBERED);
    const from = (network: string): number => this.#recent.filter(({ networks }) => networks.includes(network)).length;
    if (from(own) >= PER_ADDRESS_AN_HOUR || from(around) >= AROUND_AN_HOUR) {
      throw new OauthProblem("temporarily_unavailable", "Too many apps registered in the last hour. Try again later.", 429);
    }
    this.#recent.push({ networks: [own, around], at: now });
  }

  /** A client ID metadata document: the app's ID is the address that describes it. */
  async #described(address: string): Promise<Client> {
    const known = this.#documents.get(address);
    if (known && known.until > this.#now()) return this.#use(known);
    let entry: { until: number; client: Client | null; problem: string };
    try {
      entry = { until: this.#now() + DOCUMENT_FRESH_MS, client: readDocument(address, await this.#fetch(address)), problem: "" };
    } catch (error) {
      entry = { until: this.#now() + FAILURE_FRESH_MS, client: null, problem: error instanceof Error ? error.message : "unknown problem" };
    }
    this.#documents.delete(address);
    this.#documents.set(address, entry);
    const oldest = this.#documents.keys().next().value;
    if (this.#documents.size > MAX_DOCUMENTS && oldest !== undefined) this.#documents.delete(oldest);
    return this.#use(entry);
  }

  #use({ client, problem }: { client: Client | null; problem: string }): Client {
    if (client) return client;
    throw new OauthProblem("invalid_client", `BenchLedger could not check who this app is: ${problem}. Try again in a minute.`, 401);
  }
}

/** The address must be written in its one normal form, so that two spellings cannot pass for two apps. */
export function isDocumentAddress(id: string): boolean {
  if (!id.startsWith("https://") || id.length > 500 || !URL.canParse(id)) return false;
  const url = new URL(id);
  return url.href === id && url.pathname !== "/" && url.hash === "" && url.username === "" && url.password === "";
}

function readDocument(address: string, document: unknown): Client {
  const { client_id: id, client_name: name, redirect_uris: uris } = record(document);
  if (id !== address) throw new Error("its description names another app");
  const redirectUris = Array.isArray(uris) ? uris.filter(isAllowedRedirect).slice(0, 50) : [];
  if (redirectUris.length === 0) throw new Error("its description has no address to return to");
  const { hostname } = new URL(address);
  return { id: address, name: label(name) ?? hostname, redirectUris, verifiedHost: hostname };
}

export function redirectFor(client: Client, requested: string): string | null {
  return isAllowedRedirect(requested) && client.redirectUris.some((registered) => matchesRedirect(registered, requested)) ? requested : null;
}

/** Which icon and help the connection gets, judged by where the app lives rather than by its own claim. */
export function kindOf(client: Client, redirectUri: string): string {
  const host = client.verifiedHost ?? new URL(redirectUri).hostname;
  const isOn = (...sites: string[]): boolean => sites.some((site) => host === site || host.endsWith(`.${site}`));
  if (isOn("claude.ai", "claude.com", "anthropic.com")) return "claude";
  if (isOn("chatgpt.com", "openai.com")) return "chatgpt";
  if (isOn("cursor.com", "cursor.sh")) return "cursor";
  if (isOn("vscode.dev", "visualstudio.com")) return "vscode";
  return "other";
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const offers = (value: unknown, wanted: string): boolean => value === undefined || (Array.isArray(value) && value.includes(wanted));

/** One short line of ordinary text. */
function label(value: unknown): string | null {
  const text = typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, 60) : "";
  return text || null;
}
