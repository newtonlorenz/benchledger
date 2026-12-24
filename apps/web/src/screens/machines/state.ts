/** What a machine is up to, in words. */
import type { Item, MachineType, MachineView, Run } from "@benchledger/core/contract";
import { endOf } from "../../api/queue.js";
import { doneAround } from "../../flows/run-words.js";
import { say } from "../../kit/index.js";

export interface Work {
  /** Going right now. */
  running: Run[];
  /** Should be over, or is over, and nobody has said how it came out. */
  waiting: Run[];
  /** Set up for later, oldest first. */
  planned: Run[];
}

const WEEK = 7 * 86_400_000;

export function workOf(view: MachineView, now: number): Work {
  const going = view.runs.filter((run) => run.status === "running");
  const over = (run: Run): boolean => (endOf(run) ?? Infinity) <= now;
  return {
    running: going.filter((run) => !over(run)),
    waiting: [...going.filter(over), ...view.runs.filter((run) => run.status === "done" && !run.outcome && run.endedAt !== null && now - Date.parse(run.endedAt) < WEEK)],
    planned: view.runs.filter((run) => run.status === "planned").sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  };
}

/** The word beside its name. */
export function stateOf(view: MachineView, now: number): "Busy" | "Needs repair" | "Free" {
  return workOf(view, now).running.length ? "Busy" : view.machine.problem ? "Needs repair" : "Free";
}

/** Nothing is on it, it is not broken, and nothing is lined up: the next thing to do is to start something. */
export function isIdle(view: MachineView): boolean {
  return !view.machine.problem && !view.runs.some((run) => run.status === "running" || run.status === "planned");
}

/** One sentence about one machine. */
export function lineFor(view: MachineView, now: number): string {
  const { running, waiting, planned } = workOf(view, now);
  const parts: string[] = [];
  if (running[0]) {
    const end = endOf(running[0]);
    parts.push(end ? `Busy with ${running[0].title} until around ${doneAround(end, now)}.` : `Busy with ${running[0].title}.`);
  } else if (view.machine.problem) parts.push("It needs repair.");
  else if (!waiting.length) parts.push("Free.");
  if (waiting.length) parts.push(waiting.length === 1 ? `Nobody said how ${waiting[0]!.title} came out.` : `Nobody said how ${waiting.length} things came out.`);
  else if (!running.length && planned[0]) parts.push(`${planned[0].title} is next.`);
  return parts.join(" ");
}

/** One or two sentences about all of them. */
export function headline(views: readonly MachineView[], now: number): string {
  const states = views.map((view) => ({ view, work: workOf(view, now) }));
  const busy = states.filter(({ work }) => work.running.length > 0);
  const broken = states.filter(({ view }) => view.machine.problem);
  const free = states.filter(({ view, work }) => work.running.length === 0 && !view.machine.problem);
  const parts: string[] = [];
  const soonest = busy.flatMap(({ view, work }) => work.running.map((run) => ({ view, end: endOf(run) }))).filter((row): row is { view: MachineView; end: number } => row.end !== null).sort((a, b) => a.end - b.end)[0];
  if (busy.length === 1) parts.push(`${busy[0]!.view.item.name} is busy${soonest ? ` until around ${doneAround(soonest.end, now)}` : ""}.`);
  else if (busy.length) parts.push(`${busy.length} machines are busy.${soonest ? ` ${soonest.view.item.name} is done first, around ${doneAround(soonest.end, now)}.` : ""}`);
  if (broken.length) parts.push(broken.length === 1 ? `${broken[0]!.view.item.name} needs repair.` : `${broken.length} machines need repair.`);
  if (free.length === views.length) parts.push(views.length === 1 ? `${views[0]!.item.name} is free.` : "All of them are free.");
  else if (free.length) parts.push(free.length === 1 ? `${free[0]!.view.item.name} is free.` : `${free.length} are free.`);
  return parts.join(" ");
}

/** "AMS 4" is followed by "AMS 5". The first one is named after what the machine holds. */
export function nextSlot(names: readonly string[], type: MachineType): string {
  const last = names.at(-1);
  if (last === undefined) return { "3d_printer": "Spool", cnc: "Spindle", laser: "Bed", electronics: "Iron", sewing: "Needle", other: "Slot 1" }[type];
  const match = /^(.*?)(\d+)$/u.exec(last);
  let number = match ? Number(match[2]) + 1 : 2;
  const stem = match ? match[1]! : `${last} `;
  while (names.includes(`${stem}${number}`)) number += 1;
  return `${stem}${number}`;
}

/** Nobody calls it a slot. A printer has spool holders; the rest has places for bits, sheets and tools. */
export const addSlot = (type: MachineType): string => (type === "3d_printer" ? "Another spool holder" : "Something else in it");

const COLOURS: Record<string, string> = {
  black: "#1d1f20", charcoal: "#33373a", grey: "#8b9093", gray: "#8b9093", silver: "#b9bec1", white: "#f1f3f2", clear: "#e6eceb", natural: "#ece5d3", ivory: "#eee6cf",
  red: "#c4302b", orange: "#ef7a1f", yellow: "#efc12b", gold: "#c39a3b", green: "#3c8f4d", olive: "#6f7440", teal: "#1f8a86", blue: "#2c62b5", navy: "#23355e", purple: "#6d4a9c", pink: "#e08bab",
  brown: "#7a4f33", copper: "#b06a42", bronze: "#8f6a3a", beige: "#d9c7a3", wood: "#b88f5f"
};

/** The colour of a material: the one written down, or the one its name says. */
export function colourOf(item: Pick<Item, "name" | "specs">): string | null {
  const written = Object.entries(item.specs).find(([key, value]) => /colou?r/iu.test(key) && /^#[0-9a-f]{6}/iu.test(String(value)))?.[1];
  if (written !== undefined) return String(written).slice(0, 7).toLowerCase();
  const words = item.name.toLowerCase().split(/[^a-z]+/u);
  return words.map((word) => COLOURS[word]).findLast((hex) => hex !== undefined) ?? null;
}

/** Kept by weight or length, so it sits on a spool. Sheets, bits and tools do not. */
export const onSpool = (item: Pick<Item, "unit"> | undefined): boolean => item === undefined || ["g", "kg", "m", "roll", "spool"].includes(item.unit);

/** "256 × 256 × 256 mm". */
export const sizeOf = (volume: { x: number; y: number; z: number }): string => `${volume.x} × ${volume.y} × ${volume.z} mm`;

/** What went wrong more than once, most often first: what to look at on this machine. */
export function habits(runs: readonly Run[]): { problem: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const problem of runs.flatMap((run) => run.problems)) counts.set(problem, (counts.get(problem) ?? 0) + 1);
  return [...counts].map(([problem, count]) => ({ problem, count })).filter((row) => row.count > 1).sort((a, b) => b.count - a.count).slice(0, 4);
}

export const hours = (minutes: number): string => (minutes < 600 ? say.duration(minutes) : `${Math.round(minutes / 60)} h`);
