/** Questions for the person, single tasks, and things worth remembering. */
import { BenchError } from "../contract/index.js";
import type { FactBasis, OpParsed } from "../contract/index.js";
import { changeStock } from "../rules/stock.js";
import { convert, normalUnit, readAmount, say } from "../rules/units.js";
import { sameNameKey } from "../rules/words.js";
import type { NewRow, Tx } from "../store/store.js";
import type { CheckRow, NoteRow, TaskRow } from "../store/tables.js";
import type { Handler } from "./context.js";
import { fileOf, linkTo, resolve, resolveVersion } from "./resolve.js";
import { Views } from "./views.js";
import { brief, count } from "./words.js";

type TaskInput = OpParsed<"save_task">;

const nextTaskPosition = (tx: Tx, projectId: string | null): number =>
  tx.list("tasks", { where: `"projectId" IS ?`, params: [projectId] }).reduce((most, task) => Math.max(most, task.position + 1), 0);

function blankTask(tx: Tx, projectId: string | null, title: string): NewRow<"tasks"> {
  return {
    projectId, title, detail: null, who: "agent", status: "open", answerKind: "done", options: [], unit: null, answer: null, answerFileId: null,
    answeredAt: null, answeredBy: null, fileId: null, itemId: null, runId: null, needId: null, checkId: null, askedBy: tx.actor, position: nextTaskPosition(tx, projectId)
  };
}

export const ask_maker: Handler<"ask_maker"> = (ctx, input) => {
  const notes: string[] = [];
  const rows = ctx.write((tx) => {
    const project = input.project ? resolve(tx, "projects", input.project) : undefined;
    const open = tx.list("tasks", { where: `"status" = 'open' AND "who" = 'you'` });
    const asked = input.questions.map((question) => {
      const need = question.need ? resolve(tx, "needs", question.need, project ? { projectId: project.id } : {}) : undefined;
      if (need && project && need.projectId !== project.id) throw new BenchError("invalid", `${need.id} belongs to another project.`);
      const check = question.check ? checkOf(tx, question.check, project?.id ?? need?.projectId ?? null) : undefined;
      if (check && project && check.projectId !== project.id) throw new BenchError("invalid", `${check.id} belongs to another project.`);
      const projectId = project?.id ?? need?.projectId ?? check?.projectId ?? null;
      // Whoever asks which one to take opens the decision again. A yes or a number may be about anything.
      if (need?.decided && (question.options?.length || question.answer === "choice" || question.answer === "text")) tx.update("needs", need.id, { decided: null });
      const twin = open.find((task) => task.projectId === projectId && sameNameKey(task.title) === sameNameKey(question.title));
      if (twin) {
        notes.push(`"${twin.title}" is already waiting for an answer (${twin.id}).`);
        return tx.update("tasks", twin.id, { needId: need?.id, checkId: check?.id });
      }
      if (question.answer === "choice" && (question.options?.length ?? 0) < 2) throw new BenchError("invalid", `"${question.title}" is a choice, so give it at least two options.`);
      return tx.insert("tasks", {
        ...blankTask(tx, projectId, question.title), who: "you", detail: question.detail ?? null, answerKind: question.answer ?? (question.options?.length ? "choice" : "done"),
        options: question.options ?? [], unit: question.unit ?? null, itemId: linkTo(tx, "items", question.item) ?? null, runId: linkTo(tx, "runs", question.run) ?? null, needId: need?.id ?? null, checkId: check?.id ?? null,
        fileId: question.file ? fileOf(tx, question.file, projectId).id : null
      });
    });
    const projects = new Set(asked.map((task) => task.projectId));
    const projectId = projects.size === 1 ? asked[0]!.projectId : null;
    const about = projectId ? ` about ${tx.get("projects", projectId)!.name}` : "";
    tx.say(asked.length === 1 ? `Asked you${about}: ${brief(asked[0]!.title)}` : `Asked you ${count(asked.length, "thing")}${about}`, { projectId, refs: asked.map((task) => task.id) });
    return asked;
  });
  const views = new Views(ctx.store);
  return { saved: rows.map((row) => views.task(row)), notes };
};

