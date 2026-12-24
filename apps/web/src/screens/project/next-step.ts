/** What comes next in a project: one true sentence, the thing to do about it, and at most one other that can be done as well. No screen code here. */
import type { BenchFile, Need, ProjectDetail, ProjectSummary, Run, RunProcess, Step, Task, Version } from "@benchledger/core/contract";
import { endOf } from "../../api/queue.js";
import { stemOf, titleFor } from "../../flows/run-guess.js";
import { WORK } from "../../flows/run-words.js";
import { VERDICT, ago, dueWords, duration, plural } from "../../kit/words.js";

export type NextAction =
  | { kind: "restore"; label: string }
  /** Asks how a print or job came out, and closes it. */
  | { kind: "finish"; label: string; run: Run; /** Its time is not over, so this is not what the page asks for yet. */ early: boolean }
  /** The dialog for the next version. */
  | { kind: "version"; label: string }
  | { kind: "go"; label: string; href: string }
  /** The form for a print or job, of a file or once more like one before. */
  | { kind: "make"; label: string; fileId?: string; like?: Run }
  /** Something planned has started. */
  | { kind: "start"; label: string; run: Run }
  | { kind: "upload"; label: string }
  /** Asks whether this version does its job. */
  | { kind: "judge"; label: string }
  | { kind: "done"; label: string };

export interface NextStep {
  line: string;
  action: NextAction | null;
  /** Something else that can be done right now, for the second button. */
  also: NextAction | null;
}
const next = (line: string, action: NextAction | null = null, also: NextAction | null = null): NextStep => ({ line, action, also });

/** "is printing", for the version or the thing that is on the machine. */
const DOING: Record<RunProcess, string> = { print: "is printing", mill: "is being milled", laser: "is being cut", solder: "is being soldered", assemble: "is being put together", flash: "is being programmed", other: "is being made" };
/** "v2 is printed", "v2 has not been printed yet". */
const MADE: Record<RunProcess, string> = { print: "printed", mill: "milled", laser: "cut", solder: "soldered", assemble: "put together", flash: "programmed", other: "made" };

const TO_ANSWER: Partial<Record<Task["answerKind"], string>> = { done: "Show it", photo: "Add the photo" };

export function nextStep(project: ProjectDetail, now: number): NextStep {
  const base = `/projects/${project.slug}`;
  const version = project.allVersions.find((one) => one.isCurrent);
  if (project.archivedAt) return next(`Archived ${ago(project.archivedAt, new Date(now))}.`, { kind: "restore", label: "Bring it back" });
  const running = runningNow(project.runs);
  if (running) return next(sayRunning(project.runs, now)!, { kind: "finish", label: "Done or failed", run: running, early: (endOf(running) ?? 0) > now });
  if (project.stage === "done") {
    // Whoever finished it knows the answer now, and nobody will next year.
    if (version?.verdict === "untested") return next(`Finished. Did ${version.label} do its job?`, { kind: "judge", label: `Say how ${version.label} turned out` });
    return next(version?.verdict === "works" ? `Finished. ${version.label} works.` : "Finished.");
  }
  if (!version || isBlank(project)) return next("Nothing is planned yet.");

  const { label } = version;
  const failed = version.verdict === "works" ? [] : failedChecks(project, version);
  if (failed.length > 0 || version.verdict === "needs_work" || version.verdict === "failed") {
    const names = named(failed.map((check) => check.name));
    const line = version.verdict === "untested" ? `${label} failed ${plural(failed.length, "check")}: ${names}.` : `${label} ${VERDICT[version.verdict].toLowerCase()}.${names && ` Failed: ${names}.`}`;
    return next(line, { kind: "version", label: `Start ${nextLabel(project.allVersions)}` });
  }

  const building = buildOf(project);
  const asked = forYou(project);
  const [first] = asked;
  if (first) {
    const more = asked.length > 1 ? ` And ${plural(asked.length - 1, "more thing", "more things")}.` : "";
    const also = building.begun ? building.action : null;
    if ("undecided" in first) return next(`Still to decide: ${first.name}. ${sentence(first.undecided!)}${more}`, { kind: "go", label: "Decide", href: `${base}/parts/${first.id}` }, also);
    return next(`Waiting for you: ${sentence(first.title)}${more}`, { kind: "go", label: TO_ANSWER[first.answerKind] ?? "Answer it", href: `${base}/tasks/${first.id}` }, also);
  }
  if (version.verdict === "works") return next(`${label} works.`, { kind: "done", label: "Mark as finished" });

  const usual = makeOrBuild(project, version, building, now);
  // The change may be in the parts alone, so the way on stays open beside it.
  if (waitsForFile(project, version, building)) return next(`${label} has no file yet.`, { kind: "upload", label: `Add the ${label} file` }, usual.action?.kind === "go" ? usual.action : null);
  return usual;
}

