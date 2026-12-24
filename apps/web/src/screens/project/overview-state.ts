/** What a project page says first, worked out from the project itself. No screen code here. */
import type { BenchFile, Need, NeedState, Note, ProjectDetail, Run, Version } from "@benchledger/core/contract";
import { waitingFor } from "../../api/queue.js";
import type { Waiting } from "../../api/queue.js";
import { sayProblem } from "../../flows/run-words.js";
import { OUTCOME } from "../../kit/words.js";
import { failedChecks, isBlank, nextStep, undecided } from "./next-step.js";

/** The version an address asks for: a code, a label, or the current one when it names neither. */
export function versionFor(project: ProjectDetail, open: string | null): Version | undefined {
  const asked = open?.toLowerCase();
  return project.allVersions.find((version) => version.id.toLowerCase() === asked || version.label.toLowerCase() === asked) ?? project.allVersions.find((version) => version.isCurrent) ?? project.allVersions.at(-1);
}

/** What waits for the person in this project. The rows leave out the project's name, because this is its page. */
export function waitingHere(project: ProjectDetail, now: number): Waiting[] {
  // The same ones that the Bench counts: an idea does not press, and a finished project needs nothing. The small link below the question names the project there, and here the part.
  const toDecide = project.archivedAt || project.stage === "idea" || project.stage === "done" ? [] : undecided(project).map((need) => ({ needId: need.id, name: need.name, undecided: need.undecided!, projectId: project.id, projectName: "See the part" }));
  const forYou = project.tasks.filter((task) => task.status === "open" && task.who === "you").map((task) => ({ ...task, projectName: null }));
  const runs = project.runs.map((run) => ({ ...run, projectName: null }));
  const { action } = nextStep(project, now);
  // The main button may ask already how a print came out. Once is enough.
  return waitingFor({ forYou, runs, arriving: project.orders.filter((order) => order.status === "ordered" || order.status === "shipped"), toDecide }, now).filter((entry) => action?.kind !== "finish" || entry.id !== action.run.id);
}

/** What the tabs count: what is there now, not what it replaced. */
export const filesNow = (project: ProjectDetail): BenchFile[] => project.files.filter((file) => !file.replacedBy);
export const notesNow = (project: ProjectDetail): Note[] => project.notes.filter((note) => !note.supersededBy);

/** The other pages of a project with the state of each, for a phone, which has no tabs. */
export function placesOf(project: ProjectDetail): { tab: string; state: string }[] {
  const { parts, steps } = project;
  const open = ([["decide", "to decide"], ["buy", "to buy"], ["make", "to make"], ["check", "to check"], ["ordered", "on the way"]] as const).filter(([state]) => parts[state] > 0);
  // The numbers add up, or somebody starts to look for the missing part.
  const rest = open.length > 2 ? [`${parts.total - parts.have} still open`] : open.map(([state, words]) => `${parts[state]} ${words}`);
  const [latest] = latestRuns(project.runs);
  const last = !latest ? "" : latest.status === "done" ? (latest.outcome ? `the last one ${OUTCOME[latest.outcome].toLowerCase()}` : "the last one has no result yet") : latest.status === "running" ? `${project.runs.filter((run) => run.status === "running").length} running` : "";
  const made = project.runs.filter((run) => run.status !== "cancelled").length;
  return [
    { tab: "parts", state: parts.total === 0 ? "None yet" : project.stage === "done" ? String(parts.total) : parts.have === parts.total ? (parts.total === 1 ? "Ready" : `All ${parts.total} ready`) : [`${parts.have} of ${parts.total} ready`, ...rest].join(", ") },
    { tab: "steps", state: steps.length === 0 ? "None yet" : `${steps.filter((step) => step.done).length} of ${steps.length} done` },
    { tab: "runs", state: made === 0 ? "None yet" : [String(made), last].filter(Boolean).join(", ") },
    { tab: "files", state: String(filesNow(project).length || "None yet") },
    { tab: "notes", state: String(notesNow(project).length || "None yet") }
  ];
}

// ------------------------------------------------------------ the picture

const BEST_PICTURE: readonly BenchFile["kind"][] = ["model", "board", "image", "slice", "gcode", "drawing"];

/** What to put on the mat for a version. A new one shows the version before until it has a picture of its own, an old one never borrows from a newer one. */
export function pictureOf(project: ProjectDetail, version: Version | undefined): BenchFile | null {
  const pictures = project.files.filter((file) => file.hasThumb && !file.replacedBy);
  const cover = project.files.find((file) => file.id === project.coverId && file.hasThumb);
  const own = pictures.filter((file) => version && file.versionId === version.id).sort((a, b) => rank(a) - rank(b))[0];
  if (version && !version.isCurrent) return own ?? null;
  const coverIsOld = cover?.versionId && version && cover.versionId !== version.id;
  const before = [...project.allVersions].sort((a, b) => b.number - a.number).map((one) => pictures.filter((file) => file.versionId === one.id).sort((a, b) => rank(a) - rank(b))[0]).find(Boolean);
  return (coverIsOld ? own : undefined) ?? cover ?? own ?? before ?? null;
}

