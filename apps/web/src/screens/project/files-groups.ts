/** Which files belong together on the screen, and in which order. */
import type { BenchFile, ProjectDetail } from "@benchledger/core/contract";
import { say } from "../../kit/index.js";
import { factsOf, isObject, stemOf } from "../../viewer/index.js";
import type { Versions } from "../../viewer/index.js";

/** A file with the editions it replaced, newest first. */
export interface Stack {
  file: BenchFile;
  older: BenchFile[];
}
export interface Group {
  key: string;
  title: string;
  /** Files of an earlier version stay folded until someone wants them. */
  past: boolean;
  objects: Stack[];
  papers: Stack[];
}

type Shelf = Pick<ProjectDetail, "files" | "allVersions" | "currentVersion">;

const newestFirst = (a: BenchFile, b: BenchFile): number => b.createdAt.localeCompare(a.createdAt) || b.edition - a.edition;

/** The newest edition of each file, with the rest folded behind it. */
export function stacksOf(files: readonly BenchFile[]): Stack[] {
  const here = new Set(files.map((file) => file.id));
  const isOlder = (file: BenchFile): boolean => file.replacedBy !== null && here.has(file.replacedBy);
  return files
    .filter((file) => !isOlder(file))
    .sort(newestFirst)
    .map((file) => ({ file, older: files.filter((other) => other.replacedBy === file.id).sort((a, b) => b.edition - a.edition) }));
}

/** Every word has to be somewhere in the name, the note, the kind or what was read from the file. */
export function matches(file: BenchFile, find: string): boolean {
  // Nobody has a multiplication sign on their keyboard, so "92 x 58" finds it too.
  const text = `${file.id} ${file.name} ${file.note ?? ""} ${say.FILE[file.kind]} ${factsOf(file).replaceAll("×", "x").replaceAll("\u00a0", " ")}`.toLowerCase();
  return find.toLowerCase().replaceAll("×", "x").split(/\s+/u).every((word) => text.includes(word));
}

/** The current version first, then what counts for every version, then the past. */
export function groupsOf(project: Shelf, find = ""): Group[] {
  const stacks = stacksOf(project.files).filter((stack) => matches(stack.file, find));
  const { currentVersion: current, allVersions } = project;
  const past = allVersions.filter((version) => version.id !== current?.id).sort((a, b) => b.number - a.number);
  const known = new Set(allVersions.map((version) => version.id));
  return [...(current ? [current] : []), { id: null, label: "Whole project" }, ...past].flatMap(({ id, label }) => {
    const own = stacks.filter(({ file }) => (file.versionId && known.has(file.versionId) ? file.versionId : null) === id);
    if (own.length === 0) return [];
    return [{ key: id ?? "project", title: label, past: id !== null && id !== current?.id, objects: own.filter(({ file }) => isObject(file)), papers: own.filter(({ file }) => !isObject(file)) }];
  });
}

/** The order on the screen, for moving from one open file to the next. */
export const inOrder = (groups: readonly Group[]): BenchFile[] => groups.flatMap(({ objects, papers }) => [...objects, ...papers].map(({ file }) => file));

/** "Lid_v3.STL", "lid v2.stl" and "lid.stl" are one thing, named by three people. Photo numbers stay: those are different photos. */
function thing(name: string): string {
  const words = stemOf(name.toLowerCase()).replaceAll(/[\s_.()-]+/gu, " ").trim();
  return words.replaceAll(/\b(?:v|ver|version|rev) ?\d+\b/gu, "").replaceAll(/\s+/gu, " ").trim() || words;
}

/** What to compare a file with: the same thing in each earlier version, then what it replaced in its own. */
export function versionsOf(file: BenchFile, { files, allVersions }: Pick<ProjectDetail, "files" | "allVersions">): Versions | null {
  const own = allVersions.find((version) => version.id === file.versionId);
  const alike = files.filter((other) => other.id !== file.id && other.kind === file.kind && thing(other.name) === thing(file.name)).sort(newestFirst);
  const before = allVersions.filter((version) => own && version.number < own.number).sort((a, b) => b.number - a.number).flatMap(({ id, label }) => {
    const there = alike.filter((other) => other.versionId === id);
    const best = there.find((other) => other.name.toLowerCase() === file.name.toLowerCase()) ?? there[0];
    return best ? [{ file: best, label }] : [];
  });
  const editions = alike.filter((other) => other.versionId === file.versionId && other.replacedBy !== null && other.edition < file.edition);
  const earlier = [...before, ...editions.map((other) => ({ file: other, label: `edition ${other.edition}` }))];
  return earlier.length ? { own: own?.label ?? `edition ${file.edition}`, earlier } : null;
}

/** An assembly is often new while its lid is not. For somebody who looks for "Compare" on a model without an earlier one, these have it. */
export function othersToCompare(file: BenchFile, project: Pick<ProjectDetail, "files" | "allVersions">): BenchFile[] {
  if (!isObject(file) || file.versionId === null || versionsOf(file, project)) return [];
  return project.files.filter((other) => other.id !== file.id && other.versionId === file.versionId && other.replacedBy === null && isObject(other) && versionsOf(other, project)).slice(0, 4);
}