function makeOrBuild(project: ProjectDetail, version: Version, { begun, left, ready, action: build }: Build, now: number): NextStep {
  const base = `/projects/${project.slug}`;
  const { label } = version;
  const making = toMake(project, version);
  // Somebody with the parts on the table carries on, and prints beside it.
  if (begun && ready) return next(`${project.steps.length - left.length} of ${plural(project.steps.length, "step")} are done. Next: ${sentence(ready.title)}`, build, making?.action?.kind === "make" ? making.action : null);
  if (making) return { ...making, also: begun ? build : null };

  const missing = (state: Need["state"]): string[] => project.needs.filter((need) => need.state === state && !need.optional).map((need) => need.name);
  const [buy, make, ordered] = [missing("buy"), missing("make"), missing("ordered")];
  if (buy.length > 0) return next(`Still to buy: ${named(buy)}.`, { kind: "go", label: "Get the parts", href: `${base}/parts` }, build);
  if (make.length > 0) return next(`Still to make: ${named(make)}.`, { kind: "make", label: "Print or job" }, build);
  if (ordered.length > 0) {
    const line = `Waiting for ${named(ordered)}${comes(project, now)}.`;
    return ready ? next(`${line} The first step can be done already.`, build) : next(line, null, build);
  }
  if (ready) return next(`${label} is ready to be built, in ${plural(left.length, "step")}.`, build);

  if (wasMade(project, version)) {
    const open = checksOf(project, version).filter((check) => check.result === "pending").length;
    const how = project.steps.length > 0 ? "built" : MADE[goodRuns(project.runs, version.id)[0]?.process ?? "other"];
    return next(`${label} is ${how}. ${open ? `${plural(open, "check")} ${open === 1 ? "is" : "are"} left.` : "Try it out."}`, { kind: "judge", label: `How did ${label} turn out?` });
  }
  const theirs = project.tasks.find((task) => task.status === "open" && task.who === "agent");
  if (theirs) return next(`Next for an assistant: ${sentence(theirs.title)}`);
  const something = project.needs.length > 0 || project.files.some((file) => file.versionId === version.id);
  return next(`Nothing has been made of ${label} yet.`, something ? { kind: "make", label: "Print or job" } : { kind: "upload", label: "Add its files" });
}

