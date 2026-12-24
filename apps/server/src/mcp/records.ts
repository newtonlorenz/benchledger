/** Whole records written for a model to read: a project, an item, a file, a run and so on. */
import { sameNameKey } from "@benchledger/core/words";
import type {
  ActivityDetail, BenchFile, Check, ItemDetail, Links, Need, Note, NoteType, Order, OpOutput, ProjectDetail, Run, Step, Task, Version
} from "@benchledger/core";
import { amount, bytes, clip, count, date, flat, join, labelled, moment, money, page, quote, section, settings } from "./format.js";
import {
  checkLine, fileLine, fileState, machineFacts, metaText, needLine, noteLine, offerText, orderLine, partsSummary, quantity, RESULT_WORDS, runLine, stepLine,
  stockEventLine, taskLine, VERDICT_WORDS, versionLine
} from "./lines.js";

export interface RenderContext {
  links: Links;
  now: Date;
  /** Code of the page where the person can add a file by hand. Only for add_file. */
  dropPage?: string | null;
  /** What there is instead, when a search finds nothing: "P-1 Harbour lamp". */
  projects?: readonly string[];
}

/** An address on this computer is no use on the phone in somebody's hand. */
const ONLY_HERE = /^https?:\/\/(?:localhost|127\.|\[::1\])/iu;
export const address = (id: string, { links }: RenderContext): string => `${links.page(id)}${ONLY_HERE.test(links.page(id)) ? " (opens on this computer only)" : ""}`;
export const pageLink = (id: string, context: RenderContext): string => `Page: ${address(id, context)}`;
const heading = (thing: { id: string; name: string }): string => `# ${clip(thing.name, 200)} (${thing.id})`;

// ---------------------------------------------------------------- a project

const SECTIONS = ["parts", "tasks", "checks", "steps", "versions", "runs", "files", "notes", "orders"] as const;
export type Section = (typeof SECTIONS)[number];

/** Missing things first: they decide what happens next. */
const NEED_ORDER: readonly Need["state"][] = ["buy", "decide", "make", "check", "ordered", "have"];

function partsSection(project: ProjectDetail, now: Date, limit: number, rest: string): string | null {
  const required = project.needs.filter((need) => need.state !== "have");
  const sorted = [...project.needs].sort((a, b) => NEED_ORDER.indexOf(a.state) - NEED_ORDER.indexOf(b.state) || a.position - b.position);
  // Everything missing is shown. Only parts already in hand may be cut.
  return section(`Parts: ${project.parts.total === 0 ? "none required" : partsSummary(project)}`, sorted.map((need) => needLine(need, now)), { limit: Math.max(limit, required.length), rest });
}

const NOTE_TITLES: readonly (readonly [NoteType, string])[] = [
  ["decision", "Decisions"], ["fact", "Facts and dimensions"], ["problem", "Problems"], ["lesson", "Lessons"], ["note", "Notes"]
];

