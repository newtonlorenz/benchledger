import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bench } from "@benchledger/core";
import { Clients, isDocumentAddress, kindOf, redirectFor } from "./clients.js";
import { Grants } from "./grants.js";
import { openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";

const ID = "https://chatgpt.com/oauth/client.json";
const CALLBACK = "https://chatgpt.com/connector_platform_oauth_redirect";

let server: TestServer;
let clock: { now: Date };
beforeEach(async () => {
  clock = { now: new Date("2026-12-23T12:00:00.000Z") };
  server = await openTestServer({}, { now: () => clock.now });
});
afterEach(() => server.close());

const later = (seconds: number): void => {
  clock.now = new Date(clock.now.getTime() + seconds * 1000);
};

function clientsWith(answer: (address: string) => unknown): { clients: Clients; asked: string[] } {
  const asked: string[] = [];
  const clients = new Clients({
    store: server.bench.store,
    fetchClientDocument: async (address) => {
      asked.push(address);
      return answer(address);
    }
  });
  return { clients, asked };
}

describe("an app that describes itself on its own site", () => {
  it("is who its address says, whatever it calls itself", async () => {
    const { clients } = clientsWith(() => ({ client_id: ID, client_name: "ChatGPT", redirect_uris: [CALLBACK, "http://not.example/cb", "javascript:alert(1)"] }));
    const client = await clients.find(ID);
    expect(client).toEqual({ id: ID, name: "ChatGPT", redirectUris: [CALLBACK], verifiedHost: "chatgpt.com" });
    expect(redirectFor(client, CALLBACK)).toBe(CALLBACK);
    expect(redirectFor(client, "http://not.example/cb")).toBeNull();
    expect(kindOf(client, CALLBACK)).toBe("chatgpt");
  });

  it("is looked up once an hour", async () => {
    const { clients, asked } = clientsWith(() => ({ client_id: ID, redirect_uris: [CALLBACK] }));
    expect((await clients.find(ID)).name).toBe("chatgpt.com");
    await clients.find(ID);
    expect(asked).toHaveLength(1);
    later(3601);
    await clients.find(ID);
    expect(asked).toHaveLength(2);
  });

  it.each([
    ["names another app", { client_id: "https://evil.example/client.json", redirect_uris: [CALLBACK] }, "names another app"],
    ["has nowhere to return to", { client_id: ID }, "no address to return to"],
    ["is not an object", ["x"], "names another app"]
  ])("is refused when its description %s", async (_name, document, reason) => {
    const { clients } = clientsWith(() => document);
    await expect(clients.find(ID)).rejects.toThrow(reason);
  });

  it("is not looked up again at once after a failure", async () => {
    let down = true;
    const { clients, asked } = clientsWith(() => {
      if (down) throw new Error("the address answered 503");
      return { client_id: ID, redirect_uris: [CALLBACK] };
    });
    await expect(clients.find(ID)).rejects.toThrow("the address answered 503");
    down = false;
    await expect(clients.find(ID)).rejects.toThrow("Try again in a minute");
    expect(asked).toHaveLength(1);
    later(61);
    expect((await clients.find(ID)).id).toBe(ID);
  });

  it("does not fill the memory with descriptions", async () => {
    const { clients, asked } = clientsWith((address) => ({ client_id: address, redirect_uris: [CALLBACK] }));
    for (let count = 0; count < 101; count += 1) await clients.find(`https://app.example/${count}`);
    await clients.find("https://app.example/0");
    expect(asked).toHaveLength(102);
  });

  it.each(["https://app.example", "https://app.example/", "http://app.example/a", "https://APP.example/a", "https://app.example/a/../b", "https://app.example:443/a", "https://app.example/a#b", "https://me@app.example/a", "app_123"])("does not use %s as an address", (id) => {
    expect(isDocumentAddress(id)).toBe(false);
  });
});

describe("registered apps", () => {
  it("make room for new ones, except those the owner connected", async () => {
    const { clients } = clientsWith(() => null);
    const grants = new Grants(server.bench.store, server.access.tokens);
    const register = (index: number) => clients.register({ client_name: `App ${index}`, redirect_uris: ["https://app.example/cb"] }, `address ${index}`);
    const kept = register(0);
    const dropped = register(1);
    grants.createCode({ clientId: kept.id, clientName: kept.name, kind: "other", scope: "read", resource: "https://bench.example/mcp", redirectUri: "https://app.example/cb", codeChallenge: "x" });
    for (let index = 2; index < 201; index += 1) register(index);
    expect((await clients.find(kept.id)).name).toBe("App 0");
    await expect(clients.find(dropped.id)).rejects.toThrow("does not know this app");
    expect(server.bench.store.db.get("SELECT COUNT(*) AS total FROM oauth_clients")).toEqual({ total: 200 });
  });

  it("cannot be kept out by a stranger who registers many", async () => {
    const { clients } = clientsWith(() => null);
    const register = (address: string) => clients.register({ redirect_uris: ["https://app.example/cb"] }, address);
    const refused = (address: string) => expect(() => register(address), address).toThrow("Too many apps");
    for (let index = 0; index < 10; index += 1) register(`2001:db8:1:1::${index}`);
    refused("2001:db8:1:1::ffff");
    for (let index = 0; index < 30; index += 1) register(`2001:db8:1:${100 + index}::1`);
    refused("2001:db8:1:999::1");
    for (let index = 0; index < 150; index += 1) register(`198.51.100.${index}`);
    const mine = register("203.0.113.5");
    expect((await clients.find(mine.id)).id).toBe(mine.id);
    later(3601);
    expect(register("2001:db8:1:1::ffff").name).toBe("app.example");
  });

  it("are recognised by where they return to, not by their name", () => {
    const { clients } = clientsWith(() => null);
    const claimed = clients.register({ client_name: "Claude", redirect_uris: ["https://claude.ai.evil.example/cb"] }, "a");
    expect(kindOf(claimed, "https://claude.ai.evil.example/cb")).toBe("other");
    expect(kindOf(claimed, "https://claude.ai/cb")).toBe("claude");
    expect(kindOf(claimed, "https://www.cursor.com/cb")).toBe("cursor");
    expect(kindOf(claimed, "https://vscode.dev/redirect")).toBe("vscode");
  });
});

it("the tables survive opening the workshop again", async () => {
  const bench = await Bench.open({ analyse: false });
  const first = new Clients({ store: bench.store });
  new Grants(bench.store, server.access.tokens);
  const { id } = first.register({ redirect_uris: ["https://app.example/cb"] }, "a");
  expect((await new Clients({ store: bench.store }).find(id)).id).toBe(id);
  await bench.close();
});
