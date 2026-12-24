/** Words and small sums about prints and other jobs, shared by the dialogs, the project and the machines. */
import type { MachineType, OpOutput, Run, RunProcess } from "@benchledger/core/contract";
import { say } from "../kit/index.js";
import { readNumber } from "./stock-units.js";

export const WORK_OF: Record<MachineType, RunProcess> = { "3d_printer": "print", cnc: "mill", laser: "laser", electronics: "solder", sewing: "other", other: "other" };

/** "Run" is a word for programs. On screen it is called what it is. */
interface Work {
  /** "How did the print come out?" */
  thing: string;
  /** "The lid is printing." */
  doing: string;
  /** The button for whoever is about to. The app starts nothing, and "I am printing it" would sound as if it did. */
  make: string;
  /** Said by somebody standing beside it. */
  now: string;
}
export const WORK: Record<RunProcess, Work> = {
  print: { thing: "print", doing: "printing", make: "I am printing it", now: "It is printing now" },
  mill: { thing: "milling job", doing: "being milled", make: "I am milling it", now: "It is milling now" },
  laser: { thing: "laser job", doing: "being cut", make: "I am cutting it", now: "It is cutting now" },
  solder: { thing: "soldering job", doing: "being soldered", make: "I am soldering it", now: "I am at it now" },
  assemble: { thing: "assembly", doing: "being put together", make: "I am putting it together", now: "I am at it now" },
  flash: { thing: "firmware update", doing: "being programmed", make: "I am programming it", now: "I am at it now" },
  other: { thing: "job", doing: "under way", make: "I am making it", now: "I am at it now" }
};
/** "Write down a print", on the button and above the form it opens. */
export const writeDown = (process: RunProcess): string => `Write down ${process === "assemble" ? "an" : "a"} ${WORK[process].thing}`;
/** What people have thought, and only a machine can do. */
export const ONLY_WRITES = "You start it at the machine. This only writes it down.";
export const AT_A_MACHINE: ReadonlySet<RunProcess> = new Set(["print", "mill", "laser"]);

/** What goes wrong with each kind of work, in the words people use for it. */
export const PROBLEMS: Record<RunProcess, readonly string[]> = {
  print: ["weak or broke", "stringing", "warping", "layer shift", "came loose", "clogged", "under-extrusion", "rough surface", "supports stuck", "wrong size"],
  mill: ["chatter", "broken bit", "tear-out", "burrs", "lost steps", "came loose", "too shallow", "wrong size"],
  laser: ["not cut through", "scorched", "wide kerf", "out of focus", "warped sheet", "wrong size"],
  solder: ["cold joint", "bridge", "lifted pad", "wrong part", "part too hot", "missing part"],
  assemble: ["does not fit", "too loose", "stripped thread", "missing part", "wrong order", "broke"],
  flash: ["did not connect", "wrong port", "boot loop", "wrong pins"],
  other: ["wrong size", "broke", "did not fit", "ran out of material"]
};

/** What slicers and forums call it, in words that need no explaining. The stored word stays, so it can be searched for. */
const PLAIN: Record<string, string> = { "layer shift": "layers slipped", "under-extrusion": "gaps or thin lines" };
export const sayProblem = (word: string): string => PLAIN[word.toLowerCase()] ?? word;

/** The settings people change most, offered as empty fields. */
export const USUAL: Record<RunProcess, readonly string[]> = {
  print: ["nozzle_c", "bed_c", "layer_height_mm", "outer_wall_mm_s", "wall_loops", "infill_percent"],
  mill: ["spindle_rpm", "feed_mm_min", "depth_mm", "bit"],
  laser: ["power_percent", "speed_mm_min", "passes"],
  solder: ["iron_c", "tip"],
  assemble: [], flash: [], other: []
};

/** Minutes from "1 h 30", "1:30", "1.5 h", "90" or "2 days". Null when it makes no sense. */
export function readMinutes(text: string): number | null {
  const plain = readNumber(text, "min");
  if (plain !== null) return plain < 0 ? null : plain;
  const said = text.trim().toLowerCase().replaceAll(",", ".");
  const clock = /^(\d+):([0-5]\d)$/u.exec(said);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const match = /^(?:(\d+(?:\.\d+)?)\s*d(?:ays?)?)?\s*(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*(?:m(?:in(?:utes?|s)?)?)?)?$/u.exec(said);
  if (!match || !said) return null;
  const [days, hours, minutes] = match.slice(1).map((part) => Number(part ?? 0));
  return Math.round(days! * 1440 + hours! * 60 + minutes!);
}

/** A number when it is one, so 245 stays something that can be compared. A 1/4 bit and package 0402 are names. */
export function readValue(text: string): string | number {
  const value = text.trim();
  return /^-?0\d|\/|\d{16}/u.test(value) ? value : (readNumber(value) ?? value);
}

const hourAndMinute = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "19:46", "tomorrow 03:10". */
export function doneAround(end: number, now: number): string {
  const iso = new Date(end).toISOString();
  const day = say.daysAway(iso, new Date(now)) === 0 ? "" : `${say.due(iso, new Date(now))} `;
  return `${day}${hourAndMinute.format(end)}`;
}

/** "Printing since 14:05". What began on another day says how long ago. */
export function goingSince(run: Run, now: number): string {
  const began = run.startedAt ?? run.createdAt;
  const { doing } = WORK[run.process];
  return say.daysAway(began, new Date(now)) === 0 ? `${doing.charAt(0).toUpperCase()}${doing.slice(1)} since ${hourAndMinute.format(new Date(began))}` : `Started ${say.ago(began, new Date(now))}`;
}

const STATUS: Record<Run["status"], (run: Run) => string> = {
  planned: () => "is kept for later",
  running: ({ process, machineName }) => `is ${WORK[process].doing}${machineName ? ` on ${machineName}` : ""}`,
  done: () => "is done",
  cancelled: () => "is called off"
};

/** What happened, and what the workshop did because of it: "Lid came out good. PETG orange: 31 g used, 369 g left." */
export function saidAfter({ run, notes }: OpOutput<"save_run">): string {
  const what = !run.outcome ? STATUS[run.status](run) : run.outcome === "failed" ? "failed" : `came out ${say.OUTCOME[run.outcome].toLowerCase()}`;
  // That a project moved along is for assistants, and the form has said by now what else is on the machine.
  const also = run.status === "running" ? [] : notes.filter((note) => !note.endsWith(" stage."));
  return `${run.title} ${what}. ${say.forPeople(also)}`.trim();
}

