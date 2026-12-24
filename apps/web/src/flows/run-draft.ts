/** The print or job being written down in the dialog: what is known, what was typed, and what gets saved. */
import { useState } from "react";
import type { BenchFile, OpInput, Run, RunProcess, Specs } from "@benchledger/core/contract";
import { minutesOf } from "@benchledger/core/time";
import { useOp } from "../api/hooks.js";
import { say } from "../kit/index.js";
import { isUnread, linesOf, materialsFrom, settingsFrom, toMaterials } from "./run-file.js";
import type { MaterialLine } from "./run-file.js";
import { asBefore, fileToMake, machineFor, materialFor, sameFile, titleFor, workFor } from "./run-guess.js";
import { useMaterials } from "./run-materials.js";
import { plain, settingsOf } from "./run-settings.js";
import { WORK_OF, readMinutes, readValue } from "./run-words.js";
import { readNumber } from "./stock-units.js";

export type When = "now" | "later" | "done";
export interface Given {
  /** The one being corrected. */
  run?: Run;
  /** The one to make once more. */
  like?: Run;
  projectId?: string;
  machineId?: string;
  fileId?: string;
}

/** What somebody picked or typed. Whatever is missing is worked out from what the workshop knows. */
interface Picked {
  title?: string;
  projectId?: string;
  versionId?: string;
  fileId?: string;
  machineId?: string;
  process?: RunProcess;
  time?: string;
  lines?: MaterialLine[];
  copies?: string;
}

