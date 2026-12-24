/** Settings of a print or job: how they are said, what changed since the last try, and how to hand them to someone else. */
import type { Run, Specs } from "@benchledger/core/contract";
import { say } from "../kit/index.js";

/** The same setting under the names slicers and people give it. */
const SAME: Record<string, string> = { layer_mm: "layer_height_mm", layer_height: "layer_height_mm", perimeters: "wall_loops", infill: "infill_percent", brim_width_mm: "brim_mm" };
/** What a maker looks for first. Everything else follows in the order it was written down. */
const FIRST = ["nozzle_c", "bed_c", "iron_c", "spindle_rpm", "spindle_speed", "feed_mm_min", "depth_mm", "nozzle", "layer_height_mm", "outer_wall_mm_s", "speed_mm_s", "wall_loops", "infill_percent"];
/** True, but not something you would turn a knob for. */
const MINOR = new Set(["profile", "filament_profile", "sliced_for", "layers", "units", "tools", "tool_notes"]);
interface Setting {
  key: string;
  label: string;
  value: string;
  minor: boolean;
}
export interface Change {
  label: string;
  from: string;
  to: string;
}

/** One name per setting, with blanks left out. A blank is a setting somebody cleared. */
export const plain = (specs: Specs): Specs => Object.fromEntries(Object.entries(specs).filter(([, value]) => value !== "").map(([key, value]) => [SAME[key] ?? key, value]));

/** In a useful order. */
export function settingsOf(specs: Specs): Setting[] {
  const rows = Object.entries(plain(specs)).map(([key, value]): Setting => {
    const [label, said] = say.setting(key, value);
    return { key, label, value: said, minor: MINOR.has(key) };
  });
  const rank = ({ key, minor }: Setting): number => (minor ? 1000 : FIRST.includes(key) ? FIRST.indexOf(key) : 100);
  return rows.sort((a, b) => rank(a) - rank(b));
}

export const materialsOf = (run: Pick<Run, "materials">): string => [...new Set(run.materials.map((use) => use.name))].join(", ");

/** When it happened. Something only planned is still ahead of everything else. */
const timeOf = (run: Run): number => (run.status === "planned" ? Infinity : Date.parse(run.endedAt ?? run.startedAt ?? run.createdAt));
export const newestFirst = (a: Run, b: Run): number => {
  const [x, y] = [timeOf(a), timeOf(b)];
  return x === y ? b.createdAt.localeCompare(a.createdAt) : y - x;
};

const NOISE = /^(v?\d+([.,]\d+)?[a-z]?|version|copy|copies|first|second|third|again|attempt|try|retry|final|new|the|a|of|for|and|with)$/u;
const partOf = (title: string): Set<string> => new Set(title.toLowerCase().split(/[^\p{L}\p{N}.]+/u).filter((word) => word && !NOISE.test(word)));

/** 1 for "Shade v2" and "Shade v3, second copy", low for two different parts of one project. */
function samePart(a: Run, b: Run): number {
  if (a.fileId && a.fileId === b.fileId) return 1;
  const [x, y] = [partOf(a.title), partOf(b.title)];
  const all = new Set([...x, ...y]);
  return all.size === 0 ? 1 : [...x].filter((word) => y.has(word)).length / all.size;
}

/** The try before this one of the same part, with settings to compare. */
export function previousTry(run: Run, runs: readonly Run[]): Run | null {
  if (settingsOf(run.settings).length === 0) return null;
  return runs
    .filter((other) => other.id !== run.id && other.process === run.process && other.projectId === run.projectId && ["running", "done"].includes(other.status) && settingsOf(other.settings).length > 0)
    .filter((other) => newestFirst(run, other) < 0 && samePart(run, other) >= 0.6)
    .sort((a, b) => samePart(run, b) - samePart(run, a) || newestFirst(a, b))[0] ?? null;
}

/** "235 °C" and "245 °C" become "235" and "245 °C". */
function shorten(from: string, to: string): string {
  const unit = / \D+$/u.exec(to)?.[0];
  return unit && from.endsWith(unit) ? from.slice(0, -unit.length) : from;
}

/** Only what is known on both sides. A setting nobody wrote down has not necessarily changed. */
export function changesBetween(before: Run, after: Run): Change[] {
  const old = new Map(settingsOf(before.settings).map((row) => [row.key, row]));
  const pairs: [string, string | undefined, string | undefined][] = [
    ["Machine", before.machineName ?? undefined, after.machineName ?? undefined],
    ["Material", materialsOf(before) || undefined, materialsOf(after) || undefined],
    ...settingsOf(after.settings).filter((row) => !row.minor).map((row): [string, string | undefined, string] => [row.label, old.get(row.key)?.value, row.value])
  ];
  return pairs.flatMap(([label, from, to]) => (from && to && from !== to ? [{ label, from: shorten(from, to), to }] : []));
}

/** Everything someone needs to set up the same job, as plain text. */
export function settingsText(run: Run): string {
  const rows: [string, string | null | undefined][] = [
    ["Machine", run.machineName],
    ["Material", materialsOf(run)],
    ...settingsOf(run.settings).map(({ label, value }): [string, string] => [label, value]),
    ["Result", run.outcome && [say.OUTCOME[run.outcome].toLowerCase(), ...run.problems].join(", ")],
    ["Note", run.note]
  ];
  return [`${run.recipe ? `${run.recipe} (from ${run.title}, ${run.id})` : `${run.title} (${run.id})`}`, ...rows.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`)].join("\n");
}