export function projectText(project: ProjectDetail, context: RenderContext, include?: readonly Section[]): string {
  const { now } = context;
  const wants = (name: Section): boolean => !include || include.includes(name);
  // Asking for a section by name means wanting all of it.
  const upTo = (usual: number): number => (include ? 500 : usual);
  const more = (name: Section): string => (include ? "use search or fetch" : `use get_project with include ["${name}"]`);

  const current = project.allVersions.find((version) => version.isCurrent);
  const earlier = project.allVersions.filter((version) => !version.isCurrent).reverse();
  const open = project.tasks.filter((task) => task.status === "open");
  const answered = project.tasks
    .filter((task) => task.who === "you" && task.status === "done")
    .sort((a, b) => (b.answeredAt ?? b.updatedAt).localeCompare(a.answeredAt ?? a.updatedAt));
  const finished = project.tasks.filter((task) => task.who === "agent" && task.status === "done");
  const notes = project.notes.filter((note) => !note.supersededBy);
  const old = (versionId: string | null): string | undefined =>
    versionId === null || !project.currentVersion || versionId === project.currentVersion.id ? undefined : (project.versions.find(({ id }) => id === versionId)?.label ?? versionId);
  const files = project.files.filter((file) => !file.replacedBy);
  const filesNow = [...files.filter((file) => !old(file.versionId)), ...files.filter((file) => old(file.versionId))];
  const stepsLeft = project.steps.filter((step) => !step.done).length;

  return page([
    heading(project),
    join([`Stage: ${project.stage}`, project.archivedAt && "archived", project.tags.length > 0 && `tags: ${project.tags.join(", ")}`, `last touched ${date(project.lastActivityAt, now)}`, `rev ${project.rev}`]),
    project.goal && labelled("**Goal:**", project.goal, 1500, "the goal is longer than this"),
    project.where
      ? labelled("**Where it stands:**", project.where, 1500, "this is longer")
      : "**Where it stands:** not written yet. Set `where` with save_project when you know.",
    project.whereAt && `Written ${date(project.whereAt, now)}${project.whereBy ? ` by ${clip(project.whereBy.name, 60)}` : ""}.${project.whereStale ? " The work has moved on since, so check that it still holds." : ""}`,
    current
      ? `**Current version:** ${flat(versionLine(current))}`
      : project.currentVersion && `**Current version:** ${project.currentVersion.id} ${clip(project.currentVersion.label)}: ${VERDICT_WORDS[project.currentVersion.verdict]}.`,
    section("Waiting for the person", open.filter((task) => task.who === "you").map((task) => taskLine(task, now)), { limit: upTo(20), rest: more("tasks") }),
    section("Answered questions", answered.map((task) => taskLine(task, now)), { limit: upTo(10), rest: more("tasks") }),
    ...NOTE_TITLES.slice(0, 2).map(([type, title]) => notesSection(notes, type, title, now, upTo(25), more("notes"))),
    project.needs.length > 0 && partsSection(project, now, upTo(40), more("parts")),
    section("To do for an assistant", open.filter((task) => task.who === "agent").map((task) => taskLine(task, now)), { limit: upTo(20), rest: more("tasks") }),
    section("Checks: what must be true", checkLines(project, old, now), { limit: upTo(30), rest: more("checks") }),
    section("Runs, newest first", project.runs.map((run) => runLine(run, now)), { limit: upTo(12), rest: more("runs") }),
    ...NOTE_TITLES.slice(2).map(([type, title]) => notesSection(notes, type, title, now, upTo(12), more("notes"))),
    section(`Build steps: ${stepsLeft === 0 ? "all done" : `${stepsLeft} of ${project.steps.length} left`}`, project.steps.map(stepLine), { limit: upTo(25), rest: more("steps") }),
    section("Files (open with read_file)", filesNow.map((file) => fileLine(file, old(file.versionId))), { limit: upTo(20), rest: more("files") }),
    section("Orders", project.orders.map((order) => orderLine(order, now)), { limit: upTo(8), rest: more("orders") }),
    section("Earlier versions", earlier.map(versionLine), { limit: upTo(6), rest: more("versions") }),
    wants("tasks") && finished.length > 0 && !include && `Finished by assistants: ${count(finished.length, "task")}.`,
    include && `Showing only: ${include.join(", ")}.`,
    pageLink(project.id, context)
  ]);
}

function notesSection(notes: readonly Note[], type: NoteType, title: string, now: Date, limit: number, rest: string): string | null {
  return section(title, notes.filter((note) => note.type === type).map((note) => noteLine(note, now)), { limit, rest });
}

/**
 * Every version has its own copy of the checks. Each is listed once: as it stands for the
 * current version, with the last older result as long as there is no new one.
 */
function checkLines({ checks, versions }: ProjectDetail, old: (versionId: string | null) => string | undefined, now: Date): string[] {
  const current = checks.filter((check) => !old(check.versionId));
  const age = (check: Check): number => versions.findIndex(({ id }) => id === check.versionId);
  const tested = checks.filter((check) => old(check.versionId) && check.result !== "pending").sort((a, b) => age(a) - age(b));
  const last = new Map(tested.map((check) => [sameNameKey(check.name), check]));
  const known = new Set(current.map((check) => sameNameKey(check.name)));
  return [
    ...current.map((check) => {
      const before = check.result === "pending" ? last.get(sameNameKey(check.name)) : undefined;
      return join([checkLine(check, now), before && `on ${old(before.versionId)} it was ${join([RESULT_WORDS[before.result], before.measured && `measured ${clip(before.measured, 100)}`], ", ")}`]);
    }),
    ...[...last].filter(([name]) => !known.has(name)).map(([, check]) => checkLine(check, now, old(check.versionId)))
  ];
}

// ---------------------------------------------------------------- one record

