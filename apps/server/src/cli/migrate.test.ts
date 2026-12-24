import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { describe as describeReport } from "./migrate.js";
import { main } from "./main.js";
import type { Io } from "./io.js";

// The synthetic old workshop belongs to the core's tests, outside what this package compiles.
const fixtures = new URL("../../../../packages/core/src/legacy/testing/install.ts", import.meta.url).href;
const { currentInstall, fingerprint } = (await import(fixtures)) as { currentInstall(): { finish(): string }; fingerprint(folder: string): string };

let root: string;
let notes: string[];
let io: Io;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "benchledger-migrate-"));
  notes = [];
  io = { out: (text) => notes.push(text), note: (text) => notes.push(text), askSecret: async () => "" };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("migrate", () => {
  it("refuses folders that cannot be right, and makes nothing", async () => {
    const fresh = join(root, "new");
    const run = (source: string, data = fresh) => main(["migrate", source, "--data", data], io, {});
    expect(await run(join(root, "nowhere"))).toBe(1);
    mkdirSync(join(root, "current"));
    writeFileSync(join(root, "current", "benchledger.db"), "");
    expect(await run(join(root, "current"))).toBe(1);
    expect(await run(root, root)).toBe(1);
    expect(notes).toEqual([expect.stringMatching(/There is no folder/u), expect.stringMatching(/already in the new format/u), expect.stringMatching(/are the same/u)]);
    expect(existsSync(fresh)).toBe(false);
  });

  it("shows what would come over, then brings it over, and leaves the old folder as it was", async () => {
    const old = currentInstall().finish();
    const before = fingerprint(old);
    const data = join(root, "new");
    const run = (...args: string[]) => main([...args, "--data", data], io, {});

    expect(await run("migrate", old, "--dry-run")).toBe(0);
    expect(notes.at(-1)).toMatch(/Nothing was changed/u);
    expect(existsSync(data)).toBe(false);

    expect(await run("migrate", old)).toBe(0);
    expect(notes.at(-2)).toMatch(/^This came over:\n {2}items +10 of 10\n/u);
    expect(notes.at(-1)).toContain(`benchledger --data ${data}`);
    expect(await run("backup", join(root, "backup"))).toBe(0);
    expect(existsSync(join(root, "backup", "benchledger.db"))).toBe(true);
    expect(fingerprint(old)).toBe(before);

    // Starting on the old folder itself would look like losing everything.
    notes = [];
    expect(await main(["serve", "--data", old, "--port", "0"], io, {})).toBe(1);
    expect(notes[0]).toContain(`benchledger migrate ${old}`);
  });

  it("says what came over and what did not", () => {
    const report = { source: "/old", counts: { items: { found: 12, imported: 12 }, "build guides": { found: 0, imported: 0 }, projects: { found: 3, imported: 2 } }, warnings: ["A photo is missing."], skipped: ["1 project you had removed."], dryRun: false };
    expect(describeReport(report)).toBe("This came over:\n  items     12 of 12\n  projects  2 of 3\n\nWorth checking by hand:\n  - A photo is missing.\n\nLeft behind on purpose:\n  - 1 project you had removed.");
    expect(describeReport({ ...report, counts: {}, warnings: [], skipped: [], dryRun: true })).toBe("This would come over:\n  nothing, the old workshop is empty");
  });
});