/** "v3", when a picture shows another version than the one it stands for. */
export function pictureFrom(project: ProjectDetail, version: Version, file: BenchFile): string | null {
  return file.versionId && file.versionId !== version.id ? (project.allVersions.find((one) => one.id === file.versionId)?.label ?? null) : null;
}

const rank = (file: BenchFile): number => (BEST_PICTURE.indexOf(file.kind) + 1 || 99);

const millimetres = (value: number): string => String(value >= 10 ? Math.round(value) : Math.round(value * 10) / 10);

/** "202 x 202 x 160 mm", when the file knows its size. */
export function sizeOf(file: BenchFile): string | null {
  const { model, board } = file.meta;
  if (model) return `${[model.size.x, model.size.y, model.size.z].map(millimetres).join(" x ")} mm`;
  if (board?.size) return `${[board.size.x, board.size.y].map(millimetres).join(" x ")} mm`;
  return null;
}

// ------------------------------------------------------------ parts, runs

const URGENCY: readonly NeedState[] = ["decide", "buy", "make", "check", "ordered"];

/** The parts that hold the project up, the ones needing a decision first. */
export const blocking = (needs: readonly Need[]): Need[] =>
  needs.filter((need) => !need.optional && need.state !== "have").sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state));

export const lastMoment = (run: Run): string => run.endedAt ?? run.startedAt ?? run.createdAt;

/** What is running now, then the newest. */
export const latestRuns = (runs: readonly Run[]): Run[] =>
  runs.filter((run) => run.status !== "cancelled").sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || lastMoment(b).localeCompare(lastMoment(a)));

/**
 * What was said about this version, sorted for the next one. The answer to "What would you change next time?" is what changes.
 * What was not right is why.
 */
export function forNext(project: ProjectDetail, version: Version): { changes: string; why: string } {
  const last = latestRuns(project.runs).find((run) => run.versionId === version.id && run.outcome);
  const note = last?.note?.trim() ?? "";
  // The form asks that when it failed, and when the version needs work. That answer is also what the version taught.
  const changes = last?.outcome === "failed" || (note && note === version.learned?.trim()) ? note : "";
  const bad = last && last.outcome !== "good" ? last : null;
  const trouble = bad?.problems.map(sayProblem).join(", ") ?? "";
  const why = [
    version.learned?.trim(), trouble && `${trouble.charAt(0).toUpperCase()}${trouble.slice(1)}.`, bad && note,
    ...failedChecks(project, version).map((check) => `Failed check: ${[check.name, check.measured, check.note].filter(Boolean).join(", ")}`)
  ];
  return { changes, why: [...new Set(why)].filter((line) => line && line !== changes).join("\n") };
}

// ------------------------------------------------------------ words

/** The beginning of a long text, cut where a sentence or a paragraph ends. Null when it is short enough to show whole. */
export function fold(text: string, limit: number): string | null {
  // A few words more than the limit are not worth an extra press.
  if (text.length <= limit * 1.25) return null;
  const start = text.slice(0, limit);
  const end = Math.max(start.lastIndexOf("\n"), start.lastIndexOf(". ") + 1, start.lastIndexOf("? ") + 1);
  return end > limit / 2 ? start.slice(0, end).trim() : `${start.replace(/\s+\S*$/u, "")}...`;
}

/** "Finished print X for Lamp: good" on the page of Lamp is just "Finished print X: good". */
export function withoutName(summary: string, name: string): string {
  // "Lamp v3: works" and "Updated Lamp: goal" carry the name in the middle of things.
  if (summary.startsWith(`${name} `)) return summary.slice(name.length + 1);
  return [[`Updated ${name}:`, "Updated:"], [` to ${name}:`, ":"], [` from ${name}:`, ":"], ...[" for ", " of ", " about ", " in "].map((joint) => [`${joint}${name}`, ""])].reduce((said, [from, to]) => said.replace(from!, to!), summary);
}

const quoted = (name: string): string => `"${name.replaceAll('"', "'")}"`;

/** What to say to the next assistant. It works in any of them, because the project itself holds the rest. */
export const handover = (project: ProjectDetail): string =>
  isBlank(project)
    ? `Help me plan ${quoted(project.name)} (${project.id}) in BenchLedger. Read the project first, then save the parts, steps and checks there.`
    : `Continue with ${quoted(project.name)} (${project.id}) in BenchLedger. Read the project first.`;

/** "lighting, gift" as separate tags, within what the server accepts. */
export const readTags = (text: string): string[] => [...new Set(text.split(/[,;\n]/u).map((tag) => tag.trim().replace(/^#/u, "").slice(0, 40)).filter(Boolean))].slice(0, 30);
