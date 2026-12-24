import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bench } from "@benchledger/core";
import { connections } from "./connections.js";
import type { Connections } from "./connections.js";
import { createTokenService } from "./tokens.js";
import type { TokenService } from "./types.js";

let bench: Bench;
let tokens: TokenService;
let all: Connections;

beforeEach(async () => {
  bench = await Bench.open({ analyse: false });
  tokens = createTokenService(bench.store, { publicBaseUrl: "https://bench.example" });
  all = connections(bench.store, tokens);
});
afterEach(() => bench.close());

/** An upload link that a connected assistant asked for, by its ticket. */
async function link(name: string): Promise<string> {
  const { upload } = await bench.run("add_file", { name: "collar.stl" }, { actor: { kind: "agent", name } });
  return upload!.url.split("/").at(-1)!;
}
async function* bytes(): AsyncGenerator<Uint8Array> {
  yield new TextEncoder().encode("solid");
}

describe("ending a connection", () => {
  it("also ends the upload links it asked for, even under an earlier name", async () => {
    const { token } = tokens.create({ name: "Codex", client: "codex", scope: "write" });
    const ticket = await link("Codex");
    all.rename(token.id, "Old laptop");
    expect(bench.uploadTicket(ticket).name).toBe("collar.stl");
    expect(all.end("K-99")).toBe(false);
    expect(bench.uploadTicket(ticket).name).toBe("collar.stl");
    expect(all.end(token.id)).toBe(true);
    expect(() => bench.uploadTicket(ticket)).toThrow(/upload link/u);
    await expect(bench.completeUpload(ticket, bytes())).rejects.toThrow(/upload link/u);
    expect(bench.store.count("files")).toBe(0);
  });

  it("does not let an upload finish that had begun before", async () => {
    const { token } = tokens.create({ name: "Codex", client: "codex", scope: "write" });
    const ticket = await link("Codex");
    async function* slowly(): AsyncGenerator<Uint8Array> {
      yield new TextEncoder().encode("solid");
      all.end(token.id);
      yield new TextEncoder().encode(" endsolid");
    }
    await expect(bench.completeUpload(ticket, slowly())).rejects.toThrow(/upload link/u);
    expect(bench.store.count("files")).toBe(0);
  });

  it("ends every link when everything is disconnected", async () => {
    tokens.create({ name: "Codex", client: "codex", scope: "write" });
    const [one, two] = [await link("Codex"), await link("Claude Code")];
    all.endAll();
    for (const ticket of [one, two]) expect(() => bench.uploadTicket(ticket)).toThrow(/upload link/u);
  });
});
