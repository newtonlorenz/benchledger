import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Bench } from "@benchledger/core";
import { createBackup, dailyBackup, keepDailyBackups, restoreBackup, verifyBackup } from "./backup.js";

const YOU = { kind: "person", name: "You" } as const;
let root: string;
let bench: Bench;
let dataDir: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "benchledger-backup-"));
  dataDir = join(root, "data");
  bench = await Bench.open({ dir: dataDir, analyse: false });
  await bench.run("save_project", { name: "Lamp" }, { actor: YOU });
  await bench.addFile(Buffer.from("solid lid"), { name: "lid.stl", project: "Lamp" }, YOU);
  await bench.addFile(Buffer.from("first notes"), { name: "notes.txt" }, YOU);
});
afterEach(async () => {
  await bench.close();
  rmSync(root, { recursive: true, force: true });
});

const backup = (destination = join(root, "backup")) => createBackup({ dataDir, destination, version: "1.0.0" });

describe("backing up", () => {
  it("copies everything while the workshop is in use, and proves it", async () => {
    await bench.run("remove", { id: "F-2" }, { actor: YOU });
    const result = await backup();
    // Changes made afterwards are not in it.
    await bench.run("save_project", { name: "Later" }, { actor: YOU });
    expect(result).toMatchObject({ files: 2, damaged: [] });
    expect(readdirSync(result.folder).sort()).toEqual(["benchledger.db", "files", "manifest.json"]);
    expect(statSync(join(result.folder, "benchledger.db")).mode & 0o077).toBe(0);

    const restored = await restoreBackup({ backup: result.folder, destination: join(root, "restored") });
    const copy = await Bench.open({ dir: restored.folder, analyse: false });
    try {
      expect(copy.store.list("projects").map((project) => project.name)).toEqual(["Lamp"]);
      await copy.run("undo", {}, { actor: YOU });
      const { text } = await copy.run("read_file", { file: "F-2" }, { actor: YOU });
      expect(text).toBe("first notes");
    } finally {
      await copy.close();
    }
  });

  it("does not take secrets that would let someone sign in", async () => {
    writeFileSync(join(dataDir, "session.key"), "do not copy");
    const { folder } = await backup();
    expect(existsSync(join(folder, "session.key"))).toBe(false);
  });

  it("says so when a file was already missing or damaged", async () => {
    const [lid, notes] = bench.store.list("files");
    rmSync(bench.files.path(lid!.sha256));
    writeFileSync(bench.files.path(notes!.sha256), "edited behind our back");
    const result = await backup();
    expect(result.files).toBe(0);
    expect(result.damaged.sort()).toEqual(["F-1 lid.stl", "F-2 notes.txt"]);
    await expect(verifyBackup(result.folder)).resolves.toBeDefined();
  });

  it("refuses places that make no sense", async () => {
    await expect(backup(join(dataDir, "inside"))).rejects.toThrow(/outside the workshop/u);
    await expect(backup(dataDir)).rejects.toThrow(/outside the workshop/u);
    await expect(backup(root)).rejects.toThrow(/not empty/u);
    await expect(createBackup({ dataDir: join(root, "nowhere"), destination: join(root, "b"), version: "1" })).rejects.toThrow(/no workshop/u);
    expect(existsSync(join(root, "nowhere"))).toBe(false);
  });
});

describe("restoring", () => {
  it("never writes over anything", async () => {
    const { folder } = await backup();
    await expect(restoreBackup({ backup: folder, destination: dataDir })).rejects.toThrow(/not empty/u);
    await expect(restoreBackup({ backup: folder, destination: join(folder, "x") })).rejects.toThrow(/outside the backup/u);
  });

  it("refuses a backup that is unfinished or has changed", async () => {
    const { folder } = await backup();
    const restore = () => restoreBackup({ backup: folder, destination: join(root, "restored") });
    const manifest = readFileSync(join(folder, "manifest.json"), "utf8");
    const blob = JSON.parse(manifest).entries[1].path as string;

    const intact = readFileSync(join(folder, blob));
    writeFileSync(join(folder, blob), "x".repeat(intact.length));
    await expect(restore()).rejects.toThrow(/damaged/u);
    rmSync(join(folder, blob));
    await expect(restore()).rejects.toThrow(/missing or has changed/u);
    writeFileSync(join(folder, blob), intact);

    for (const broken of ["not json", "{}", manifest.replace("benchledger-backup", "other"), manifest.replace(blob, "../../outside"), manifest.replace("benchledger.db", "other.db")]) {
      writeFileSync(join(folder, "manifest.json"), broken);
      await expect(restore(), broken.slice(0, 20)).rejects.toThrow(/damaged or from a newer/u);
    }
    rmSync(join(folder, "manifest.json"));
    await expect(restore()).rejects.toThrow(/not a finished/u);
    expect(existsSync(join(root, "restored"))).toBe(false);
  });

  it("has previews made again, because they are not in the backup", async () => {
    const { sha256 } = bench.store.list("files")[0]!;
    bench.store.db.run("INSERT OR REPLACE INTO file_analysis (sha256, status, meta, hasThumb, viewable, analyser, at) VALUES (?, 'ready', '{}', 1, 1, 1, '')", [sha256]);
    const { folder } = await backup();
    await restoreBackup({ backup: folder, destination: join(root, "restored") });
    const db = new DatabaseSync(join(root, "restored", "benchledger.db"));
    expect(db.prepare("SELECT COUNT(*) AS n FROM file_analysis").get()).toMatchObject({ n: 0 });
    db.close();
  });
});

describe("the daily copy", () => {
  const names = () => readdirSync(join(dataDir, "backups")).sort();

  it("is made once a day and kept for seven", async () => {
    mkdirSync(join(dataDir, "backups"));
    writeFileSync(join(dataDir, "backups", "my own copy.db"), "leave me");
    for (let day = 10; day < 20; day += 1) {
      expect(await dailyBackup(dataDir, new Date(`2026-12-${day}T08:00:00Z`))).toMatch(`benchledger-2026-12-${day}.db`);
      expect(await dailyBackup(dataDir, new Date(`2026-12-${day}T20:00:00Z`))).toBeNull();
    }
    expect(names()).toEqual([...Array.from({ length: 7 }, (_, n) => `benchledger-2026-12-${n + 13}.db`), "my own copy.db"]);
    const db = new DatabaseSync(join(dataDir, "backups", "benchledger-2026-12-19.db"), { readOnly: true });
    expect(db.prepare("SELECT name FROM projects").get()).toMatchObject({ name: "Lamp" });
    db.close();
  });

  it("starts over when an earlier attempt was cut short", async () => {
    mkdirSync(join(dataDir, "backups"));
    writeFileSync(join(dataDir, "backups", "benchledger-2026-12-24.db.partial"), "half");
    await dailyBackup(dataDir, new Date("2026-12-24T08:00:00Z"));
    expect(names()).toEqual(["benchledger-2026-12-24.db"]);
  });

  it("reports a problem without stopping the server", async () => {
    const problems: unknown[] = [];
    copyFileSync(join(dataDir, "benchledger.db"), join(dataDir, "backups"));
    const stop = keepDailyBackups(dataDir, (error) => problems.push(error));
    await stop();
    expect(problems).toHaveLength(1);
  });
});
