/** "What worked last time?" Settings, lessons and dimensions, best match first. */
import type { KnownDimension, Learned } from "../contract/index.js";
import { fit, has, termsOf, weigh, wordsIn } from "../rules/match.js";
import type { Words } from "../rules/match.js";
import { NEWEST_FIRST } from "../store/store.js";
import type { ItemRow, RunRow, VersionRow } from "../store/tables.js";
import type { Handler } from "./context.js";
import { resolve } from "./resolve.js";
import { Views } from "./views.js";

const OUTCOME_WORTH = { good: 1.5, usable: 0.5, failed: 0 } as const;
const DIMENSIONS_SHOWN = 8;

/** Something that may answer the question: its words, and what speaks for it besides them. */
interface Candidate<T> {
  thing: T;
  text: Words;
  bonus: number;
}

export const recall: Handler<"recall"> = (ctx, input) => {
  const { store } = ctx;
  const views = new Views(store);
  const limit = input.limit ?? 12;
  const machine = input.machine ? resolve(store, "items", input.machine) : undefined;
  const terms = termsOf(input.query ?? "");
  const material = [...wordsIn([input.material])];
  const isOf = (text: Words): boolean => material.every((word) => text.has(word));

  const done = store.list("runs", { where: `"status" = 'done'`, orderBy: `COALESCE("endedAt", "createdAt") DESC` });
  const about = (run: RunRow): boolean => (!machine || run.machineId === machine.id) && (!input.process || run.process === input.process) && isOf(wordsIn(materialsOf(views, run)));
  const runs = done.filter(about).map((run, age): Candidate<RunRow> => ({ thing: run, text: wordsIn(runWords(views, run)), bonus: (run.recipe ? 2 : 0) + OUTCOME_WORTH[run.outcome ?? "failed"] - aged(age) }));

  const notes = store.list("notes", { where: `"type" IN ('lesson', 'problem') AND "supersededBy" IS NULL`, orderBy: NEWEST_FIRST }).flatMap((note, age) => {
    const item = views.itemRow(note.itemId);
    const text = wordsIn([note.title, note.body, ...note.tags, item?.name, item?.brand, ...Object.values(item?.specs ?? {}), views.projectName(note.projectId)]);
    const here = machine !== undefined && (note.itemId === machine.id || store.get("runs", note.runId)?.machineId === machine.id || names(text, machine));
    if (!isOf(text) || (machine && !here && terms.length + material.length === 0)) return [];
    return [{ thing: note, text, bonus: (here ? 4 : 0) + (note.type === "lesson" ? 1 : 0) - aged(age) }];
  });

  const versions = store.list("versions", { where: `COALESCE("learned", '') <> ''`, orderBy: NEWEST_FIRST }).flatMap((version, age): Candidate<VersionRow>[] => {
    const text = wordsIn([version.learned, version.changes, views.projectName(version.projectId)]);
    const made = done.filter((run) => run.versionId === version.id);
    const fits = (!machine || names(text, machine) || made.some((run) => run.machineId === machine.id)) && (!input.process || made.some((run) => run.process === input.process));
    return fits && (isOf(text) || made.some(about)) ? [{ thing: version, text, bonus: -aged(age) }] : [];
  });

  const dimensions = terms.length ? knownDimensions(views) : [];
  const weights = weigh(terms, [...runs, ...notes, ...versions, ...dimensions].map(({ text }) => text));
  const best = <T>(candidates: readonly Candidate<T>[]): T[] => candidates
    .map(({ thing, text, bonus }) => ({ thing, fit: fit(text, weights), bonus }))
    .filter((candidate) => terms.length === 0 || candidate.fit > 0)
    .sort((a, b) => b.fit + b.bonus - a.fit - a.bonus)
    .map(({ thing }) => thing);

  const found = best(runs);
  return {
    recipes: found.filter((run) => run.recipe).slice(0, limit).map((run) => views.run(run)),
    runs: found.filter((run) => !run.recipe).slice(0, limit).map((run) => views.run(run)),
    lessons: best(notes).slice(0, limit).map((note) => views.note(note)),
    learned: best(versions).slice(0, limit).map(({ id, label, verdict, projectId, learned }): Learned => ({ id, label, verdict, projectId, projectName: views.projectName(projectId), learned: learned! })),
    dimensions: best(dimensions).slice(0, DIMENSIONS_SHOWN)
  };
};

/** Newer comes first among equals. */
const aged = (age: number): number => Math.min(age, 200) / 200;

const names = (text: Words, machine: ItemRow): boolean => [...wordsIn([machine.name])].every((word) => has(text, word));

/** What the run was made of, and nothing else: "PLA" is not in "Plant waterer". */
const materialsOf = (views: Views, run: RunRow): (string | number | null | undefined)[] => run.materials.flatMap((use) => {
  const item = views.itemRow(use.itemId);
  return [use.name, item?.name, item?.brand, item?.model, item?.specs.material];
});

function runWords(views: Views, run: RunRow): (string | number | null | undefined)[] {
  return [
    run.title, run.recipe, run.process, run.note, run.outcome, ...run.problems, views.projectName(run.projectId), views.itemRow(run.machineId)?.name,
    ...materialsOf(views, run), ...Object.entries(run.settings).flat()
  ];
}

/** Every size and limit on record: measured facts, what stock says about itself, and what parts lists ask for. */
function knownDimensions(views: Views): Candidate<KnownDimension>[] {
  const { store } = views;
  const known = (id: string, name: string, value: string, more: Partial<KnownDimension>, about: readonly (string | null | undefined)[], bonus: number): Candidate<KnownDimension> => ({
    thing: { id, name, value, basis: null, projectId: null, projectName: null, ...more }, text: wordsIn([name, value, ...about]), bonus
  });
  const place = (projectId: string | null): Pick<KnownDimension, "projectId" | "projectName"> => ({ projectId, projectName: views.projectName(projectId) });
  return [
    ...store.list("notes", { where: `"type" = 'fact' AND "supersededBy" IS NULL AND "value" IS NOT NULL` }).map((fact) =>
      known(fact.id, fact.title, [fact.value, fact.unit].filter(Boolean).join(" "), { basis: fact.basis, ...place(fact.projectId) }, [fact.body, views.itemRow(fact.itemId)?.name], 1)),
    ...store.list("items", { where: `"archivedAt" IS NULL AND "specs" <> '{}'` }).map((item) =>
      known(item.id, item.name, Object.entries(item.specs).map(([name, value]) => `${name} ${value}`).join(", "), {}, [item.category, item.notes], 0.5)),
    ...store.list("needs", { where: `"spec" GLOB '*[0-9]*'` }).filter((need) => views.projectRow(need.projectId)).map((need) => known(need.id, need.name, need.spec!, place(need.projectId), [], 0))
  ];
}