/** The same for a card in a list, where only the summary is known. `runs` are the ones the page knows of. */
export function nextLine(project: ProjectSummary, runs: readonly Run[] = [], now = Date.now()): string {
  const { currentVersion: version, parts } = project;
  if (project.archivedAt) return "Archived.";
  const own = runs.filter((run) => run.projectId === project.id);
  const running = sayRunning(own, now);
  if (running) return running;
  if (project.stage === "done") return version?.verdict === "works" ? `Finished. ${version.label} works.` : "Finished.";
  if (version?.verdict === "needs_work" || version?.verdict === "failed") return `${version.label} ${VERDICT[version.verdict].toLowerCase()}. Next is ${nextLabel(project.versions)}.`;
  if (project.next?.who === "you") return sentence(project.next.title);
  if (parts.decide) return `${plural(parts.decide, "part")} to decide.`;
  if (version?.verdict === "works") return `${version.label} works.`;
  if (parts.buy) return `${plural(parts.buy, "part")} to buy.`;
  if (parts.make) return `${plural(parts.make, "part")} to make.`;
  if (parts.ordered) return `Waiting for ${plural(parts.ordered, "part")} on the way.`;
  const [made] = version ? goodRuns(own, version.id) : [];
  // With a parts list there may be steps to do first, and a card does not know them.
  if (made) return `${version!.label} is ${MADE[made.process]}.${parts.total === 0 || project.stage === "test" ? " Try it out." : ""}`;
  if (project.next) return `Next for an assistant: ${sentence(project.next.title)}`;
  if (project.stage === "idea") return parts.total && parts.have === parts.total ? "An idea, and all its parts are here." : "An idea so far.";
  return version ? `${version.label} has no result yet.` : "Nothing is planned yet.";
}

// ------------------------------------------------------------ what is going on

const runningNow = (runs: readonly Run[]): Run | undefined => runs.filter((run) => run.status === "running").sort((a, b) => (endOf(a) ?? Infinity) - (endOf(b) ?? Infinity))[0];

/** "v3 is printing on Bambu Lab P1S, about 17 min left." */
function sayRunning(runs: readonly Run[], now: number): string | null {
  const run = runningNow(runs);
  if (!run) return null;
  const what = run.versionLabel ?? run.title;
  const where = run.machineName ? ` on ${run.machineName}` : "";
  const end = endOf(run);
  const line = end !== null && end <= now ? `${what} should be done by now${where}.` : `${what} ${DOING[run.process]}${where}${end === null ? "" : `, about ${duration((end - now) / 60_000)} left`}.`;
  const others = runs.filter((other) => other.status === "running").length - 1;
  return others ? `${line} ${others === 1 ? "One more is" : `${others} more are`} under way.` : line;
}

/** Only a name so far, or a name and a goal. Asking how it turned out would be silly. */
export const isBlank = (project: ProjectDetail): boolean =>
  project.stage !== "done" && project.versions.length < 2 && (project.currentVersion?.verdict ?? "untested") === "untested" &&
  [project.needs, project.steps, project.checks, project.runs, project.files, project.tasks].every((list) => list.length === 0);

/** Older checks without a version belong to whatever is current. */
export const checksOf = (project: ProjectDetail, version: Version): ProjectDetail["checks"] => project.checks.filter((check) => (check.versionId === null ? version.isCurrent : check.versionId === version.id));
export const failedChecks = (project: ProjectDetail, version: Version): ProjectDetail["checks"] => checksOf(project, version).filter((check) => check.result === "fail");

/** Questions and jobs first, then parts nobody has decided. */
function forYou(project: ProjectDetail): (Task | Need)[] {
  const tasks = project.tasks.filter((task) => task.status === "open" && task.who === "you").sort((a, b) => a.position - b.position);
  return [...tasks, ...undecided(project).filter((need) => !need.optional)];
}
/** A question about a part speaks for the part. */
export const undecided = (project: ProjectDetail): Need[] => project.needs.filter((need) => need.state === "decide" && !project.tasks.some((task) => task.status === "open" && task.needId === need.id));

/** What came off the machine and can be used, the newest first. One that nobody has rated yet counts. */
const goodRuns = (runs: readonly Run[], versionId: string): Run[] => runs.filter((run) => run.versionId === versionId && run.status === "done" && run.outcome !== "failed").sort((a, b) => b.createdAt.localeCompare(a.createdAt));

/** A pocket in an offcut is no desk tray. */
const TRIAL = /\b(?:tests?|trial|offcut|scrap|coupon|calibration)\b/iu;