export function fileText(file: BenchFile, context: RenderContext): string {
  const { slice, model, board } = file.meta;
  const details = [
    metaText(file.meta),
    fileState(file) === "still being read" ? "Still being read. Ask again in a moment for its details." : fileState(file),
    ...(slice && slice.plates.length > 1
      ? slice.plates.slice(0, 20).map((plate) => `Plate ${plate.index}${plate.name ? ` ${clip(plate.name, 60)}` : ""}: ${join([
          plate.minutes !== null && `${Math.round(plate.minutes)} min`, plate.grams !== null && amount(plate.grams, "g"), clip(plate.objects.join(", "), 200)
        ], ", ")}`)
      : []),
    slice && filaments(slice.plates.flatMap((plate) => plate.filaments)),
    slice && Object.keys(slice.settings).length > 0 ? `Settings: ${settings(slice.settings, 40)}` : "",
    model?.partNames?.length ? `Parts in the model: ${clip(model.partNames.join(", "), 400)}` : "",
    board && board.components.length > 0
      ? `Components: ${clip(board.components.map((part) => `${part.reference}${part.value ? ` ${part.value}` : ""}${part.side === "back" ? " (back)" : ""}`).join(", "), 2000)}`
      : ""
  ];
  return page([
    heading(file),
    join([file.kind, bytes(file.size), file.edition > 1 && `edition ${file.edition}`, `added by ${file.author.name} ${date(file.createdAt, context.now)}`]),
    details.filter(Boolean).join("\n"),
    file.replacedBy && `A newer edition replaced this one: ${file.replacedBy}.`,
    file.note && labelled("Note:", file.note, 1000, "the note is longer"),
    belongsTo([file.projectId, file.versionId, file.itemId, file.runId]),
    pageLink(file.id, context)
  ]);
}

function filaments(used: readonly { type: string | null; color: string | null; grams: number | null }[]): string {
  const totals = new Map<string, number>();
  for (const { type, color, grams } of used) {
    const name = [type, color].filter(Boolean).join(" ");
    if (name) totals.set(name, (totals.get(name) ?? 0) + (grams ?? 0));
  }
  return totals.size ? `Filament: ${[...totals].map(([name, grams]) => (grams > 0 ? `${amount(grams, "g")} ${name}` : name)).join(", ")}` : "";
}

const belongsTo = (ids: readonly (string | null)[]): string | null => {
  const known = ids.filter((id): id is string => id !== null);
  return known.length ? `Belongs to: ${known.join(", ")}` : null;
};

function itemText({ item, events, usedIn, runs, orders, notes, files }: ItemDetail, context: RenderContext): string {
  const { now } = context;
  return page([
    heading(item),
    join([item.kind, item.category, quantity(item, now), item.location, item.archivedAt && "archived", `rev ${item.rev}`]),
    [
      item.machine && machineFacts(item.machine).join(" · "),
      item.setAside > 0 && `Set aside for projects: ${amount(item.setAside, item.unit)}`,
      item.onOrder > 0 && `On order: ${amount(item.onOrder, item.unit)}`,
      item.lowAt !== null && `Low at: ${amount(item.lowAt, item.unit)}`,
      item.want !== null && item.want > 0 && `On the shopping list: ${amount(item.want, item.unit)}`,
      (item.brand || item.model) && `Make: ${[item.brand, item.model].filter(Boolean).join(" ")}`,
      Object.keys(item.specs).length > 0 && `Specs: ${settings(item.specs, 60)}`,
      (item.supplier || item.url) && `Bought from: ${[item.supplier, item.url].filter(Boolean).join(" ")}`,
      item.unitCost !== null && `Cost: ${money(item.unitCost, item.currency)} per ${item.unit === "pcs" ? "piece" : item.unit}`,
      item.tags.length > 0 && `Tags: ${item.tags.join(", ")}`
    ].filter((line): line is string => Boolean(line)).map(flat).join("\n"),
    item.notes && labelled("Notes:", item.notes, 3000, "the notes are longer"),
    section("Needed by", usedIn.map(({ projectId, projectName, need }) => `${projectId} ${clip(projectName, 80)}: ${amount(need.quantity, need.unit)}, ${need.because}`), { limit: 20 }),
    section("Notes", notes.map((note) => noteLine(note, now, { project: true })), { limit: 20 }),
    section("Runs", runs.map((run) => runLine(run, now, { project: true })), { limit: 10, rest: "use recall" }),
    section("Orders", orders.map((order) => orderLine(order, now)), { limit: 6 }),
    section("Files", files.map((file) => fileLine(file)), { limit: 10 }),
    section("Stock history", events.map((event) => stockEventLine(event, now)), { limit: 10 }),
    pageLink(item.id, context)
  ]);
}

/** The full text of one simple record: the line every list shows, then anything that line had to cut. */
function lineText(id: string, line: string, long: readonly (string | null)[], places: readonly (string | null)[], rev: number, context: RenderContext): string {
  const shown = flat(line);
  const cut = long.filter((text): text is string => text !== null && !shown.includes(text.trim()));
  return page([shown, ...cut.map((text) => quote(text, 20_000, "cut here")), belongsTo(places), `rev ${rev}`, pageLink(id, context)]);
}