export const save_task: Handler<"save_task"> = (ctx, input) => {
  const notes: string[] = [];
  const row = ctx.write((tx) => {
    if (!input.task) {
      if (!input.title) throw new BenchError("invalid", "A new task needs a title.");
      const projectId = linkTo(tx, "projects", input.project) ?? null;
      const added = addTask(tx, projectId, { ...input, checkId: input.check ? checkOf(tx, input.check, projectId).id : null, title: input.title, who: input.who ?? (tx.actor.kind === "person" ? "you" : "agent") });
      tx.say(`Added the task "${brief(added.title, 70)}"`, { projectId: added.projectId, refs: [added.id] });
      return added;
    }
    const task = resolve(tx, "tasks", input.task);
    const { saved, news } = changeTask(tx, task, { ...input, projectId: linkTo(tx, "projects", input.project) }, notes);
    tx.say(news ?? `Updated "${brief(saved.title, 70)}"`, { projectId: saved.projectId, refs: [saved.id, saved.itemId] });
    return saved;
  });
  const views = new Views(ctx.store);
  const check = input.answer && row.answerKind === "confirm" ? ctx.store.get("checks", row.checkId) : undefined;
  return { task: views.task(row), check: check && check.result !== "pending" ? views.check(check) : null, notes };
};

export function addTask(tx: Tx, projectId: string | null, input: Pick<TaskInput, "detail" | "status" | "answer" | "position"> & { title: string; who: TaskRow["who"]; checkId?: string | null }): TaskRow {
  const status = input.status ?? (input.answer ? "done" : "open");
  const blank = blankTask(tx, projectId, input.title);
  return tx.insert("tasks", {
    ...blank, detail: input.detail ?? null, who: input.who, checkId: input.checkId ?? null, status, answer: input.answer || null, position: input.position ?? blank.position,
    ...(status === "open" ? {} : { answeredAt: tx.at, answeredBy: tx.actor })
  });
}

/**
 * Changes a task and does what an answer means: a count for the shelf, a decision for the parts list.
 * `news` says what happened when it was more than an edit.
 */
export function changeTask(tx: Tx, task: TaskRow, input: Partial<TaskInput> & { projectId?: string | null | undefined }, notes: string[], place = ""): { saved: TaskRow; news: string | undefined } {
  // An empty answer is no answer.
  const answer = input.answer === "" ? undefined : input.answer;
  const answered = answer != null || input.answerFile != null;
  const status = input.status ?? (answered ? "done" : undefined);
  const settled = status !== undefined && status !== "open" && (answered || task.status !== status);
  if (settled && status === "done" && !answered && task.who === "you" && task.answerKind !== "done" && tx.actor.kind !== "person") {
    throw new BenchError("invalid", `${task.id} is a question for the person. Send their \`answer\` if they told you, or status dropped if it no longer matters.`);
  }
  const saved = tx.update("tasks", task.id, {
    title: input.title, detail: input.detail, who: input.who, status, answer, projectId: input.projectId, position: input.position,
    checkId: input.check ? checkOf(tx, input.check, input.projectId ?? task.projectId).id : input.check,
    answerFileId: input.answerFile === undefined || input.answerFile === null ? input.answerFile : fileOf(tx, input.answerFile, task.projectId).id,
    ...(settled ? { answeredAt: tx.at, answeredBy: tx.actor } : status === "open" ? { answeredAt: null, answeredBy: null } : {})
  }, { ifRev: input.ifRev });
  const counted = answer != null ? countFromAnswer(tx, saved, answer, notes) : "";
  if (settled && status === "done") {
    const part = tx.get("needs", saved.needId);
    if (part?.undecided) settlePart(tx, part.id, decisionIn(saved), notes);
    // Said about a part with nothing open, only words can tell which one it is. A count or a yes cannot.
    else if (part && saved.answer && (saved.answerKind === "choice" || saved.answerKind === "text")) tx.update("needs", part.id, { decided: saved.answer });
  }
  if (answer != null) settleCheck(tx, saved, answer, notes);
  // A photo says what it shows, so nobody has to guess from IMG_4022.jpg.
  const photo = input.answerFile ? tx.get("files", saved.answerFileId) : undefined;
  if (photo && !photo.note) tx.update("files", photo.id, { note: saved.title });

  const title = `"${brief(saved.title, 70)}"${place}`;
  const passedOn = saved.who === "you" && tx.actor.kind !== "person";
  let news: string | undefined;
  if (answered) news = `${passedOn ? "Passed on your answer to" : "Answered"} ${title}${answer ? `: ${brief(answer, 60)}${saved.unit && saved.answerKind === "number" ? ` ${saved.unit}` : ""}` : " with a photo"}${counted}`;
  else if (saved.status !== task.status) news = saved.status === "done" ? (passedOn ? `Passed on that ${title} is done` : `Finished ${title}`) : `${saved.status === "dropped" ? "Dropped" : "Reopened"} ${title}`;
  return { saved, news };
}

/** An answer as it reads without its question: "Take the SCD41? Yes", "3 m". */
function decisionIn({ title, answer, answerKind, unit }: TaskRow): string | null {
  if (!answer) return null;
  return answerKind === "confirm" ? `${title} ${answer}` : answerKind === "number" && unit ? `${answer} ${unit}` : answer;
}

