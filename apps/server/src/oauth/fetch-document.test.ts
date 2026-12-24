import { createServer, request as httpRequest } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { fetchDocument } from "./fetch-document.js";
import type { Network } from "./fetch-document.js";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** A site that says it is app.example but runs here, without TLS. */
async function site(answer: (response: ServerResponse, request: IncomingMessage) => void, changes: Partial<Network> = {}): Promise<Network & { visits: IncomingMessage[] }> {
  const visits: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    visits.push(request);
    answer(response, request);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return {
    visits,
    resolve: async () => [{ address: "127.0.0.1", family: 4 }],
    isAllowed: () => true,
    request: (options, onResponse) => httpRequest({ ...options, agent: false }, onResponse),
    port: (server.address() as AddressInfo).port,
    timeLimitMs: 2000,
    ...changes
  };
}

const json = (response: ServerResponse, body: string, type = "application/json"): void => {
  response.writeHead(200, { "content-type": type }).end(body);
};
const ADDRESS = "https://app.example/client.json?v=1";

describe("fetchDocument", () => {
  it("reads a small JSON document and says as little as possible about itself", async () => {
    const network = await site((response) => json(response, '{"client_id":"x"}'));
    expect(await fetchDocument(ADDRESS, network)).toEqual({ client_id: "x" });
    const [visit] = network.visits;
    expect(visit!.url).toBe("/client.json?v=1");
    expect(visit!.headers).toMatchObject({ host: "app.example", "user-agent": "BenchLedger" });
    expect(visit!.headers).not.toHaveProperty("cookie");
  });

  it("accepts JSON under its other names", async () => {
    expect(await fetchDocument(ADDRESS, await site((response) => json(response, "{}", "application/cimd+json; charset=utf-8")))).toEqual({});
  });

  it.each([
    ["http://app.example/a", "plain https address"],
    ["https://app.example:8443/a", "plain https address"],
    ["https://maker@app.example/a", "plain https address"],
    ["https://127.0.0.1/a", "number instead of a name"],
    ["https://2130706433/a", "number instead of a name"],
    ["https://[::1]/a", "number instead of a name"]
  ])("does not even look up %s", async (address, reason) => {
    let asked = false;
    const network = await site((response) => json(response, "{}"), { resolve: async () => { asked = true; return []; } });
    await expect(fetchDocument(address, network)).rejects.toThrow(reason);
    expect(asked).toBe(false);
  });

  it("stays away when any of the addresses is on a private network", async () => {
    const network = await site((response) => json(response, "{}"), {
      resolve: async () => [{ address: "1.1.1.1", family: 4 }, { address: "192.168.1.1", family: 4 }],
      isAllowed: (address) => address === "1.1.1.1"
    });
    await expect(fetchDocument(ADDRESS, network)).rejects.toThrow("not on the public internet");
    await expect(fetchDocument(ADDRESS, { ...network, resolve: async () => [] })).rejects.toThrow("not on the public internet");
    expect(network.visits).toEqual([]);
  });

  it("asks for the address once and goes exactly there", async () => {
    let lookups = 0;
    const network = await site((response) => json(response, "{}"), {
      resolve: async () => {
        lookups += 1;
        // A second answer would lead somewhere else.
        return [{ address: lookups === 1 ? "127.0.0.1" : "127.0.0.9", family: 4 }];
      }
    });
    await fetchDocument(ADDRESS, network);
    expect([lookups, network.visits.length]).toEqual([1, 1]);
  });

  it("does not follow redirects", async () => {
    const network = await site((response) => response.writeHead(302, { location: "http://127.0.0.1/" }).end());
    await expect(fetchDocument(ADDRESS, network)).rejects.toThrow("answered 302");
    expect(network.visits).toHaveLength(1);
  });

  it.each([
    ["a web page", "<html>", "text/html"],
    ["broken JSON", "{", "application/json"]
  ])("refuses %s", async (_name, body, type) => {
    await expect(fetchDocument(ADDRESS, await site((response) => json(response, body, type)))).rejects.toThrow("not JSON");
  });

  it("stops reading when it gets too long", async () => {
    await expect(fetchDocument(ADDRESS, await site((response) => json(response, JSON.stringify("x".repeat(70_000)))))).rejects.toThrow("too long");
  });

  it("does not wait for a slow site or name server", async () => {
    const silent = await site(() => undefined, { timeLimitMs: 60 });
    await expect(fetchDocument(ADDRESS, silent)).rejects.toThrow("took too long");
    await expect(fetchDocument(ADDRESS, { ...silent, resolve: () => new Promise(() => undefined) })).rejects.toThrow("took too long");
  });

  it("passes on that nothing answers", async () => {
    const network = await site(() => undefined, { port: 9 });
    await expect(fetchDocument(ADDRESS, network)).rejects.toThrow("ECONNREFUSED");
  });
});
