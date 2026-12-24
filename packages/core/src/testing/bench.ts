/** A throwaway workshop with a clock the test controls. */
import { afterEach } from "vitest";
import { Bench } from "../bench.js";
import type { BenchOptions } from "../bench.js";
import type { Actor, OpInput, OpName, OpOutput } from "../contract/index.js";

export const YOU: Actor = { kind: "person", name: "You" };
export const CLAUDE: Actor = { kind: "agent", name: "Claude Code" };

const open: Bench[] = [];
afterEach(async () => {
  for (const bench of open.splice(0)) await bench.close();
});

export interface Workshop {
  bench: Bench;
  /** Runs an operation as an assistant. */
  ai<N extends OpName>(op: N, input: OpInput<N>): Promise<OpOutput<N>>;
  /** Runs an operation as the person. */
  me<N extends OpName>(op: N, input: OpInput<N>): Promise<OpOutput<N>>;
  /** Moves the clock forward. */
  later(minutes: number): void;
}

export async function workshop(options: BenchOptions = {}): Promise<Workshop> {
  let now = Date.parse("2026-12-01T09:00:00.000Z");
  // Each read moves the clock a little, so nothing depends on two things sharing a timestamp.
  const bench = await Bench.open({ analyse: false, now: () => new Date((now += 10)), ...options });
  open.push(bench);
  return {
    bench,
    ai: (op, input) => bench.run(op, input, { actor: CLAUDE }),
    me: (op, input) => bench.run(op, input, { actor: YOU }),
    later: (minutes) => void (now += minutes * 60_000)
  };
}
