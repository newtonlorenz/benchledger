/** Old projects with their versions, parts lists, tasks, plans and history. */
import type { Stage, Verdict } from "../contract/index.js";
import { convert, tidy } from "../rules/units.js";
import { sameNameKey, slugify } from "../rules/words.js";
import type { Codes, Ready, Tally } from "./carry.js";
import { text } from "./fields.js";
import { PartsLists } from "./lines.js";
import { MIGRATION, Making, noteRow } from "./making.js";
import type { OldLine, OldProject, OldRecord, OldReservation, OldRevision, OldWork, OldWorkshop } from "./read.js";
import { amount, bullets, capital, clip, day, lines, paragraphs, plain, sentence } from "./wording.js";

const STAGE: Record<string, Stage> = { idea: "idea", planned: "design", ready: "source", building: "make", validating: "test", complete: "done" };

/** How sure the old app was of a revision, least first. */
const RUNGS = ["concept", "CAD complete", "DFAM reviewed", "mesh validated", "slicer validated", "test printed", "fit/function verified", "production approved"];
const SLICED = RUNGS.indexOf("slicer validated");
const PRINTED = RUNGS.indexOf("test printed");
const PROVEN = RUNGS.indexOf("fit/function verified");
const rung = (revision: OldRevision | undefined): number => RUNGS.indexOf(revision?.status ?? "");

const LABEL_LENGTH = 40;

export interface Converted {
  projects: Ready<"projects">[];
  versions: Ready<"versions">[];
  needs: Ready<"needs">[];
  tasks: Ready<"tasks">[];
  runs: Ready<"runs">[];
  steps: Ready<"steps">[];
  notes: Ready<"notes">[];
}

interface Plan {
  project: OldProject;
  id: string;
  revisions: OldRevision[];
  latest: OldRevision | undefined;
  /** The revision whose parts list still counts. */
  partsFrom: OldRevision | undefined;
  works: OldWork[];
}

export class Projects {
  readonly #old: OldWorkshop;
  readonly #codes: Codes;
  readonly #tally: Tally;
  readonly #parts: PartsLists;
  readonly #making: Making;
  readonly #plans: Plan[];
  readonly #out: Converted = { projects: [], versions: [], needs: [], tasks: [], runs: [], steps: [], notes: [] };
  readonly #slugs = new Set<string>();
  readonly #unfinished: string[] = [];

  /** Hands out every code first, because files, notes and plans point at each other. */
  constructor(old: OldWorkshop, codes: Codes, tally: Tally, now: string) {
    this.#old = old;
    this.#codes = codes;
    this.#tally = tally;
    this.#parts = new PartsLists(old, codes, now);
    this.#making = new Making(old, codes);
    this.#plans = old.projects.filter((project) => !project.removed).map((project) => this.#prepare(project));
    // Quotes and set-asides are part of their line now.
    for (const { id, content } of old.records.filter((record) => record.kind === "requirement_offer")) this.#follow(id, text(content, "bomLineId"));
    for (const held of old.reservations) this.#follow(held.id, held.lineId);
  }

