/** How notes are grouped, searched and read. No screen code here. */
import type { Note, NoteType } from "@benchledger/core/contract";

/** The order they are shown in: what was settled, what is in the way, what to carry over, the rest. */
export const GROUPS: readonly { type: Exclude<NoteType, "fact">; title: string; add: string }[] = [
  { type: "decision", title: "Decisions", add: "Add a decision" },
  { type: "problem", title: "Problems", add: "Add a problem" },
  { type: "lesson", title: "Lessons", add: "Add a lesson" },
  { type: "note", title: "Notes", add: "Add a plain note" }
];
export const TITLE: Record<NoteType, string> = { decision: "Decisions", fact: "Measurements", problem: "Problems", lesson: "Lessons", note: "Notes" };

export const amountOf = (note: Pick<Note, "value" | "unit">): string => [note.value, note.unit].filter(Boolean).join(" ");

export interface NoteFilter {
  type: NoteType | null;
  query: string;
  /** Also those that a newer note has replaced. */
  replaced: boolean;
}

export function filterNotes(notes: readonly Note[], { type, query, replaced }: NoteFilter): Note[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  return notes.filter((note) => {
    if ((type && note.type !== type) || (note.supersededBy && !replaced)) return false;
    const text = [note.id, note.title, note.body, amountOf(note), ...note.tags].filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Puts a replaced note right under the one that took its place, so the change can be read. */
export function withHistory(notes: readonly Note[]): Note[] {
  const known = new Set(notes.map((note) => note.id));
  const under = (id: string): Note[] => notes.filter((note) => note.supersededBy === id).flatMap((note) => [note, ...under(note.id)]);
  return notes.filter((note) => !note.supersededBy || !known.has(note.supersededBy)).flatMap((note) => [note, ...under(note.id)]);
}

/**
 * Splits "42.4 ± 0.2 mm" into the value and its unit, so a measurement is typed the way it is said.
 * Anything that does not start like a number stays whole.
 */
export function readAmount(text: string): { value: string | null; unit: string | null } {
  const typed = text.trim().replace(/\s+/gu, " ");
  if (!typed) return { value: null, unit: null };
  if (!/^[~±<>≤≥+-]?\s?\.?\d/u.test(typed)) return { value: typed.slice(0, 200), unit: null };
  // Up to the last digit is the value: "50 x 30 mm". Units with a digit in them, such as m/s2, follow one plain number.
  const match = /^(.*\d)\s?([^\d\s][^\d]{0,23})$/u.exec(typed) ?? /^([~±<>≤≥+-]?\s?[\d.,]+) ([a-zµΩ°%][^\s]{0,23})$/iu.exec(typed);
  return match ? { value: match[1]!.trim(), unit: match[2]!.trim() } : { value: typed.slice(0, 200), unit: null };
}
