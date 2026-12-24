import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Db } from "./db.js";

/** Another program that has the database to itself for a moment. */
const HOLDER = `
  const { DatabaseSync } = require("node:sqlite");
  const { parentPort, workerData } = require("node:worker_threads");
  const db = new DatabaseSync(workerData);
  db.exec("CREATE TABLE IF NOT EXISTS held (n); BEGIN EXCLUSIVE");
  parentPort.postMessage("held");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
  db.exec("COMMIT");
  db.close();
`;

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "bench-db-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("a database that others use too", () => {
  it("waits its turn when another program opens or closes the workshop at the same moment", async () => {
    const path = join(dir, "busy.db");
    const holder = new Worker(HOLDER, { eval: true, workerData: path });
    const gone = new Promise((done) => holder.once("exit", done));
    await new Promise((done) => holder.once("message", done));
    const db = new Db(path);
    expect(db.get("SELECT COUNT(*) AS n FROM held")).toEqual({ n: 0 });
    db.close();
    await gone;
  });
});

describe("a disk that is full", () => {
  it("says so, keeps nothing of the change, and goes on once there is room", () => {
    const db = new Db(join(dir, "full.db"));
    db.exec("CREATE TABLE notes (body TEXT); PRAGMA max_page_count = 8");
    const write = (letters: number): void => db.transaction(() => {
      db.run("INSERT INTO notes VALUES ('first')");
      db.run("INSERT INTO notes VALUES (?)", ["x".repeat(letters)]);
    });
    expect(() => write(200_000)).toThrow(expect.objectContaining({ code: "busy", message: "The disk is full, so nothing was saved. Free some space, then try again." }));
    expect(db.inTransaction).toBe(false);
    expect(db.get("SELECT COUNT(*) AS n FROM notes")).toEqual({ n: 0 });
    write(10);
    expect(db.get("SELECT COUNT(*) AS n FROM notes")).toEqual({ n: 2 });
    db.close();
  });

  it("does not write to the disk what it could not finish, also inside another change", () => {
    const db = new Db(join(dir, "nested.db"));
    db.exec("CREATE TABLE notes (body TEXT); PRAGMA max_page_count = 8");
    expect(() => db.transaction(() => {
      db.run("INSERT INTO notes VALUES ('outer')");
      db.transaction(() => db.run("INSERT INTO notes VALUES (?)", ["x".repeat(200_000)]));
    })).toThrow(/disk is full/u);
    expect(db.get("SELECT COUNT(*) AS n FROM notes")).toEqual({ n: 0 });
    db.close();
  });
});

it("has a saved change on the disk before it says that it is saved", () => {
  const db = new Db(join(dir, "sure.db"));
  expect(db.get("PRAGMA synchronous")).toEqual({ synchronous: 2 });
  expect(db.get("PRAGMA journal_mode")).toEqual({ journal_mode: "wal" });
  db.close();
});
