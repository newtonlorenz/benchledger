/** Which projects come first, and the one sentence that matters about all of them. */
import type { ProjectSummary } from "@benchledger/core/contract";
import type { Waiting } from "../../api/queue.js";
import { plural } from "../../kit/words.js";

export interface Shelves {
  working: ProjectSummary[];
  ideas: ProjectSummary[];
  finished: ProjectSummary[];
}

export const shelves = (projects: readonly ProjectSummary[]): Shelves => ({
  working: projects.filter((project) => project.stage !== "idea" && project.stage !== "done"),
  ideas: projects.filter((project) => project.stage === "idea"),
  finished: projects.filter((project) => project.stage === "done")
});

/** A card says what comes next. The long words are on the project's own page; an idea has nothing but its goal. */
export const forCard = (project: ProjectSummary): ProjectSummary => ({ ...project, where: null, goal: project.stage === "idea" ? project.goal : null });

function isAbout(entry: Waiting, id: string): boolean {
  // A parcel can hold parts for several projects.
  if (entry.kind === "delivery") return entry.order.lines.some((line) => line.projectId === id);
  return (entry.kind === "question" ? entry.task : entry.kind === "decision" ? entry.part : entry.run).projectId === id;
}

/** Counts for each project what the Bench lists, a print to judge and a late delivery too, so that both pages say the same. */
export const counted = (projects: readonly ProjectSummary[], waiting: readonly Waiting[]): ProjectSummary[] =>
  projects.map((project) => ({ ...project, forYou: waiting.filter((entry) => isAbout(entry, project.id)).length }));

const names = (list: readonly string[]): string => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/** What a person would want to hear when they open the list. */
export function headline(projects: readonly ProjectSummary[]): string {
  const { working, ideas, finished } = shelves(projects);
  const waiting = [...working, ...ideas].filter((project) => project.forYou > 0);
  if (waiting.length === 1) return `${waiting[0]!.name} is waiting for you.`;
  if (waiting.length > 1 && waiting.length < 4) return `${names(waiting.map((project) => project.name))} are waiting for you.`;
  if (waiting.length) return `${waiting.length} projects are waiting for you.`;
  const short = working.filter((project) => project.parts.buy + project.parts.decide > 0).length;
  if (short) return `${plural(short, "project")} still ${short === 1 ? "needs" : "need"} parts.`;
  if (working.length) return `${plural(working.length, "project")} on the go.`;
  if (ideas.length) return `Nothing on the go. ${plural(ideas.length, "idea")} to pick from.`;
  return finished.length ? `All ${finished.length === 1 ? "done" : `${finished.length} are done`}. What is next?` : "Each thing you make gets a place for its parts, versions, prints and notes.";
}

/** Every word must appear somewhere a person would expect: name, code, tags, goal or where it stands. */
export function matching(projects: readonly ProjectSummary[], query: string): ProjectSummary[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return projects.filter((project) => {
    const text = [project.name, project.id, ...project.tags, project.goal, project.where].filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