/** This part is decided. The answer stays with it, and is shown wherever the part is. */
export function settlePart(tx: Tx, needId: string | null, answer: string | null, notes: string[]): void {
  const need = tx.get("needs", needId);
  if (!need?.undecided) return;
  tx.update("needs", need.id, { undecided: null, decided: answer });
  notes.push(`${need.name} (${need.id}) is no longer waiting for a decision.`);
  closePartQuestions(tx, need.id, answer, notes);
}

/** Nobody has to answer which part to take once it was chosen. */
export function closePartQuestions(tx: Tx, needId: string, answer: string | null, notes: string[]): void {
  for (const task of tx.list("tasks", { where: `"needId" = ? AND "status" = 'open'`, params: [needId] })) close(tx, task, answer, notes);
}

/** An assistant that writes down a result has not heard it from the person, so then the question is only closed, not answered. */
function close(tx: Tx, task: TaskRow, answer: string | null, notes: string[]): void {
  const own = tx.actor.kind === "person";
  tx.update("tasks", task.id, { status: own ? "done" : "dropped", answer: own ? answer : null, answeredAt: tx.at, answeredBy: tx.actor });
  notes.push(`"${brief(task.title, 60)}" (${task.id}) ${own ? "is answered with it" : "no longer needs an answer"}.`);
}

/** A check by its code, or by its name: this version's before an older one's. */
function checkOf(tx: Tx, ref: string, projectId: string | null): CheckRow {
  const current = tx.get("projects", projectId)?.currentVersionId;
  const here = current ? tx.list("checks", { where: `"versionId" = ?`, params: [current] }).filter((check) => sameNameKey(check.name) === sameNameKey(ref)) : [];
  return here.length === 1 ? here[0]! : resolve(tx, "checks", ref, projectId ? { projectId } : {});
}

/** One answer counts everywhere: yes passes the check this question was about, no fails it. */
function settleCheck(tx: Tx, task: TaskRow, answer: string, notes: string[]): void {
  const check = tx.get("checks", task.checkId);
  if (!check) return;
  const called = `${check.name} (${check.id})`;
  if (task.answerKind !== "confirm") {
    const measured = task.unit && task.answerKind === "number" ? `${answer} ${task.unit}` : answer;
    tx.update("checks", check.id, { measured, at: tx.at });
    if (check.result === "pending") notes.push(`${called} now says ${brief(measured, 60)}. Whether that passes is still open.`);
    return;
  }
  const said = /^\W*(yes|no)\b\W*(.*)$/isu.exec(answer);
  if (!said) {
    notes.push(`"${brief(answer, 60)}" is neither yes nor no, so ${called} still has no result.`);
    return;
  }
  const result = said[1]!.toLowerCase() === "yes" ? "pass" : "fail";
  tx.update("checks", check.id, { result, note: said[2] || undefined, at: tx.at });
  notes.push(`${called} ${result === "pass" ? "passed" : "failed"}.`);
  startTesting(tx, task.projectId, notes);
}

/** Writing down how a check went is testing, whatever the stage still says. */
export function startTesting(tx: Tx, projectId: string | null, notes: string[]): void {
  const project = tx.get("projects", projectId);
  if (project?.stage !== "make") return;
  tx.update("projects", project.id, { stage: "test" });
  notes.push(`${project.name} is now in the testing stage.`);
}

/** The check has its result, so nobody has to answer the question about it any more. */
export function closeQuestions(tx: Tx, check: CheckRow, notes: string[]): void {
  if (check.result === "pending") return;
  for (const task of tx.list("tasks", { where: `"checkId" = ? AND "status" = 'open'`, params: [check.id] })) {
    close(tx, task, task.answerKind === "confirm" ? (check.result === "pass" ? "Yes" : "No") : check.measured, notes);
  }
}

/** "How many are left?" answered at the shelf is a count, so record it as one. */
function countFromAnswer(tx: Tx, task: TaskRow, answer: string, notes: string[]): string {
  const item = tx.get("items", task.itemId);
  if (task.answerKind !== "number" || !item || task.unit === null || convert(1, task.unit, item.unit) === null) return "";
  const typed = readAmount(answer, task.unit);
  // Nobody has half a screw, so half a screw was meant to say something else.
  if (typed === null || (normalUnit(task.unit) === "pcs" && !Number.isInteger(typed))) {
    notes.push(`"${brief(answer, 60)}" is not a clear amount in ${task.unit}, so the stock of ${item.name} was left alone. Save a count if it should change.`);
    return "";
  }
  const amount = convert(typed, task.unit, item.unit)!;
  changeStock(tx, item.id, { kind: "count", amount, reason: `Answer to "${brief(task.title, 60)}"`, projectId: task.projectId });
  notes.push(`${item.name} is now counted as ${say(amount, item.unit)}.`);
  return `. ${item.name} is now ${say(amount, item.unit)}`;
}

