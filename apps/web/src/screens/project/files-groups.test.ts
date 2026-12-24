import { describe, expect, it } from "vitest";
import type { BenchFile, ProjectDetail, Version } from "@benchledger/core/contract";
import { aFile } from "../../viewer/testing/shapes.js";
import { groupsOf, inOrder, matches, othersToCompare, stacksOf, versionsOf } from "./files-groups.js";

const version = (id: string, number: number): Version => ({ id, number, label: `v${number}` }) as Version;
const [one, two] = [version("V-1", 1), version("V-2", 2)];
const shelf = (files: ProjectDetail["files"]) => ({ files, allVersions: [one!, two!], currentVersion: two! }) as Pick<ProjectDetail, "files" | "allVersions" | "currentVersion">;

describe("which files belong together", () => {
  it("folds older editions behind the newest, and keeps one whose newest is elsewhere", () => {
    const files = [aFile({ id: "F-1", replacedBy: "F-3" }), aFile({ id: "F-2", edition: 2, replacedBy: "F-3" }), aFile({ id: "F-3", edition: 3 }), aFile({ id: "F-4", replacedBy: "F-99", createdAt: "2026-04-01T10:00:00.000Z" })];
    expect(stacksOf(files).map(({ file, older }) => [file.id, older.map((other) => other.id)])).toEqual([["F-4", []], ["F-3", ["F-2", "F-1"]]]);
  });

  it("puts the current version first, then what counts for all of them, then the past", () => {
    const files = [aFile({ id: "F-1", versionId: "V-1" }), aFile({ id: "F-2", versionId: "V-2", kind: "document" }), aFile({ id: "F-3", versionId: "V-2", hasThumb: true }), aFile({ id: "F-4" }), aFile({ id: "F-5", versionId: "V-gone" })];
    const groups = groupsOf(shelf(files));
    expect(groups.map(({ title, past }) => [title, past])).toEqual([["v2", false], ["Whole project", false], ["v1", true]]);
    // Things to look at come before papers, on the screen and when stepping through.
    expect(inOrder(groups).map((file) => file.id)).toEqual(["F-3", "F-2", "F-4", "F-5", "F-1"]);
    expect(groupsOf({ ...shelf(files), currentVersion: null as never, allVersions: [] }).map((group) => group.title)).toEqual(["Whole project"]);
  });
});

describe("finding a file", () => {
  const lid = aFile({ id: "F-7", name: "lid-v2.stl", note: "Snug fit", meta: { model: { format: "stl", parts: 1, triangles: 12, size: { x: 92, y: 58, z: 26 } } } });
  it.each([["LID", true], ["snug lid", true], ["92 x 58", true], ["92 × 58", true], ["f-7", true], ["", true], ["lid knob", false]])("by %s", (words, found) => expect(matches(lid, words)).toBe(found));
});

describe("what to compare a file with", () => {
  const all = { allVersions: [one!, two!, version("V-3", 3)] };
  const offered = (file: BenchFile, files: BenchFile[]) => {
    const found = versionsOf(file, { ...all, files: [file, ...files] });
    return found && [found.own, ...found.earlier.map(({ file: { id }, label }) => `${label} ${id}`)];
  };

  it("finds the same thing in each earlier version, the latest first, whatever people added to its name", () => {
    const lid = aFile({ id: "F-9", name: "lid.stl", versionId: "V-3" });
    const others = [aFile({ id: "F-1", name: "Lid_v1.STL", versionId: "V-1" }), aFile({ id: "F-2", name: "lid v2.3mf", versionId: "V-2" }), aFile({ id: "F-3", name: "lid clip.stl", versionId: "V-2" }), aFile({ id: "F-4", name: "lid.stl", kind: "document", versionId: "V-2" })];
    expect(offered(lid, others)).toEqual(["v3", "v2 F-2", "v1 F-1"]);
    // Nothing is offered on the oldest one, and nothing across from the whole project.
    expect(offered({ ...lid, versionId: "V-1" }, [others[1]!])).toBeNull();
    expect(offered({ ...lid, versionId: null }, others)).toBeNull();
  });

  it("prefers the very same name, and offers what it replaced", () => {
    const lid = aFile({ id: "F-9", name: "lid.stl", versionId: "V-3", edition: 2 });
    const others = [aFile({ id: "F-1", name: "lid v2.stl", versionId: "V-2", createdAt: "2026-04-01T10:00:00.000Z" }), aFile({ id: "F-2", name: "lid.stl", versionId: "V-2" }), aFile({ id: "F-3", name: "lid.stl", versionId: "V-3", replacedBy: "F-9" })];
    expect(offered(lid, others)).toEqual(["v3", "v2 F-2", "edition 1 F-3"]);
  });

  it("points to the parts that have an earlier one, from a model that has none", () => {
    const [whole, lid, knob, photo] = [aFile({ id: "F-9", name: "assembly.glb" }), aFile({ id: "F-8", name: "lid.stl" }), aFile({ id: "F-7", name: "knob.stl" }), aFile({ id: "F-6", name: "lid.jpg", kind: "image" })].map((file) => ({ ...file, versionId: "V-3", hasThumb: true }));
    const project = { ...all, files: [whole!, lid!, knob!, photo!, aFile({ id: "F-1", name: "lid.stl", versionId: "V-2" })] };
    expect([whole, lid, knob, photo].map((file) => othersToCompare(file!, project).map(({ id }) => id))).toEqual([["F-8"], [], ["F-8"], ["F-8"]]);
  });

  it("does not take one photo for another", () => {
    const photo = (id: string, name: string, versionId: string): BenchFile => aFile({ id, name, versionId, kind: "image" });
    expect(offered(photo("F-9", "IMG_4022.jpg", "V-2"), [photo("F-1", "IMG_4021.jpg", "V-1")])).toBeNull();
  });
});
