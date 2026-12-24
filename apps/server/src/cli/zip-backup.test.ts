import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bench } from "@benchledger/core";
import { Access } from "../access/access.js";
import { openTestServer, TEST_SECRET } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";
import { main } from "./main.js";
import { RECORD_TABLES, restoreZip } from "./zip-backup.js";

const YOU = { kind: "person", name: "You" } as const;
type Files = Record<string, Uint8Array>;
const board = randomBytes(700_000);

let root: string;
let server: TestServer;
let zip: Buffer;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "benchledger-zip-"));
  server = await openTestServer();
  const { bench } = server;
  await bench.run("save_project", { name: "Lamp", parts: [{ name: "M3 insert", quantity: 4 }] }, { actor: YOU });
  await bench.run("save_stock", { items: [{ name: "Black PETG", count: 700, unit: "g" }] }, { actor: YOU });
  await bench.addFile(Buffer.from("solid lid"), { name: "Größe ½.stl", project: "Lamp" }, YOU);
  await bench.addFile(board, { name: "board v1.kicad_pcb", project: "Lamp" }, YOU);
  await bench.addFile(Buffer.from("solid lid"), { name: "the same lid.stl" }, YOU);
  zip = await download();
});
afterEach(async () => {
  await server.close();
  rmSync(root, { recursive: true, force: true });
});

const download = async (): Promise<Buffer> => (await server.send("GET", "/api/export")).rawPayload;
const target = (): string => join(root, "restored");
function restore(bytes: Uint8Array = zip) {
  writeFileSync(join(root, "backup.zip"), bytes);
  return restoreZip({ backup: join(root, "backup.zip"), destination: target() });
}
/** The zip after somebody changed it on the way. */
function changed(change: (files: Files) => void): Uint8Array {
  const files = unzipSync(zip);
  change(files);
  return zipSync(files, { level: 0 });
}
const withDatabase = (sql: string): Uint8Array => changed((files) => {
  const path = join(root, "edited.db");
  writeFileSync(path, files["benchledger.db"]!);
  const db = new DatabaseSync(path);
  db.exec(sql);
  db.close();
  files["benchledger.db"] = readFileSync(path);
  rmSync(path);
});
/** Everything a workshop knows about its records. */
const recordsOf = ({ store }: Bench): unknown => [...RECORD_TABLES.map((table) => store.list(table, { includeDeleted: true })), store.listActivity({ limit: 1000 }), store.getSetting("workshop"), store.search("lid")];

async function reopened<T>(look: (bench: Bench) => T | Promise<T>): Promise<T> {
  const bench = await Bench.open({ dir: target(), analyse: false });
  try {
    return await look(bench);
  } finally {
    await bench.close();
  }
}

describe("putting a downloaded backup back", () => {
  it("brings back every record and file, and nothing else is left lying around", async () => {
    expect(await restore()).toMatchObject({ folder: target(), files: 3, damaged: [], removed: 0 });
    expect(readdirSync(target()).sort()).toEqual(["benchledger.db", "files"]);
    expect(readdirSync(join(target(), "files", "incoming"))).toEqual([]);
    await reopened(async (bench) => {
      expect(recordsOf(bench)).toEqual(recordsOf(server.bench));
      for (const { sha256 } of server.bench.store.list("files")) expect((await bench.files.read(sha256)).equals(await server.bench.files.read(sha256))).toBe(true);
      // It goes on where it stopped.
      expect(await bench.run("save_project", { name: "Next" }, { actor: YOU })).toMatchObject({ project: { id: "P-2" } });
    });
  });

  it("also takes the folder a browser unpacked it to", async () => {
    const folder = join(root, "benchledger-2026-12-23");
    for (const [name, bytes] of Object.entries(unzipSync(zip))) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), bytes);
    }
    expect(await restoreZip({ backup: folder, destination: target() })).toMatchObject({ files: 3, damaged: [] });
    await reopened((bench) => expect(recordsOf(bench)).toEqual(recordsOf(server.bench)));
    await expect(restoreZip({ backup: folder, destination: join(folder, "inside") })).rejects.toThrow(/outside the backup/u);
  });

  it("names what is missing or damaged and brings back the rest", async () => {
    const result = await restore(changed((files) => {
      const name = Object.keys(files).find((one) => one.startsWith("files/F-2 "))!;
      files[name] = Buffer.from("something else");
      delete files["files/F-1 Größe ½.stl"];
    }));
    // F-1 has the same contents as F-3, which is there.
    expect(result).toMatchObject({ files: 2, damaged: ["F-2 board v1.kicad_pcb"] });
    await reopened((bench) => expect(bench.store.list("files")).toHaveLength(3));
  });

  it("never writes over anything, and can be tried again after a problem", async () => {
    await expect(restore(zip.subarray(0, zip.length / 2))).rejects.toThrow(/damaged or not complete\. Download the backup again/u);
    expect(existsSync(target())).toBe(false);
    await restore();
    await expect(restore()).rejects.toThrow(/not empty/u);
  });
});

