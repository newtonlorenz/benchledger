import { describe, expect, it } from "vitest";
import type { BenchFile, Need, ProjectDetail, Run, Version } from "@benchledger/core/contract";
import { isBlank, wasMade } from "./next-step.js";
import { blocking, fold, handover, latestRuns, pictureFrom, pictureOf, placesOf, readTags, sizeOf, versionFor, withoutName } from "./overview-state.js";

const version = (number: number, extra: Partial<Version> = {}): Version => ({ id: `V-${number}`, label: `v${number}`, number, isCurrent: false, verdict: "untested", partsSnapshot: null, ...extra }) as Version;
const none = { total: 0, have: 0, ordered: 0, buy: 0, decide: 0, make: 0, check: 0 };
const project = (extra: Partial<ProjectDetail> = {}): ProjectDetail => {
  const versions = (extra.allVersions ?? [version(1, { isCurrent: true })]) as Version[];
  return { id: "P-1", name: "Lamp", stage: "make", archivedAt: null, coverId: null, parts: none, needs: [], steps: [], checks: [], runs: [], files: [], tasks: [], allVersions: versions, versions, currentVersion: versions.find((row) => row.isCurrent) ?? null, ...extra } as unknown as ProjectDetail;
};
const step = (done: boolean): ProjectDetail["steps"][number] => ({ done }) as ProjectDetail["steps"][number];
const file = (id: string, extra: Partial<BenchFile> = {}): BenchFile => ({ id, kind: "image", hasThumb: true, replacedBy: null, versionId: null, meta: {}, ...extra }) as BenchFile;
const run = (id: string, extra: Partial<Run>): Run => ({ id, status: "done", startedAt: null, endedAt: null, createdAt: "2026-01-01T00:00:00.000Z", versionId: null, ...extra }) as Run;

describe("which version an address means", () => {
  const lamp = project({ allVersions: [version(1), version(2, { isCurrent: true }), version(3)] });
  it.each([["V-1", "v1"], ["v-3", "v3"], ["v3", "v3"], ["V-99", "v2"], [null, "v2"]])("%s is %s", (open, label) => expect(versionFor(lamp, open)?.label).toBe(label));
  it("takes the newest when none is current", () => expect(versionFor(project({ allVersions: [version(1), version(2)] }), null)?.label).toBe("v2"));
});


describe("how it turned out", () => {
  it("asks how a version turned out only when there is something to judge", () => {
    const current = version(1, { isCurrent: true });
    expect(wasMade(project({ stage: "design" }), current)).toBe(false);
    expect(wasMade(project({ stage: "design", steps: [step(true)] }), current)).toBe(true);
    expect(wasMade(project({ stage: "design", runs: [run("R-1", { versionId: "V-1" })] }), current)).toBe(true);
    expect(wasMade(project({ stage: "design", runs: [run("R-1", { versionId: "V-9" })] }), current)).toBe(false);
    expect(wasMade(project({ stage: "test" }), current)).toBe(true);
    // Being in the making is not the same as being made, and a failed print is nothing to judge.
    expect(wasMade(project({ stage: "make" }), current)).toBe(false);
    expect(wasMade(project({ stage: "make", runs: [run("R-1", { versionId: "V-1", outcome: "failed" })] }), current)).toBe(false);
  });

  it("puts parts that need a decision first and leaves out what is there or optional", () => {
    const needs = [["screws", "buy"], ["driver", "have"], ["sheet", "decide"], ["feet", "check", true], ["wire", "ordered"], ["glue", "check"]].map(([name, state, optional = false]) => ({ name, state, optional })) as unknown as Need[];
    expect(blocking(needs).map((need) => need.name)).toEqual(["sheet", "screws", "glue", "wire"]);
  });

  it("puts a running run before the newest and forgets cancelled ones", () => {
    const runs = [run("old", { endedAt: "2026-02-01T00:00:00.000Z" }), run("new", { endedAt: "2026-03-01T00:00:00.000Z" }), run("now", { status: "running", startedAt: "2026-01-05T00:00:00.000Z" }), run("gone", { status: "cancelled" })];
    expect(latestRuns(runs).map((entry) => entry.id)).toEqual(["now", "new", "old"]);
  });
});

