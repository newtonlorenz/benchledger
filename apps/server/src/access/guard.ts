/**
 * Slows down anyone guessing a password or a setup code.
 *
 * One address gets a few tries, then has to wait. With IPv6 one person has a
 * whole network of addresses, so there networks are counted. Failures from
 * everywhere together never lock the owner out (that would let a stranger do it
 * on purpose). Past a ceiling checking just gets slower, and whoever failed
 * least goes first. Counts live in memory.
 */
import { BenchError } from "@benchledger/core";
import { networkOf } from "../http/network.js";

const TRIES = 5;
/** For a whole IPv6 /48, the largest network one person usually gets. */
const TRIES_AROUND = 20;
const WINDOW_MS = 15 * 60 * 1000;
const FAILURES_BEFORE_SLOWING = 50;
const MAX_ADDRESSES = 5000;
/** Checking a password uses tens of megabytes, so only a few run at once. */
const CHECKS_AT_ONCE = 2;
const LONGEST_WAIT_MS = 5000;

export class TooManyTries extends BenchError {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    const wait = retryAfterSeconds < 90 ? "a moment" : `${Math.ceil(retryAfterSeconds / 60)} minutes`;
    super("busy", `Too many tries. Wait ${wait}, then try again.`);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface Tally {
  count: number;
  until: number;
}

interface Waiting {
  earlier: number;
  go: (myTurn: boolean) => void;
}

const add = (tallies: readonly Tally[], amount: number): void => {
  for (const tally of tallies) tally.count = Math.max(0, tally.count + amount);
};

export class GuessGuard {
  readonly #slowMs: number;
  readonly #tallies = new Map<string, Tally>();
  readonly #waiting = new Set<Waiting>();
  #everywhere: Tally = { count: 0, until: 0 };
  #running = 0;

  constructor(options: { slowMs?: number } = {}) {
    this.#slowMs = options.slowMs ?? 1000;
  }

  /** Runs `check` when `address` still has tries left. Resolves to its result. */
  async attempt(address: string, check: () => boolean | Promise<boolean>): Promise<boolean> {
    const tallies = this.#talliesFor(address);
    const earlier = tallies[0]!.count;
    // Counted before the check, so that tries sent together cannot slip past the limit.
    add(tallies, 1);
    if (this.#running < CHECKS_AT_ONCE) this.#running += 1;
    else if (!(await this.#turn(earlier))) {
      add(tallies, -1);
      throw new TooManyTries(1);
    }
    let restMs = 0;
    try {
      const right = await check();
      if (right) add(tallies, -tallies.at(-1)!.count);
      else restMs = this.#restAfterFailure();
      return right;
    } finally {
      if (restMs === 0) this.#next();
      else setTimeout(() => this.#next(), restMs).unref();
    }
  }

  /** What is known about an address, the widest network first. Refuses when one of them is full. */
  #talliesFor(address: string): Tally[] {
    const [own, around] = [networkOf(address), networkOf(address, 48)];
    const limits: [string, number][] = around === own ? [[own, TRIES]] : [[around, TRIES_AROUND], [own, TRIES]];
    return limits.map(([network, tries]) => {
      const tally = this.#current(network);
      if (tally.count >= tries) throw new TooManyTries(Math.max(1, Math.ceil((tally.until - Date.now()) / 1000)));
      return tally;
    });
  }

  /** Waits for a running check to finish. False when that took too long. */
  #turn(earlier: number): Promise<boolean> {
    return new Promise((resolve) => {
      const waiting = { earlier, go: resolve };
      this.#waiting.add(waiting);
      setTimeout(() => {
        this.#waiting.delete(waiting);
        resolve(false);
      }, LONGEST_WAIT_MS).unref();
    });
  }

  /** Hands the free place to whoever failed least, and among those to the first who came. */
  #next(): void {
    const [next] = [...this.#waiting].sort((a, b) => a.earlier - b.earlier);
    if (next === undefined) {
      this.#running -= 1;
      return;
    }
    this.#waiting.delete(next);
    next.go(true);
  }

  /** Past the ceiling a place stays empty for a while after each wrong try, so many addresses together stay slow too. */
  #restAfterFailure(): number {
    if (this.#everywhere.until <= Date.now()) this.#everywhere = { count: 0, until: Date.now() + WINDOW_MS };
    this.#everywhere.count += 1;
    return this.#everywhere.count > FAILURES_BEFORE_SLOWING ? this.#slowMs : 0;
  }

  #current(network: string): Tally {
    const now = Date.now();
    const known = this.#tallies.get(network);
    if (known && known.until > now) return known;
    if (this.#tallies.size >= MAX_ADDRESSES) {
      for (const [key, tally] of this.#tallies) if (tally.until <= now) this.#tallies.delete(key);
      const oldest = this.#tallies.keys().next().value;
      if (this.#tallies.size >= MAX_ADDRESSES && oldest !== undefined) this.#tallies.delete(oldest);
    }
    const fresh = { count: 0, until: now + WINDOW_MS };
    this.#tallies.set(network, fresh);
    return fresh;
  }
}