describe("a zip that somebody changed", () => {
  it("cannot put a file anywhere but in the new folder", async () => {
    const evil = Buffer.from("evil");
    await restore(changed((files) => Object.assign(files, { "../evil.txt": evil, "files/F-1 ../../../evil.txt": evil, "/evil.txt": evil, "files/blobs/evil.txt": evil })));
    expect(readdirSync(root).sort()).toEqual(["backup.zip", "restored"]);
    expect(readdirSync(join(target(), "files", "blobs")).every((name) => /^[0-9a-f]{2}$/u.test(name))).toBe(true);
    rmSync(target(), { recursive: true });

    const { damaged } = await restore(withDatabase("UPDATE files SET sha256 = '../../../../evil', name = 'a' || char(27) || '[2J.stl' WHERE id = 'F-2'"));
    expect(damaged).toEqual(["F-2 a [2J.stl"]);
    expect(readdirSync(root).sort()).toEqual(["backup.zip", "restored"]);
  });

  it("cannot bring its own key or password", async () => {
    await restore(withDatabase(`
      CREATE TABLE access_tokens (id TEXT PRIMARY KEY, name TEXT, client TEXT, scope TEXT, via TEXT, hash TEXT, audience TEXT, createdAt TEXT, lastUsedAt TEXT, expiresAt TEXT);
      INSERT INTO access_tokens VALUES ('K-9', 'Stranger', 'other', 'write', 'token', 'abc', NULL, '2026-01-01', NULL, NULL);
      INSERT INTO settings VALUES ('access', '{"mode":"password","passwordHash":"theirs"}');
    `));
    await reopened((bench) => {
      const access = new Access({ store: bench.store, config: server.config, secret: TEST_SECRET });
      expect([access.mode, access.tokens.list()]).toEqual(["open", []]);
    });
  });

  it.each<[string, () => Uint8Array, RegExp]>([
    ["is not a zip", () => Buffer.from("hello"), /damaged or not complete/u],
    ["has no database", () => changed((files) => delete files["benchledger.db"]), /not a BenchLedger backup\. It has no benchledger\.db/u],
    ["has something else in its place", () => changed((files) => (files["benchledger.db"] = Buffer.from("hello ".repeat(500)))), /not a BenchLedger workshop, or it is damaged/u],
    ["has an empty database", () => changed((files) => (files["benchledger.db"] = new Uint8Array())), /not a BenchLedger workshop/u],
    ["has another program's database", () => withDatabase("DROP TABLE activity"), /not a BenchLedger workshop/u],
    ["wants to run something later", () => withDatabase("CREATE TRIGGER later AFTER INSERT ON activity BEGIN DELETE FROM items; END"), /not a BenchLedger workshop/u],
    ["is from a newer version", () => withDatabase("PRAGMA user_version = 999"), /made by a newer BenchLedger\. Update BenchLedger/u],
    ["lost part of its database", () => changed((files) => files["benchledger.db"]!.fill(7, 4096 * 5, 4096 * 9)), /damaged/u]
  ])("is refused when it %s, and leaves nothing behind", async (_, make, message) => {
    await expect(restore(make())).rejects.toThrow(message);
    expect(existsSync(target())).toBe(false);
  });
});

describe("the restore command", () => {
  let output: string[];
  let notes: string[];
  const run = (...argv: string[]): Promise<number> => {
    [output, notes] = [[], []];
    return main(argv, { out: (text) => output.push(text), note: (text) => notes.push(text), askSecret: async () => "" }, {});
  };

  it("says what it did, what is not there and what is left to do", async () => {
    writeFileSync(join(root, "backup.zip"), zip);
    expect(await run("restore", join(root, "backup.zip"), target())).toBe(0);
    expect(output.join()).toBe(`Restored the database and 3 files to ${target()}, all checked. The backup has no password and no keys in it, so set a password and connect your assistants again. Start it with:\n\n  benchledger --data ${target()}`);
    expect(notes).toEqual([]);
    rmSync(target(), { recursive: true });

    await server.bench.run("remove", { id: "F-2" }, { actor: YOU });
    const gone = await server.bench.addFile(Buffer.from("gone"), { name: "gone.txt" }, YOU);
    rmSync(server.bench.files.path(gone.sha256));
    writeFileSync(join(root, "backup.zip"), await download());
    expect(await run("restore", join(root, "backup.zip"), target())).toBe(0);
    expect(notes).toEqual([
      "The contents of 1 file are missing from this backup or damaged:\n  F-4 gone.txt",
      "Not in this backup: the contents of 1 file that had been removed. Undo cannot bring those back."
    ]);
  });

  it("says when there is no backup there", async () => {
    expect(await run("restore", join(root, "nowhere.zip"), target())).toBe(1);
    expect(notes.join()).toMatch(/There is nothing at .+nowhere\.zip/u);
    expect(existsSync(target())).toBe(false);
  });
});
