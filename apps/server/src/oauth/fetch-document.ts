/**
 * Fetches a small JSON document from an address a stranger chose.
 *
 * Without care that would let anyone make this server call machines on the
 * owner's own network. So: https on the usual port, public addresses only, a
 * connection to exactly the address that was checked, no redirects, and firm
 * limits on size and time.
 */
import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { request } from "node:https";
import type { RequestOptions } from "node:https";
import type { ClientRequest, IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { isPublicAddress } from "./public-address.js";

const MAX_BYTES = 64 * 1024;
const TIME_LIMIT_MS = 5000;

/** The outside world, replaceable in tests. */
export interface Network {
  resolve(host: string): Promise<LookupAddress[]>;
  isAllowed(address: string): boolean;
  request(options: RequestOptions, onResponse: (response: IncomingMessage) => void): ClientRequest;
  port: number;
  timeLimitMs: number;
}

const INTERNET: Network = {
  resolve: (host) => lookup(host, { all: true }),
  isAllowed: isPublicAddress,
  request,
  port: 443,
  timeLimitMs: TIME_LIMIT_MS
};

/** Resolves to the parsed JSON. Rejects with a plain reason. */
export async function fetchDocument(address: string, network: Network = INTERNET): Promise<unknown> {
  const url = new URL(address);
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") throw new Error("the address is not a plain https address");
  if (isIP(url.hostname.replace(/^\[|\]$/gu, "")) !== 0) throw new Error("the address is a number instead of a name");

  const signal = AbortSignal.timeout(network.timeLimitMs);
  const addresses = await before(signal, network.resolve(url.hostname));
  if (addresses.length === 0 || !addresses.every(({ address: ip }) => network.isAllowed(ip))) throw new Error("the address is not on the public internet");
  return before(signal, download(url, addresses, network, signal));
}

function download(url: URL, addresses: LookupAddress[], network: Network, signal: AbortSignal): Promise<unknown> {
  return new Promise((done, fail) => {
    const call = network.request({
      host: url.hostname,
      port: network.port,
      path: url.pathname + url.search,
      headers: { host: url.host, accept: "application/json", "user-agent": "BenchLedger" },
      agent: false,
      signal,
      // Hands over the addresses already checked, so a second DNS answer cannot lead elsewhere.
      lookup: (_host, options, callback) => {
        const [first] = addresses;
        if (options.all) callback(null, addresses);
        else callback(null, first!.address, first!.family);
      }
    }, (response) => {
      const { statusCode, headers } = response;
      const stop = (reason: string): void => {
        response.destroy();
        fail(new Error(reason));
      };
      if (statusCode !== 200) return stop(`the address answered ${statusCode ?? "nothing"}`);
      if (!/^application\/(?:[\w.-]+\+)?json\b/iu.test(headers["content-type"] ?? "")) return stop("the answer is not JSON");
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) stop("the answer is too long");
        else chunks.push(chunk);
      });
      response.on("error", fail);
      response.on("end", () => {
        try {
          done(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          fail(new Error("the answer is not JSON"));
        }
      });
    });
    call.on("error", fail);
    call.end();
  });
}

/** A name server that never answers cannot be cancelled, only left behind. */
function before<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((done, fail) => {
    signal.addEventListener("abort", () => fail(new Error("the address took too long to answer")), { once: true });
    work.then(done, (error: unknown) => fail(signal.aborted ? new Error("the address took too long to answer") : error));
  });
}