  #follow(oldId: string, lineId: string | null): void {
    const line = this.#codes.find("line", lineId);
    if (line) this.#codes.alias(oldId, line);
  }

  #prepare(project: OldProject): Plan {
    const codes = this.#codes;
    const revisions = this.#old.revisions.filter((revision) => revision.parentId === project.id);
    const listed = (revision: OldRevision): boolean => this.#old.lines.some((line) => line.revisionId === revision.id);
    const latest = revisions.at(-1);
    // A new revision started with an empty list in the old app, so an untouched one says nothing about what is needed.
    const partsFrom = latest && !listed(latest) ? revisions.findLast(listed) ?? latest : latest;
    const works = this.#old.works.filter((work) => work.projectId === project.id);
    const id = codes.assign("project", project.id, "projects");
    for (const revision of revisions) codes.assign("revision", revision.id, "versions");
    for (const revision of revisions) {
      for (const line of this.#parts.of(revision.id)) {
        if (revision === partsFrom) codes.assign("line", line.id, "needs");
        else codes.link("line", line.id, codes.find("revision", revision.id)!);
      }
      for (const setup of this.#old.setups) if (setup.revisionId === revision.id) codes.assign("setup", setup.id, "notes");
    }
    for (const work of works) {
      const task = codes.assign("work", work.id, "tasks");
      for (const stage of this.#old.workRevisions) if (stage.parentId === work.id) codes.link("workRevision", stage.id, task);
    }
    return { project, id, revisions, latest, partsFrom, works };
  }

  /** Files must have their codes by now. Their notes may gain a caption here. */
  convert(files: readonly Ready<"files">[]): Converted {
    for (const plan of this.#plans) this.#convertOne(plan, files);
    if (this.#unfinished.length > 0) {
      this.#tally.warn(`The old BenchLedger did not say whether these archived projects were finished, so they are in the archive at the stage they had reached: ${this.#unfinished.join(", ")}.`);
    }
    if (this.#parts.unclear.length > 0) {
      this.#tally.warn(`Some stock was set aside in a way that does not fit the parts list, so it is only written in the notes: ${this.#parts.unclear.join("; ")}.`);
    }
    return this.#out;
  }

  #convertOne(plan: Plan, files: readonly Ready<"files">[]): void {
    const { project, id, revisions, latest, partsFrom, works } = plan;
    const records = this.#old.records.filter((record) => record.projectId === project.id);
    const versions = this.#versions(plan);
    const current = versions.at(-1)!;
    const listed = partsFrom ? this.#parts.of(partsFrom.id) : [];
    const needs = listed.map((line, position) => this.#parts.need(line, id, position, partsFrom!.createdAt));
    this.#moveHolds(plan, listed, needs);
    const closedOut = this.#old.closeOuts.some((entry) => revisions.some((revision) => revision.id === entry.revisionId) && entry.finished);
    const stage = stageOf(project, latest, needs.length > 0, closedOut);
    const done = stage === "done";
    if (project.archivedAt && !done) this.#unfinished.push(`${project.name} (${id})`);

    this.#out.projects.push({
      id, slug: this.#slug(project, id), name: clip(project.name, 200), goal: project.brief, stage, standing: standingOf(plan, done, needs.length), standingAt: null, standingBy: null,
      coverId: this.#cover(plan, records, files), currentVersionId: current.id, tags: [], archivedAt: project.archivedAt, createdAt: project.createdAt, updatedAt: project.updatedAt
    });
    this.#out.versions.push(...versions);
    this.#out.needs.push(...needs);
    this.#out.tasks.push(...works.map((work, position) => this.#task(work, id, position, project.status === "complete")));
    this.#plansAndGuides(plan, records, done);
    this.#history(plan);
    if (partsFrom && partsFrom !== latest && needs.length > 0) {
      this.#tally.warn(`${project.name} (${id}) had no parts list for ${latest!.label}, so it keeps the one from ${partsFrom.label}. Check that it still fits.`);
    }
  }

  // -------------------------------------------------------------- versions

  #versions({ project, id, revisions, latest, partsFrom }: Plan): Ready<"versions">[] {
    if (revisions.length === 0) {
      return [{
        id: this.#codes.next("versions"), projectId: id, number: 1, label: "v1", changes: null, why: null, verdict: "untested", learned: null, partsSnapshot: null,
        createdAt: project.createdAt, updatedAt: project.createdAt
      }];
    }
    const taken = new Set<string>();
    return revisions.map((revision) => {
      const label = freeLabel(revision, taken);
      const snapshot = revision === latest ? [] : this.#parts.snapshot(revision.id);
      const detailed = revision === partsFrom ? [] : this.#parts.of(revision.id);
      if (detailed.some((line) => this.#parts.hasMore(line))) {
        const about = { projectId: id, versionId: this.#codes.find("revision", revision.id) };
        this.#out.notes.push(noteRow(this.#codes, about, revision.createdAt, `Parts list of ${label} in detail`, paragraphs(...detailed.map((line) => this.#parts.describe(line)))));
      }
      return {
        id: this.#codes.find("revision", revision.id)!, projectId: id, number: revision.number, label,
        changes: paragraphs(revision.label.length > LABEL_LENGTH && revision.label, revision.notes, this.#route(revision)), why: null,
        verdict: verdictOf(revision), learned: `Status in the old BenchLedger: ${revision.status}.`, partsSnapshot: snapshot.length > 0 ? snapshot : null,
        createdAt: revision.createdAt, updatedAt: revision.createdAt
      };
    });
  }

  #route(revision: OldRevision): string | null {
    const printer = this.#old.items.find((item) => item.id === revision.printerId);
    const on = printer ? ` on ${printer.name} (${this.#codes.find("item", printer.id)})` : "";
    const route = revision.route === "ready_made" ? "Uses ready-made parts, nothing to print." : revision.route === "none" ? "Nothing to print."
      : revision.route === "printed" || on ? `To be 3D printed${on}.` : null;
    return lines(route, revision.machine && sentence(`Machine: ${revision.machine}`), revision.material && sentence(`Material: ${revision.material}`));
  }

  // -------------------------------------------------------------- parts

  /** Stock an older revision, or a line since dropped, still held. It stays set aside when the current list uses the same item. */
  #moveHolds({ project, id, revisions }: Plan, listed: readonly OldLine[], needs: readonly Ready<"needs">[]): void {
    const direct = new Set(listed.map((line) => line.id));
    const mine = new Set(revisions.map((revision) => revision.id));
    const loose = this.#old.reservations.filter((held) => mine.has(held.revisionId) && !direct.has(held.lineId ?? ""));
    const left: OldReservation[] = [];
    for (const held of loose) {
      const item = this.#codes.find("item", held.itemId);
      const need = item === null ? undefined : needs.find((entry) => entry.itemId === item);
      const inNeed = need ? convert(held.quantity, this.#unitOf(held), need.unit) : null;
      if (need && inNeed !== null) need.setAside = tidy(Math.min(Math.max(need.quantity, need.setAside), need.setAside + inNeed));
      else left.push(held);
    }
    if (left.length === 0) return;
    const said = left.map((held) => `${amount(held.quantity, this.#unitOf(held))} of ${this.#old.items.find((item) => item.id === held.itemId)?.name ?? "something no longer on record"}`);
    this.#out.notes.push(noteRow(
      this.#codes, { projectId: id, versionId: null }, project.updatedAt, "Stock that was set aside",
      `Nothing on the current parts list uses these, so they are free again:\n${bullets(said)!}`
    ));
    this.#tally.warn(`${project.name} (${id}) had stock set aside that its current parts list does not use. It is free again: ${said.join(", ")}.`);
  }

  #unitOf(held: OldReservation): string {
    return this.#old.items.find((item) => item.id === held.itemId)?.unit ?? "pcs";
  }

  // -------------------------------------------------------------- picture

  #cover({ project, latest }: Plan, records: readonly OldRecord[], files: readonly Ready<"files">[]): string | null {
    const mine = files.filter((file) => file.projectId === this.#codes.find("project", project.id));
    let chosen: string | null = null;
    const presentations = records.filter((record) => record.kind === "project_presentation").sort((a, b) => this.#order(a) - this.#order(b));
    for (const { content } of presentations) {
      const file = mine.find((entry) => entry.id === this.#codes.find("file", text(content, "coverArtifactId")));
      if (!file) continue;
      chosen = file.id;
      const kind = { render: "Rendered picture", reference: "Reference picture, not the finished thing", built_photo: "Photo of the finished thing" }[text(content, "imageKind") ?? ""];
      file.note = lines(text(content, "caption"), kind && sentence(kind), file.note);
    }
    if (chosen) return chosen;
    const newest = mine.filter((file) => file.replacedBy === null).reverse();
    const current = this.#codes.find("revision", latest?.id);
    const best = (kind: string): string | undefined => (newest.find((file) => file.kind === kind && file.versionId === current) ?? newest.find((file) => file.kind === kind))?.id;
    return best("image") ?? best("model") ?? null;
  }

  #order(record: OldRecord): number {
    return this.#old.revisions.findIndex((revision) => revision.id === record.revisionId);
  }

  // -------------------------------------------------------------- tasks

  #task(work: OldWork, projectId: string, position: number, projectComplete: boolean): Ready<"tasks"> {
    const assignment = this.#old.records.find((record) => record.kind === "work_assignment" && record.id === work.id);
    const state = text(assignment?.content ?? {}, "status");
    const due = text(assignment?.content ?? {}, "dueDate");
    const stages = this.#old.workRevisions.filter((stage) => stage.parentId === work.id);
    const done = state === "done" || (projectComplete && state === null);
    const at = assignment && assignment.updatedAt > work.updatedAt ? assignment.updatedAt : work.updatedAt;
    const status = work.retired ? "dropped" : done ? "done" : "open";
    return {
      id: this.#codes.find("work", work.id)!, projectId, title: clip(work.name, 200),
      detail: paragraphs(
        work.description,
        lines(
          work.kind && work.kind !== "other" && `Kind of work: ${plain(work.kind)}.`, (state === "in_progress" || state === "blocked") && `${capital(plain(state))} when it was brought over.`,
          due && sentence(`Due ${Number.isNaN(Date.parse(due)) ? due : day(due)}`)
        ),
        text(assignment?.content ?? {}, "notes"),
        bullets(stages.filter((stage) => stage.notes !== null || stage.status !== "concept" || stages.length > 1).map((stage) => [`${stage.label}: ${stage.status}`, stage.notes].filter(Boolean).join(", ")))
      ),
      // Somebody was named for it, so it was meant for a person.
      who: text(assignment?.content ?? {}, "assigneeId") ? "you" : "agent", status, answerKind: "done", options: [], unit: null, answer: null, answerFileId: null,
      answeredAt: status === "open" ? null : at, answeredBy: null, fileId: null, itemId: null, runId: null, needId: null, checkId: null, askedBy: MIGRATION, position, createdAt: work.createdAt, updatedAt: at
    };
  }

  // -------------------------------------------------------------- plans, guides and records

  #plansAndGuides({ project, id, revisions }: Plan, records: readonly OldRecord[], done: boolean): void {
    const of = (kind: string): OldRecord[] => records.filter((record) => record.kind === kind).sort((a, b) => this.#order(a) - this.#order(b));
    const about = (record: OldRecord): { projectId: string; versionId: string | null } => ({ projectId: id, versionId: this.#codes.find("revision", record.revisionId) });

    const plans = of("build_plan");
    const active = !done && project.archivedAt === null;
    for (const plan of plans) {
      // A plan somebody already printed from is history, not something waiting to be printed.
      const waiting = active && plan === plans.at(-1) && rung(revisions.find((revision) => revision.id === plan.revisionId)) < PRINTED;
      const runs = waiting ? this.#making.plannedRuns(plan, about(plan)) : [];
      this.#out.runs.push(...runs);
      const note = this.#making.planNote(plan, about(plan), !waiting);
      if (note) this.#out.notes.push(note);
    }

    const guides = of("assembly");
    for (const guide of guides) {
      const current = guide === guides.at(-1);
      if (current) this.#out.steps.push(...this.#making.steps(guide, id, done));
      const note = this.#making.guideNote(guide, about(guide), !current);
      if (note) this.#out.notes.push(note);
    }
  }

  #history({ id, revisions }: Plan): void {
    const nameOf = (lineId: string): string => this.#old.lines.find((line) => line.id === lineId)?.name ?? "A part";
    const add = (oldId: string, note: Ready<"notes">): void => {
      this.#codes.alias(oldId, note.id);
      this.#out.notes.push(note);
    };
    for (const revision of revisions) {
      const about = { projectId: id, versionId: this.#codes.find("revision", revision.id) };
      const here = (entry: { revisionId: string }): boolean => entry.revisionId === revision.id;
      for (const entry of this.#old.setups.filter(here)) add(entry.id, this.#making.setup(entry, about));
      for (const entry of this.#old.inspections.filter(here)) add(entry.id, this.#making.inspection(entry, about));
      for (const entry of this.#old.closeOuts.filter(here)) add(entry.id, this.#making.closeOut(entry, about, revision.label, nameOf));
    }
  }

  #slug(project: OldProject, id: string): string {
    const base = slugify(project.slug ?? project.name);
    let slug = base;
    for (let n = 2; this.#slugs.has(slug); n += 1) slug = `${base}-${n}`;
    this.#slugs.add(slug);
    if (project.slug && project.slug !== slug) this.#codes.alias(project.slug, id);
    return slug;
  }
}

function stageOf(project: OldProject, latest: OldRevision | undefined, hasParts: boolean, closedOut: boolean): Stage {
  if (project.archivedAt === null) return STAGE[project.status] ?? "idea";
  const reached = rung(latest);
  if (closedOut || reached >= PROVEN) return "done";
  if (reached === PRINTED) return "test";
  if (reached === SLICED) return "make";
  return reached > 0 || hasParts ? "design" : "idea";
}

function verdictOf(revision: OldRevision): Verdict {
  return rung(revision) >= PROVEN ? "works" : "untested";
}

function standingOf({ project, latest, partsFrom }: Plan, done: boolean, parts: number): string {
  return [
    "Brought over from the old BenchLedger.", latest && !done && `${latest.label} was at "${latest.status}".`, project.onHold && "It was on hold.",
    project.archivedAt && !done && "It was archived, and nothing says it was finished.",
    partsFrom && partsFrom !== latest && parts > 0 && `The parts list is the one from ${partsFrom.label}.`
  ].filter(Boolean).join(" ");
}

/** Labels are short and differ within a project, so "R02" always means one version. */
function freeLabel(revision: OldRevision, taken: Set<string>): string {
  const base = clip(revision.label, LABEL_LENGTH);
  let label = base;
  for (let n = 2; taken.has(sameNameKey(label)); n += 1) label = `${clip(base, LABEL_LENGTH - 5)} (${n})`;
  taken.add(sameNameKey(label));
  return label;
}