/** "Printed, not tried yet", for a version that came out well and has no verdict. "No result yet" right above a good print reads as a contradiction. */
export function standing(project: ProjectDetail, version: Version): string | null {
  if (version.verdict !== "untested") return null;
  const good = goodRuns(project.runs, version.id).filter((run) => run.outcome === "good" && !TRIAL.test(run.title));
  const last = project.runs.filter((run) => run.versionId === version.id && run.outcome).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!good[0] || last?.outcome === "failed") return null;
  const how = good[0].process === "assemble" ? "built" : MADE[good[0].process];
  // The other half is still to print, or there are steps to do.
  const some = how === "built" ? project.steps.some((step) => !step.done) : notYet(project.files.filter((file) => file.versionId === version.id && !file.replacedBy && processOf(file, undefined)), good, project.files).length > 0;
  const checks = checksOf(project, version);
  const left = checks.filter((check) => check.result === "pending").length;
  // Somebody who has checked half of it has tried it.
  const tried = left > 0 && left < checks.length ? `${plural(left, "check")} left` : "not tried yet";
  return `${some ? `Partly ${how}` : `${how.charAt(0).toUpperCase()}${how.slice(1)}`}, ${tried}`;
}

/** Something exists to hold in the hand, so "how did it turn out?" is a fair question. */
export const wasMade = (project: ProjectDetail, version: Version): boolean =>
  project.stage === "test" || project.stage === "done" || project.steps.some((step) => step.done) || goodRuns(project.runs, version.id).length > 0;

// ------------------------------------------------------------ making

const PRINTABLE = /\.(3mf|stl|obj|step|stp)$/iu;
const FOR_A_MILL = /\.(nc|tap|ngc|cnc)$/iu;
const FROM_A_FILE: ReadonlySet<RunProcess> = new Set(["print", "mill", "laser"]);

/** What a file is made with, or null when it is only for looking at. */
function processOf(file: BenchFile, last: RunProcess | undefined): RunProcess | null {
  if (file.kind === "slice") return "print";
  if (file.kind === "gcode") return FOR_A_MILL.test(file.name) ? (last === "laser" ? "laser" : "mill") : "print";
  if (file.kind === "model" && PRINTABLE.test(file.name)) return last ?? "print";
  return null;
}

const READY_FIRST: readonly BenchFile["kind"][] = ["slice", "gcode", "model"];