function noteText(note: Note, context: RenderContext): string {
  return lineText(note.id, `${note.type}: ${noteLine(note, context.now)}`, [note.body], [note.projectId, note.versionId, note.itemId, note.runId], note.rev, context);
}

function taskText(task: Task, context: RenderContext): string {
  return lineText(task.id, taskLine(task, context.now, { project: true }), [task.detail, task.answer], [task.projectId, task.itemId, task.runId], task.rev, context);
}

function runText(run: Run, context: RenderContext): string {
  const line = runLine(run, context.now, { project: true, settings: 80 });
  return lineText(run.id, line, [run.note], [run.projectId, run.versionId, run.machineId], run.rev, context);
}

/** A version comes with what was made and found out with it. */
type VersionRecord = Version & Partial<Pick<ProjectDetail, "checks" | "runs" | "files" | "notes">>;

function versionText(version: VersionRecord, context: RenderContext): string {
  const { now } = context;
  const parts = version.partsSnapshot?.map((part) => `${amount(part.quantity, part.unit)} ${clip(part.name, 120)}${part.itemId ? ` (${part.itemId})` : ""}`) ?? [];
  return page([
    lineText(version.id, versionLine(version), [version.changes, version.why, version.learned], [version.projectId], version.rev, context),
    section("Checks", (version.checks ?? []).map((check) => checkLine(check, now)), { limit: 40 }),
    section("Runs", (version.runs ?? []).map((run) => runLine(run, now)), { limit: 20 }),
    section("Notes", (version.notes ?? []).map((note) => `${note.type} ${noteLine(note, now)}`), { limit: 30 }),
    section("Files", (version.files ?? []).filter((file) => !file.replacedBy).map((file) => fileLine(file)), { limit: 20 }),
    section("Parts list at the time", parts, { limit: 100 })
  ]);
}

function needText(need: Need, context: RenderContext): string {
  return page([
    lineText(need.id, needLine(need, context.now), [need.spec, need.note, need.undecided, need.decided], [need.projectId, need.itemId], need.rev, context),
    section("Offers", need.offers.map((offer) => offerText(offer, context.now)), { limit: 30 })
  ]);
}

function orderText(order: Order, context: RenderContext): string {
  return lineText(order.id, orderLine(order, context.now, { lines: 200 }), [order.note, order.url], [], order.rev, context);
}

function checkText(check: Check, context: RenderContext): string {
  return lineText(check.id, checkLine(check, context.now), [check.expected, check.measured, check.note], [check.projectId, check.versionId], check.rev, context);
}

function stepText(step: Step, context: RenderContext): string {
  return lineText(step.id, stepLine(step), [step.body], [step.projectId, step.fileId], step.rev, context);
}

function activityText(entry: ActivityDetail, context: RenderContext): string {
  const { now } = context;
  return page([
    `${entry.id} ${moment(entry.at, now)}, ${clip(entry.actor.name, 60)}: ${clip(entry.summary, 1000)}`,
    entry.undoneAt ? `Undone ${moment(entry.undoneAt, now)}.` : entry.undoable && `To take it back, use undo with ${entry.id}.`,
    section("What it changed", entry.changes, { limit: 100 }),
    entry.refs.length > 0 && `About: ${entry.refs.join(", ")}`
  ]);
}

/** Renders the record behind a code. Falls back to the plain text that came with it. */
export function recordText(record: OpOutput<"fetch">, context: RenderContext): string {
  const { data, type, title } = record;
  const text = page([`${record.id} ${clip(title)}`, quote(record.text, 20_000, "cut here")]);
  if (typeof data !== "object" || data === null) return text;
  // The contract leaves `data` open, so each shape is recognised by a field only it has.
  const has = (key: string): boolean => key in data;
  const renderers: Record<OpOutput<"fetch">["type"], () => string | null> = {
    item: () => (has("events") ? itemText(data as ItemDetail, context) : null),
    project: () => (has("needs") ? projectText(data as ProjectDetail, context) : null),
    version: () => (has("verdict") ? versionText(data as VersionRecord, context) : null),
    run: () => (has("materials") ? runText(data as Run, context) : null),
    note: () => (has("basis") ? noteText(data as Note, context) : null),
    order: () => (has("lines") ? orderText(data as Order, context) : null),
    file: () => (has("sha256") ? fileText(data as BenchFile, context) : null),
    task: () => (has("answerKind") ? taskText(data as Task, context) : null),
    need: () => (has("because") ? needText(data as Need, context) : null),
    check: () => (has("measured") ? checkText(data as Check, context) : null),
    step: () => (has("needIds") ? stepText(data as Step, context) : null),
    activity: () => (has("changes") ? activityText(data as ActivityDetail, context) : null)
  };
  return renderers[type]() ?? text;
}