// ------------------------------------------------------------ memory

const BASIS_WORD: Record<FactBasis, string> = { measured: "measured", told: "as told", spec: "from a data sheet", assumed: "assumed" };

export const add_notes: Handler<"add_notes"> = (ctx, input) => {
  const notes: string[] = [];
  const rows = ctx.write((tx) => {
    const saved = input.notes.map((note) => saveNote(tx, note, notes));
    const projects = new Set(saved.map((note) => note.projectId));
    const projectId = projects.size === 1 ? [...projects][0]! : null;
    const place = tx.get("projects", projectId)?.name;
    const kind = saved[0]!.type === "note" ? "a note" : `a ${saved[0]!.type}`;
    const first = brief(saved[0]!.title, 80);
    tx.say(
      saved.length === 1 ? `${input.notes[0]!.id ? "Updated" : "Saved"} ${kind}${place ? ` for ${place}` : ""}: ${first}` : `Saved ${count(saved.length, "note")}${place ? ` for ${place}` : ""}: ${first}, and ${saved.length - 1} more`,
      { projectId, refs: saved.map((note) => note.id) }
    );
    return saved;
  });
  const views = new Views(ctx.store);
  return { saved: rows.map((row) => views.note(row)), notes };
};

function saveNote(tx: Tx, input: Parameters<Handler<"add_notes">>[1]["notes"][number], notes: string[]): NoteRow {
  const existing = input.id ? resolve(tx, "notes", input.id) : undefined;
  const run = input.run ? resolve(tx, "runs", input.run) : undefined;
  const projectId = input.project === undefined ? (existing ? undefined : (run?.projectId ?? null)) : linkTo(tx, "projects", input.project);
  const owner = projectId === undefined ? existing?.projectId : projectId;
  if (input.version && !owner) throw new BenchError("invalid", "Say which project the version belongs to.");
  const links = {
    projectId, itemId: linkTo(tx, "items", input.item), runId: run ? run.id : input.run === null ? null : undefined,
    versionId: input.version ? resolveVersion(tx, owner!, input.version).id : input.version === null ? null : existing || !run ? undefined : run.versionId
  };
  if (existing) {
    return tx.update("notes", existing.id, { type: input.type, title: input.title, body: input.body, value: input.value, unit: input.unit, basis: input.basis, tags: input.tags, ...links });
  }
  if (!input.title) throw new BenchError("invalid", "Each note needs a title: one line that makes sense on its own.");
  const type = input.type ?? "note";
  const itemId = links.itemId ?? null;
  // Within a project, "Hose diameter" is one measurement, whether or not somebody also linked the hose.
  const sameSubject = (note: NoteRow): boolean => note.itemId === itemId || (type === "fact" && note.projectId !== null && (note.itemId === null || itemId === null));
  const live = tx
    .list("notes", { where: `"supersededBy" IS NULL AND "type" = ? AND "projectId" IS ?`, params: [type, links.projectId ?? null] })
    .filter((note) => sameNameKey(note.title) === sameNameKey(input.title!) && sameSubject(note));
  // The same value in another unit, or now measured instead of assumed, is news.
  const agrees = (sent: string | null | undefined, saved: string | null): boolean => sent === undefined || sent === saved;
  const twin = live.find((note) =>
    note.value === (input.value ?? null) && note.body === (input.body ?? null) && agrees(input.unit, note.unit) && agrees(input.basis, note.basis) && agrees(links.versionId, note.versionId));
  if (twin && !input.replaces) {
    const kept = tx.update("notes", twin.id, { tags: input.tags, itemId: links.itemId, runId: links.runId });
    notes.push(`"${twin.title}" was already saved (${twin.id}).${kept.rev === twin.rev ? "" : " Its links or tags were updated."}`);
    return kept;
  }
  const note = tx.insert("notes", {
    type, title: input.title, body: input.body ?? null, value: input.value ?? null, unit: input.unit ?? null, basis: input.basis ?? null, projectId: links.projectId ?? null,
    versionId: links.versionId ?? null, itemId: links.itemId ?? null, runId: links.runId ?? null, tags: input.tags ?? [], supersededBy: null, author: tx.actor
  });
  // A dimension has one current value, so a new one takes over from the old.
  const older = input.replaces ? [resolve(tx, "notes", input.replaces)] : type === "fact" ? live : [];
  for (const old of older) {
    tx.update("notes", old.id, { supersededBy: note.id });
    const source = old.basis && old.basis !== note.basis ? `, ${BASIS_WORD[old.basis]}` : "";
    if (!input.replaces) notes.push(`${note.id} replaces ${old.id}, which said ${[old.value, old.unit].filter(Boolean).join(" ") || "something else"}${source}.`);
  }
  return note;
}