it("tells a phone where everything is, and in which state", () => {
  const parts = { ...none, total: 6, have: 2, decide: 1, buy: 1, ordered: 2 };
  const states = (extra: Partial<ProjectDetail>): string[] => placesOf(project({ notes: [], ...extra })).map(({ tab, state }) => `${tab}: ${state}`);
  expect(states({})).toEqual(["parts: None yet", "steps: None yet", "runs: None yet", "files: None yet", "notes: None yet"]);
  expect(states({ parts, steps: [step(true), step(false)], runs: [run("R-1", { outcome: "failed" })], files: [file("F-1"), file("F-2", { replacedBy: "F-1" })] })).toEqual([
    "parts: 2 of 6 ready, 4 still open", "steps: 1 of 2 done", "runs: 1, the last one failed", "files: 1", "notes: None yet"
  ]);
  // The numbers add up: two kinds are named, more than that are counted together.
  expect(states({ parts: { ...none, total: 3, have: 1, buy: 2 } })[0]).toBe("parts: 1 of 3 ready, 2 to buy");
  const [one, , runs] = states({ parts: { ...none, total: 1, have: 1 }, runs: [run("R-1", { status: "running" }), run("R-2", { status: "running" })] });
  expect([one, runs]).toEqual(["parts: Ready", "runs: 2, 2 running"]);
});

describe("the picture on the mat", () => {
  const versions = [version(1), version(2, { isCurrent: true })];
  const [old, current] = versions as [Version, Version];
  it("is the cover, unless the cover shows an older version and this one has its own", () => {
    const photo = file("F-1", { versionId: "V-1" });
    const model = file("F-2", { versionId: "V-2", kind: "model" });
    const shot = file("F-3", { versionId: "V-2" });
    expect(pictureOf(project({ allVersions: versions, coverId: "F-1", files: [photo, shot, model] }), current)?.id).toBe("F-2");
    expect(pictureOf(project({ allVersions: versions, coverId: "F-1", files: [photo] }), current)?.id).toBe("F-1");
    expect(pictureOf(project({ allVersions: versions, coverId: "F-3", files: [shot, model] }), current)?.id).toBe("F-3");
  });
  it("never shows a newer version as the old one", () => {
    expect(pictureOf(project({ allVersions: versions, coverId: "F-2", files: [file("F-2", { versionId: "V-2" })] }), old)).toBeNull();
    expect(pictureOf(project({ files: [file("F-2", { hasThumb: false })] }), current)).toBeNull();
  });
  it("is the one of the version before for a new version, by name", () => {
    const lamp = project({ allVersions: versions, files: [file("F-1", { versionId: "V-1" })] });
    const shown = pictureOf(lamp, current)!;
    expect([shown.id, pictureFrom(lamp, current, shown), pictureFrom(lamp, old, shown), pictureFrom(lamp, current, file("F-3"))]).toEqual(["F-1", "v1", null, null]);
  });
  it("carries its size when the file knows it", () => {
    expect(sizeOf(file("F-1", { meta: { model: { size: { x: 201.6, y: 9.96, z: 0.44 } } } as BenchFile["meta"] }))).toBe("202 x 10 x 0.4 mm");
    expect(sizeOf(file("F-1", { meta: { board: { size: { x: 60, y: 40 } } } as BenchFile["meta"] }))).toBe("60 x 40 mm");
    expect(sizeOf(file("F-1"))).toBeNull();
  });
});

describe("folding a long text", () => {
  it("leaves a text alone that is only a little too long", () => expect(fold("x".repeat(110), 100)).toBeNull());
  it("stops at the end of a sentence", () => expect(fold(`${"a".repeat(60)}. ${"b".repeat(100)}`, 100)).toBe(`${"a".repeat(60)}.`));
  it("stops between words when there is no sentence", () => expect(fold("word ".repeat(40), 52)).toBe(`${"word ".repeat(10).trim()}...`));
});

it("leaves out the name of the project on its own page", () => {
  expect(withoutName("Finished print Shade v2 for Lamp: good", "Lamp")).toBe("Finished print Shade v2: good");
  expect(withoutName("Lamp v3: works", "Lamp")).toBe("v3: works");
  expect(withoutName("Updated Lamp: goal", "Lamp")).toBe("Updated: goal");
  expect(withoutName("Added 2 tasks to Lamp: Print it and Sand it", "Lamp")).toBe("Added 2 tasks: Print it and Sand it");
  expect(withoutName("Changed 3 steps in Lamp", "Lamp")).toBe("Changed 3 steps");
  expect(withoutName("Started Lamp", "Lamp")).toBe("Started Lamp");
});

it("hands a project over in words any assistant understands", () => {
  expect(handover(project({ name: 'The "big" lamp', steps: [step(false)] }))).toBe(`Continue with "The 'big' lamp" (P-1) in BenchLedger. Read the project first.`);
  expect(isBlank(project())).toBe(true);
  expect(handover(project())).toMatch(/^Help me plan "Lamp" \(P-1\)/u);
});

it("reads tags the way people type them", () => expect(readTags(" #light, gift;gift\n, wood ")).toEqual(["light", "gift", "wood"]));