export function useRunDraft({ run, like, ...given }: Given) {
  const before = run ?? like;
  const machinesAsked = useOp("list_machines", {});
  const projectsAsked = useOp("list_projects", {});
  const machines = machinesAsked.data?.machines ?? [];
  const projects = projectsAsked.data?.projects ?? [];
  const items = useMaterials();
  const [picked, setPicked] = useState<Picked>({});
  const [typedKnobs, setKnobs] = useState<Record<string, string>>({});
  const [when, setWhen] = useState<When>("now");
  const pick = (change: Picked): void => setPicked((last) => ({ ...last, ...change }));

  // A file brings its project along.
  const askedFile = picked.fileId ?? before?.fileId ?? given.fileId ?? "";
  const fileAsked = useOp("fetch", { id: askedFile }, { enabled: askedFile !== "" });
  const fetched = fileAsked.data?.id === askedFile ? (fileAsked.data.data as BenchFile) : undefined;
  const projectId = picked.projectId ?? before?.projectId ?? given.projectId ?? fetched?.projectId ?? "";
  const detail = useOp("get_project", { project: projectId, include: ["versions", "files", "runs", "parts"] }, { enabled: projectId !== "" });
  const project = detail.data?.id === projectId ? detail.data : undefined;

  const guessed = before || picked.fileId !== undefined || askedFile || !project ? null : fileToMake(project);
  const file = guessed ?? fetched;
  const fileId = askedFile || (guessed?.id ?? "");
  // Another project has versions of its own.
  const versionId = picked.versionId ?? (before && projectId === (before.projectId ?? "") ? before.versionId : null) ?? (file?.projectId === projectId ? file.versionId : null) ?? project?.currentVersion?.id ?? "";

  const machineId = picked.machineId ?? (before ? before.machineId : given.machineId) ?? (before ? "" : (machineFor(machines, file, project?.runs ?? [])?.item.id ?? ""));
  const machine = machines.find((row) => row.item.id === machineId);
  const process = picked.process ?? (picked.machineId === undefined ? before?.process : undefined) ?? (machine ? WORK_OF[machine.machine.type] : workFor(file));

  // What is saved with a run already is not read from its file a second time.
  const slice = before && fileId === (before.fileId ?? "") ? undefined : file?.meta.slice;
  const last = before ? undefined : sameFile(file, project?.runs ?? []);
  const known = ((): { lines: MaterialLine[]; minutes: number | null } => {
    if (run) return { lines: linesOf(run.materials), minutes: minutesOf(run) };
    if (slice) return { lines: materialsFrom(slice, machine?.machine ?? null, items, project?.needs.map((need) => (need.use ?? need.item)?.id ?? null)), minutes: slice.totalMinutes };
    const again = like ?? last;
    if (again) return asBefore(again);
    return { lines: process === "print" ? materialFor(project, machine, items) : [], minutes: null };
  })();
  const lines = picked.lines ?? known.lines;
  const time = picked.time ?? (known.minutes ? say.duration(known.minutes) : "");
  // Said in words, a long print loses its minutes. While nobody corrects them, the number itself is kept.
  const minutes = picked.time === undefined ? known.minutes || null : readMinutes(time);
  const settings: Specs = plain({ ...before?.settings, ...(slice ? settingsFrom(slice) : {}) });
  const copies = picked.copies ?? String(before?.copies ?? 1);
  const pieces = copies.trim() ? readNumber(copies, "pcs") : 1;
  const label = project?.allVersions.find((version) => version.id === versionId)?.label;
  const suggested = before?.title ?? titleFor(file, project, label);
  const title = picked.title ?? before?.title ?? "";

  const toSave = (): OpInput<"save_run"> => {
    const over = run ? run.status === "done" : when === "done";
    const names = Object.keys(before?.settings ?? {});
    const typed = Object.entries(typedKnobs)
      .filter(([key, value]) => value.trim() !== String(settings[key] ?? ""))
      // Kept under the name it already has, so a setting is never there twice.
      .map(([key, value]): [string, string | number | null] => [names.find((name) => key in plain({ [name]: 1 })) ?? key, value.trim() ? readValue(value) : null]);
    const changed = { ...like?.settings, ...Object.fromEntries(typed) };
    return {
      ...(run ? { run: run.id } : { status: ({ now: "running", later: "planned", done: "done" } as const)[when] }),
      ...(title.trim() || suggested ? { title: title.trim() || suggested } : {}),
      project: projectId || null, machine: machineId || null, process, copies: pieces ?? 1,
      ...(project && versionId ? { version: versionId } : {}),
      ...(run && fileId === (run.fileId ?? "") ? {} : { file: fileId || null }),
      ...(picked.lines || (!run && lines.length) ? { materials: toMaterials(lines) } : {}),
      ...(Object.keys(changed).length ? { settings: changed } : {}),
      ...(picked.time === undefined && run ? {} : over ? { minutes } : { estimateMinutes: minutes })
    };
  };

  const badTime = time.trim() !== "" && minutes === null;
  const badCopies = pieces === null || pieces < 1 || !Number.isInteger(pieces);

  return {
    /** Everything a guess is made of has arrived, or will not. */
    settled: !machinesAsked.isPending && !projectsAsked.isPending && (!projectId || project !== undefined || detail.isError) && (!askedFile || fetched !== undefined || fileAsked.isError),
    /** What could not be worked out, so the form has to ask. */
    unsaid: { time: known.minutes === null, material: process === "print" && !(known.lines.length && known.lines.every((line) => line.amount)) },
    machines, projects, items, project, projectId, versionId, machine, machineId, file, fileId, process, title, suggested, time, lines, copies, settings, typedKnobs, when,
    badTime,
    badCopies,
    /** Something in a field cannot be read, and that field says so. Saving waits for it. */
    unread: badTime || badCopies || lines.some(isUnread),
    // Saying first what it is for is not typing yet.
    touched: Object.keys(picked).some((key) => key !== "projectId" || run) || Object.keys(typedKnobs).length > 0,
    toSave, pick, setKnobs, setWhen,
    /** Another project has other files and versions. The rest of what was typed stays. */
    setProject: (id: string): void => setPicked(({ versionId: _version, fileId: _file, ...rest }) => ({ ...rest, projectId: id })),
    /** A mill mills. Changing machine starts that guess again. */
    setMachine: (id: string): void => setPicked(({ process: _, ...rest }) => ({ ...rest, machineId: id })),
    startFrom: (recipe: Run): void => {
      setKnobs(Object.fromEntries(Object.entries(plain(recipe.settings)).map(([key, value]) => [key, String(value)])));
      if (lines.length === 0) pick({ lines: linesOf(recipe.materials).map((line) => ({ ...line, amount: "" })) });
    }
  };
}
export type RunDraft = ReturnType<typeof useRunDraft>;

/** Nothing is saved while a field cannot be read. This goes to it, also when it was folded away. */
export function showUnread(): void {
  const field = document.querySelector<HTMLElement>("dialog[open] [aria-invalid=true]");
  field?.closest("details")?.setAttribute("open", "");
  field?.focus();
}

/** "Nozzle 245 °C, Bed 70 °C, Layer height 0.2 mm": enough to know whether to look inside. */
export function sayKnobs(settings: Specs, typed: Record<string, string>): string {
  const rows = settingsOf({ ...settings, ...typed }).filter((row) => !row.minor);
  return rows.length ? rows.slice(0, 3).map((row) => `${row.label} ${row.value}`).join(", ") + (rows.length > 3 ? ` and ${rows.length - 3} more` : "") : "None yet";
}