function toMake(project: ProjectDetail, version: Version): NextStep | null {
  const tries = project.runs.filter((run) => run.versionId === version.id && run.status !== "cancelled").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const planned = tries.find((run) => run.status === "planned");
  if (planned) return next(`${planned.title} is planned${planned.machineName ? ` on ${planned.machineName}` : ""}.`, { kind: "start", label: WORK[planned.process].now, run: planned });

  const good = goodRuns(tries, version.id);
  const process = project.runs.filter((run) => FROM_A_FILE.has(run.process)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.process;
  const all = project.files.filter((file) => (file.versionId === version.id || file.versionId === null) && !file.replacedBy && processOf(file, process)).sort((a, b) => READY_FIRST.indexOf(a.kind) - READY_FIRST.indexOf(b.kind));
  const files = good.length ? notYet(all, good, project.files) : all;
  const [file] = files;

  const [last] = tries;
  if (last?.outcome === "failed" && !good.some((run) => run.fileId === last.fileId)) {
    // Once more with the same settings, unless there is a newer file by now.
    const same = !file || all.some((one) => one.id === last.fileId);
    return next(`${last.title} failed.`, { kind: "make", label: `${WORK[last.process].make} again`, ...(same ? { like: last } : files.length === 1 ? { fileId: file.id } : {}) });
  }
  if (!file) return null;
  const how = processOf(file, process)!;
  const alone = files.filter((other) => other.kind === file.kind).length === 1;
  const names = named(files.map((one) => titleFor(one, undefined, null)));
  return next(`${good.length ? names : version.label} ${good.length && files.length > 1 ? "have" : "has"} not been ${MADE[how]} yet.`, { kind: "make", label: WORK[how].make, ...(alone ? { fileId: file.id } : {}) });
}

/** Parts of the same kind that have not been made, once some have. Without files in what was made, nobody can tell, so nothing is claimed. */
function notYet(files: readonly BenchFile[], good: readonly Run[], known: readonly BenchFile[]): BenchFile[] {
  const made = good.map((run) => known.find((file) => file.id === run.fileId));
  if (made.includes(undefined)) return [];
  const part = (file: BenchFile): string => stemOf(file.name).toLowerCase();
  const [parts, endings] = [new Set(made.map((file) => part(file!))), new Set(made.map((file) => endingOf(file!)))];
  return files.filter((file) => endings.has(endingOf(file)) && !parts.has(part(file)));
}
const endingOf = (file: BenchFile): string => file.name.slice(stemOf(file.name).length).toLowerCase();

/** The version before was made from a model of its own, and this one is not begun and has none. */
function waitsForFile(project: ProjectDetail, version: Version, { begun }: Build): boolean {
  const drawn = project.files.filter((file) => ["model", "slice", "gcode", "board", "drawing"].includes(file.kind));
  const before = new Set(project.allVersions.filter((one) => one.number < version.number).map((one) => one.id));
  return !begun && !drawn.some((file) => file.versionId === version.id || file.versionId === null) && drawn.some((file) => before.has(file.versionId!)) && !project.runs.some((run) => run.versionId === version.id && run.status !== "cancelled");
}

// ------------------------------------------------------------ building

interface Build {
  begun: boolean;
  /** Steps that are not done. */
  left: Step[];
  /** The next one that has all it takes. */
  ready: Step | undefined;
  /** Into build mode, as long as there is something to do there. */
  action: NextAction | null;
}

function buildOf(project: ProjectDetail): Build {
  const left = project.steps.filter((step) => !step.done);
  const begun = left.length < project.steps.length;
  // A build begins at the beginning. Later on, a step that waits for a part can be skipped.
  const ready = (begun ? left : left.slice(0, 1)).find((step) => stepIsReady(step, project));
  const open = left.length > 0 && (begun || ready);
  return { begun, left, ready, action: open ? { kind: "go", label: begun ? "Carry on building" : "Build it", href: `/projects/${project.slug}/build` } : null };
}

const isHere = (need: Need): boolean => need.optional || need.state === "have" || need.state === "check";
/** All a step takes is here. Until somebody says which step takes what, the whole list counts. */
function stepIsReady(step: Step, project: Pick<ProjectDetail, "steps" | "needs">): boolean {
  const tied = project.steps.some((one) => one.needIds.length > 0);
  return project.needs.every((need) => (tied && !step.needIds.includes(need.id)) || isHere(need));
}

/** What the workshop calls the next one, unless somebody gives it a name. */
export function nextLabel(versions: readonly { label: string; number?: number }[]): string {
  let next = Math.max(versions.length, ...versions.map((version) => version.number ?? 0)) + 1;
  while (versions.some((version) => version.label.trim().toLowerCase() === `v${next}`)) next += 1;
  return `v${next}`;
}

// ------------------------------------------------------------ words

/** "Cable gland, hose and 2 more". In a list, "M4 screws, 30 mm" would read as two things. */
export function named(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  const short = names.map((name) => name.split(", ")[0]!);
  return names.length === 2 ? short.join(" and ") : `${short[0]}, ${short[1]} and ${names.length - 2} more`;
}
const sentence = (words: string): string => (/[.?!]$/u.test(words.trim()) ? words.trim() : `${words.trim()}.`);

/** When the last of what is on its way should be here. */
function comes(project: ProjectDetail, now: number): string {
  const dates = project.orders.filter((order) => order.status === "ordered" || order.status === "shipped").map((order) => order.expectedAt);
  const last = dates.length && dates.every(Boolean) ? dates.sort().at(-1)! : null;
  return last ? `, ${dueWords(last, new Date(now), "expected")}` : "";
}
