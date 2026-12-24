/**
 * Plays the demo workshop's history through the ordinary operations.
 *
 * Scenes are written project by project and played in the order they happened,
 * on a clock that belongs to the story. That way the stock ledger, the history
 * and the activity feed are as real as they would be after weeks of use.
 */
import type { Bench } from "../bench.js";
import type { Actor, BenchFile, OpInput, OpName, OpOutput } from "../contract/index.js";
import type { FilePlace } from "../ops/files.js";

const MINUTE = 60_000;
/** Before the first scene. */
const LONGEST_AGO = 70 * 24 * 60 * MINUTE;

/** Someone who works in the workshop. */
export interface Voice {
  <N extends OpName>(op: N, input: OpInput<N>): Promise<OpOutput<N>>;
  file(name: string, content: Uint8Array | string, place: FilePlace): Promise<BenchFile>;
}

interface Scene {
  at: number;
  play: () => Promise<unknown>;
}

export class Story {
  readonly #realNow: () => Date;
  readonly #start: number;
  readonly #scenes: Scene[] = [];
  #clock: number;
  #isOver = false;
  #bench: Bench | undefined;

  constructor(now: () => Date) {
    this.#realNow = now;
    this.#start = now().getTime();
    this.#clock = this.#start - LONGEST_AGO;
  }

  /** The clock the bench reads: the story's own while it plays, the real one afterwards. */
  readonly now = (): Date => {
    if (this.#isOver) return this.#realNow();
    this.#clock += 1;
    return new Date(this.#clock);
  };

  readonly you = this.#voice({ kind: "person", name: "You" });
  readonly claude = this.#voice({ kind: "agent", name: "Claude Code" });
  readonly codex = this.#voice({ kind: "agent", name: "Codex" });
  readonly chatgpt = this.#voice({ kind: "agent", name: "ChatGPT" });

  #voice(actor: Actor): Voice {
    const run = <N extends OpName>(op: N, input: OpInput<N>): Promise<OpOutput<N>> => this.#bench!.run(op, input, { actor });
    return Object.assign(run, {
      file: (name: string, content: Uint8Array | string, place: FilePlace) =>
        this.#bench!.addFile(typeof content === "string" ? new TextEncoder().encode(content) : content, { ...place, name }, actor)
    });
  }

  /** An earlier day, by the clock on the wall. */
  #moment(daysAgo: number, time: string): number {
    const [hours, minutes] = time.split(":").map(Number);
    const date = new Date(this.#start);
    date.setDate(date.getDate() - daysAgo);
    return date.setHours(hours!, minutes!, 0, 0);
  }

  /** Something that happened two days ago or before, in daytime. */
  readonly on = (daysAgo: number, time: string, play: Scene["play"]): void => {
    this.#scenes.push({ at: this.#moment(daysAgo, time), play });
  };

  /** The last day is told in minutes, so it makes sense whatever time the demo is opened. */
  readonly ago = (minutes: number, play: Scene["play"]): void => {
    this.#scenes.push({ at: this.#start - minutes * MINUTE, play });
  };

  readonly time = (daysAgo: number, time: string): string => new Date(this.#moment(daysAgo, time)).toISOString();

  readonly minutesAgo = (minutes: number): string => new Date(this.#start - minutes * MINUTE).toISOString();

  /** A calendar day such as 2026-12-24. Tomorrow is 1, yesterday is -1. */
  readonly day = (offset: number): string => {
    const date = new Date(this.#start);
    date.setDate(date.getDate() + offset);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  };

  /** A print takes its time and grams from its file, so the file has to be read first, however slow the computer is. */
  readonly filesRead = (): Promise<void> => this.#bench!.analysis.idle();

  async play(bench: Bench): Promise<void> {
    this.#bench = bench;
    for (const scene of this.#scenes.sort((a, b) => a.at - b.at)) {
      this.#clock = Math.max(this.#clock, scene.at);
      await scene.play();
    }
    this.#isOver = true;
  }
}
