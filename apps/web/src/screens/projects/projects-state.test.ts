import { describe, expect, it } from "vitest";
import type { ProjectSummary } from "@benchledger/core/contract";
import type { Waiting } from "../../api/queue.js";
import { counted, forCard, headline, matching, shelves } from "./projects-state.js";

const project = (name: string, extra: Partial<ProjectSummary> = {}): ProjectSummary =>
  ({ id: "P-1", name, stage: "make", tags: [], goal: null, where: null, forYou: 0, parts: { total: 0, have: 0, ordered: 0, buy: 0, decide: 0, make: 0, check: 0 }, ...extra }) as ProjectSummary;
const missing = { parts: { total: 2, have: 0, ordered: 0, buy: 1, decide: 1, make: 0, check: 0 } } as Partial<ProjectSummary>;

describe("the sentence above the projects", () => {
  it.each<[string, ProjectSummary[]]>([
    ["Each thing you make gets a place for its parts, versions, prints and notes.", []],
    ["Lamp is waiting for you.", [project("Lamp", { forYou: 2 }), project("Jig", missing)]],
    ["Lamp, Jig and Node are waiting for you.", ["Lamp", "Jig", "Node"].map((name) => project(name, { forYou: 1 }))],
    ["4 projects are waiting for you.", ["a", "b", "c", "d"].map((name) => project(name, { forYou: 1 }))],
    ["1 project still needs parts.", [project("Lamp", missing), project("Jig")]],
    ["2 projects still need parts.", [project("Lamp", missing), project("Jig", missing)]],
    ["1 project on the go.", [project("Lamp")]],
    ["Nothing on the go. 1 idea to pick from.", [project("Lamp", { stage: "idea" })]],
    ["All done. What is next?", [project("Lamp", { stage: "done", forYou: 1 })]],
    ["All 2 are done. What is next?", [project("Lamp", { stage: "done" }), project("Jig", { stage: "done" })]]
  ])("says: %s", (sentence, projects) => expect(headline(projects)).toBe(sentence));
});

it("puts what is being worked on before ideas and finished things", () => {
  const all = [project("Old", { stage: "done" }), project("New", { stage: "idea" }), project("Now", { stage: "test" })];
  expect(Object.values(shelves(all)).map((shelf: ProjectSummary[]) => shelf[0]!.name)).toEqual(["Now", "New", "Old"]);
});

it("finds a project by every word, in any order, wherever it is written", () => {
  const all = [project("Bedside lamp", { tags: ["gift"], where: "Waits for the shade" }), project("Desk lamp", { goal: "Bright enough to solder" })];
  const found = (query: string): string[] => matching(all, query).map((row) => row.name);
  expect(found("lamp gift")).toEqual(["Bedside lamp"]);
  expect(found("SHADE bedside")).toEqual(["Bedside lamp"]);
  expect(found("solder")).toEqual(["Desk lamp"]);
  expect(found("  ")).toHaveLength(2);
  expect(found("lamp boat")).toEqual([]);
});

it("leaves the long words off a card, except the goal of an idea", () => {
  const words = { goal: "Bright enough to solder", where: "Waits for the shade" };
  expect(forCard(project("Lamp", { ...words, stage: "done" }))).toMatchObject({ goal: null, where: null });
  expect(forCard(project("Lamp", { ...words, stage: "idea" }))).toMatchObject({ goal: words.goal, where: null });
});

it("counts for a project what the Bench lists: questions, prints to judge, parts to decide and late parcels", () => {
  const all = [project("Lamp"), project("Jig", { id: "P-2", forYou: 7 }), project("Hook", { id: "P-3" })];
  const waiting = [
    { kind: "question", id: "T-1", task: { projectId: "P-1" } }, { kind: "decision", id: "L-1", part: { projectId: "P-1" } }, { kind: "outcome", id: "R-1", run: { projectId: "P-3" } },
    { kind: "delivery", id: "O-1", order: { lines: [{ projectId: "P-1" }, { projectId: "P-1" }, { projectId: "P-3" }] } }
  ] as Waiting[];
  expect(counted(all, waiting).map(({ forYou }) => forYou)).toEqual([3, 0, 2]);
});
