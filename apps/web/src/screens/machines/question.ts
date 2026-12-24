/** Reads "PETG on the A1" the way a person means it: a machine, and words about the job. */
import type { MachineView } from "@benchledger/core/contract";

/** Words that hold a question together but say nothing about the job. */
const FILLER = new Set(["a", "an", "and", "at", "best", "do", "for", "from", "i", "in", "is", "it", "me", "my", "of", "on", "our", "setting", "settings", "should", "temperature", "temperatures", "the", "to", "use", "what", "which", "with", "worked", "works"]);
/** Part of many machine names, and of many sentences about something else. */
const COMMON = new Set(["printer", "3d", "machine", "desktop", "mini", "station", "laser", "lab", "pro", "plus", "se"]);

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}.+-]+/u).filter(Boolean);

export interface Question {
  words: string;
  /** The one machine it names, if it names exactly one. */
  machineId: string | null;
}

export function readQuestion(text: string, machines: readonly MachineView[]): Question {
  const asked = wordsOf(text);
  const named = machines.map(({ item }) => {
    const name = wordsOf(item.name);
    const whole = name.every((word) => asked.includes(word));
    return { id: item.id, hits: whole ? name : asked.filter((word) => name.includes(word) && !COMMON.has(word) && !FILLER.has(word)) };
  }).filter(({ hits }) => hits.length > 0);
  const machine = named.length === 1 ? named[0]! : null;
  const rest = asked.filter((word) => !FILLER.has(word) && !machine?.hits.includes(word));
  return { words: rest.join(" "), machineId: machine?.id ?? null };
}
