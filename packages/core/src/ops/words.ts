/** Small sentences for the activity feed. */
import type { Outcome, RunProcess, Stage, Verdict } from "../contract/index.js";

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function list(parts: readonly string[]): string {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** The first line, cut at a word. */
export function brief(value: string | null | undefined, max = 90): string {
  const line = (value ?? "").trim().split(/\r?\n/u)[0] ?? "";
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trimEnd()}...`;
}

export const PROCESS_WORD: Record<RunProcess, string> = {
  print: "print", mill: "milling job", laser: "laser job", solder: "soldering session", assemble: "assembly", flash: "firmware flash", other: "run"
};
export const VERDICT_WORD: Record<Verdict, string> = { untested: "untested", works: "works", needs_work: "needs work", failed: "failed" };
export const OUTCOME_WORD: Record<Outcome, string> = { good: "good", usable: "usable", failed: "failed" };
export const STAGE_WORD: Record<Stage, string> = { idea: "idea", design: "design", source: "getting parts", make: "making", test: "testing", done: "done" };
